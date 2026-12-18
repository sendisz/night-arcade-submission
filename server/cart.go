package main

import (
	"context"
	"database/sql"
	"log"
	"net/http"
	"time"

	"github.com/lib/pq"
)

type cartItem struct {
	OfferID  int    `json:"offerId"`
	Quantity int    `json:"quantity"`
	Expected *int64 `json:"expectedPriceCents"`
}

type quotedItem struct {
	OfferID  int    `json:"offerId"`
	Quantity int    `json:"quantity"`
	Title    string `json:"title"`
	Slug     string `json:"slug"`
	Artwork  string `json:"artwork"`
	Seller   string `json:"seller"`
	Platform string `json:"platform"`
	Region   string `json:"region"`
	Stock    int    `json:"stock"`
	Price    int64  `json:"priceCents"`
	Subtotal int64  `json:"subtotalCents"`
	Issue    string `json:"issue,omitempty"`
}

type cartQuote struct {
	Items []quotedItem `json:"items"`
	Total int64        `json:"totalCents"`
	Valid bool         `json:"valid"`
}

// A quote reads one database snapshot. It never reserves or consumes inventory.
func quoteCart(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var request struct {
			Items []cartItem `json:"items"`
		}
		if !readJSON(w, r, &request) {
			return
		}
		if request.Items == nil || len(request.Items) > 100 {
			respond(w, 400, map[string]string{"error": "Send a cart with at most 100 offer lines."})
			return
		}
		ids := cartIDs(request.Items)
		if ids == nil {
			respond(w, 400, map[string]string{"error": "Each offer needs a unique ID, a quantity of 1–99 and its last seen price."})
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
		defer cancel()
		quote, err := loadQuote(ctx, db, ids, request.Items, false)
		if err != nil {
			log.Printf("cart quote: %v", err)
			respond(w, 503, map[string]string{"error": "Could not check the cart."})
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		respond(w, 200, quote)
	}
}

func cartIDs(items []cartItem) []int64 {
	if items == nil || len(items) > 100 {
		return nil
	}
	seen := map[int]bool{}
	ids := make([]int64, 0, len(items))
	for _, item := range items {
		if item.OfferID < 1 || item.OfferID > 2147483647 || seen[item.OfferID] || item.Quantity < 1 || item.Quantity > 99 || item.Expected == nil || *item.Expected < 0 {
			return nil
		}
		ids = append(ids, int64(item.OfferID))
		seen[item.OfferID] = true
	}
	return ids
}

type queryer interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
}

func loadQuote(ctx context.Context, db queryer, ids []int64, items []cartItem, lock bool) (cartQuote, error) {
	result := cartQuote{Items: []quotedItem{}, Valid: true}
	query := `SELECT o.id,g.title,g.slug,g.artwork,s.name,o.platform,o.region,o.price_cents,o.stock
        FROM offers o JOIN games g ON g.slug=o.game_slug JOIN sellers s ON s.slug=o.seller_slug
        WHERE o.id=ANY($1::integer[])`
	if lock {
		query += " ORDER BY o.id FOR UPDATE OF o"
	}
	rows, err := db.QueryContext(ctx, query, pq.Array(ids))
	if err != nil {
		return result, err
	}
	defer rows.Close()
	offers := map[int]quotedItem{}
	for rows.Next() {
		var o quotedItem
		if err := rows.Scan(&o.OfferID, &o.Title, &o.Slug, &o.Artwork, &o.Seller, &o.Platform, &o.Region, &o.Price, &o.Stock); err != nil {
			return result, err
		}
		offers[o.OfferID] = o
	}
	if err := rows.Err(); err != nil {
		return result, err
	}
	for _, item := range items {
		o, exists := offers[item.OfferID]
		o.OfferID, o.Quantity = item.OfferID, item.Quantity
		switch {
		case !exists:
			o.Issue = "removed"
		case o.Stock < item.Quantity:
			o.Issue = "stock"
		case o.Price != *item.Expected:
			o.Issue = "price"
		}
		if o.Issue != "" {
			result.Valid = false
		} else {
			o.Subtotal = o.Price * int64(o.Quantity)
			result.Total += o.Subtotal
		}
		result.Items = append(result.Items, o)
	}
	return result, nil
}
