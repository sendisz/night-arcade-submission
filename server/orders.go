package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"time"
)

type purchase struct {
	AccountID int64      `json:"accountId,omitempty"`
	Attempt   string     `json:"attempt"`
	Payment   string     `json:"payment"`
	Items     []cartItem `json:"items"`
}
type receipt struct {
	ID      int64     `json:"id"`
	Created time.Time `json:"createdAt"`
	Total   int64     `json:"totalCents"`
}
type purchasedKey struct {
	Title    string `json:"title"`
	Seller   string `json:"seller"`
	Platform string `json:"platform"`
	Region   string `json:"region"`
	Unit     int64  `json:"priceCents"`
	Key      string `json:"key"`
}

var uuidPattern = regexp.MustCompile("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")

func checkout(db *sql.DB) http.HandlerFunc {
	return signedIn(db, func(w http.ResponseWriter, r *http.Request, a account) {
		var input purchase
		if !readJSON(w, r, &input) {
			return
		}
		if input.AccountID != 0 && input.AccountID != a.ID {
			fail(w, 409, "Your signed-in account changed. Refresh and review your cart.")
			return
		}
		ids := cartIDs(input.Items)
		if len(ids) == 0 || !uuidPattern.MatchString(input.Attempt) || (input.Payment != "approve" && input.Payment != "decline") {
			fail(w, 400, "Choose a demo payment and send a valid cart and checkout ID.")
			return
		}
		sort.Slice(input.Items, func(i, j int) bool { return input.Items[i].OfferID < input.Items[j].OfferID })
		encoded, _ := json.Marshal(input)
		fingerprint := sha256.Sum256(encoded)
		ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
		defer cancel()
		tx, err := db.BeginTx(ctx, nil)
		if err != nil {
			fail(w, 503, "Checkout unavailable. Retry the same purchase.")
			return
		}
		defer tx.Rollback()
		var id int64
		// The unique constraint serializes duplicate attempts, even across instances.
		err = tx.QueryRowContext(ctx, `INSERT INTO orders(account_id,attempt,request_hash)
    VALUES($1,$2,$3) ON CONFLICT(account_id,attempt) DO NOTHING RETURNING id`, a.ID, input.Attempt, fingerprint[:]).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			var saved []byte
			err = tx.QueryRowContext(ctx, "SELECT id,request_hash FROM orders WHERE account_id=$1 AND attempt=$2", a.ID, input.Attempt).Scan(&id, &saved)
			if err != nil {
				fail(w, 503, "Could not confirm the prior purchase.")
				return
			}
			if !bytes.Equal(saved, fingerprint[:]) {
				fail(w, 409, "This checkout ID was already used for a different purchase.")
				return
			}
			respond(w, 200, map[string]int64{"id": id})
			return
		}
		if err != nil {
			fail(w, 503, "Could not start checkout.")
			return
		}
		q, err := loadQuote(ctx, tx, ids, input.Items, true)
		if err != nil {
			fail(w, 503, "Could not verify the offers.")
			return
		}
		if !q.Valid {
			fail(w, 409, "A price or stock level changed. Review your cart.")
			return
		}
		if input.Payment == "decline" {
			fail(w, 402, "Demo payment declined. Your cart is saved.")
			return
		}
		for _, item := range q.Items {
			_, err = tx.ExecContext(ctx, "UPDATE offers SET stock=stock-$2 WHERE id=$1", item.OfferID, item.Quantity)
			if err == nil {
				_, err = tx.ExecContext(ctx, `INSERT INTO order_keys(demo_key,order_id,offer_id,title,seller,platform,region,unit_cents)
     SELECT 'DEMO-'||upper(gen_random_uuid()::text),$1,$2,$3,$4,$5,$6,$7 FROM generate_series(1,$8::integer)`,
					id, item.OfferID, item.Title, item.Seller, item.Platform, item.Region, item.Price, item.Quantity)
			}
			if err != nil {
				fail(w, 503, "Could not fulfill this purchase. Retry the same purchase.")
				return
			}
		}
		_, err = tx.ExecContext(ctx, "UPDATE orders SET total_cents=$1 WHERE id=$2", q.Total, id)
		if err != nil || tx.Commit() != nil {
			fail(w, 503, "Could not confirm completion. Retry the same purchase.")
			return
		}
		respond(w, 201, map[string]int64{"id": id})
	})
}

func orderHistory(db *sql.DB) http.HandlerFunc {
	return signedIn(db, func(w http.ResponseWriter, r *http.Request, a account) {
		rows, err := db.QueryContext(r.Context(), "SELECT id,created_at,total_cents FROM orders WHERE account_id=$1 ORDER BY id DESC", a.ID)
		if err != nil {
			fail(w, 503, "Could not load orders.")
			return
		}
		defer rows.Close()
		list := []receipt{}
		for rows.Next() {
			var o receipt
			if err = rows.Scan(&o.ID, &o.Created, &o.Total); err != nil {
				fail(w, 503, "Could not read orders.")
				return
			}
			list = append(list, o)
		}
		if rows.Err() != nil {
			fail(w, 503, "Could not read orders.")
			return
		}
		respond(w, 200, list)
	})
}
func orderDetail(db *sql.DB) http.HandlerFunc {
	return signedIn(db, func(w http.ResponseWriter, r *http.Request, a account) {
		id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil || id < 1 {
			fail(w, 404, "Order not found.")
			return
		}
		var detail struct {
			receipt
			Keys []purchasedKey `json:"keys"`
		}
		ctx := r.Context()
		err = db.QueryRowContext(ctx, "SELECT id,created_at,total_cents FROM orders WHERE id=$1 AND account_id=$2", id, a.ID).Scan(&detail.ID, &detail.Created, &detail.Total)
		if errors.Is(err, sql.ErrNoRows) {
			fail(w, 404, "Order not found.")
			return
		}
		if err != nil {
			fail(w, 503, "Could not load your order.")
			return
		}
		rows, err := db.QueryContext(ctx, `SELECT k.title,k.seller,k.platform,k.region,k.unit_cents,k.demo_key FROM order_keys k
   JOIN orders o ON o.id=k.order_id WHERE o.id=$1 AND o.account_id=$2 ORDER BY k.offer_id,k.demo_key`, id, a.ID)
		if err != nil {
			fail(w, 503, "Could not load your keys.")
			return
		}
		defer rows.Close()
		for rows.Next() {
			var k purchasedKey
			if err = rows.Scan(&k.Title, &k.Seller, &k.Platform, &k.Region, &k.Unit, &k.Key); err != nil {
				fail(w, 503, "Could not read your keys.")
				return
			}
			detail.Keys = append(detail.Keys, k)
		}
		if rows.Err() != nil {
			fail(w, 503, "Could not read your keys.")
			return
		}
		respond(w, 200, detail)
	})
}
