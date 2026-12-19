package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/lib/pq"
)

type game struct {
	Overview    string          `json:"overview"`
	PlayMode    string          `json:"playMode"`
	Slug        string          `json:"slug"`
	Title       string          `json:"title"`
	Genre       string          `json:"genre"`
	Description string          `json:"description"`
	Artwork     string          `json:"artwork"`
	Banner      string          `json:"banner,omitempty"`
	Offers      json.RawMessage `json:"offers"`
}

type catalogOptions struct {
	slug, genre                            string
	query, platform, region, sort, section string
	min, max                               *int
	limit                                  int
}

var sortOrder = map[string]string{
	"relevance":  "CASE WHEN lower(g.title) = lower($1) THEN 0 WHEN strpos(lower(g.title),lower($1)) > 0 THEN 1 ELSE 2 END, word_similarity(lower($1), lower(g.title)) DESC",
	"price-asc":  "min(o.price_cents) FILTER (WHERE o.stock>0) ASC NULLS LAST",
	"price-desc": "min(o.price_cents) FILTER (WHERE o.stock>0) DESC NULLS LAST",
	"title":      "lower(g.title)",
	"newest":     "g.added_at DESC",
}

func priceBound(value string) (*int, error) {
	if value == "" {
		return nil, nil
	}
	cents, err := strconv.ParseInt(value, 10, 32)
	if err != nil || cents < 0 {
		return nil, errors.New("price bounds must be non-negative integer cents")
	}
	result := int(cents)
	return &result, nil
}

func parseOptions(values url.Values) (catalogOptions, error) {
	f := catalogOptions{query: strings.TrimSpace(values.Get("q")), platform: values.Get("platform"), region: values.Get("region"), sort: values.Get("sort")}
	f.genre = values.Get("genre")
	f.section = values.Get("collection")
	switch f.section {
	case "", "deals", "recommended":
	default:
		return f, errors.New("unknown collection")
	}
	for _, field := range []string{f.query, f.platform, f.region, f.genre} {
		if !utf8.ValidString(field) || strings.ContainsRune(field, 0) || utf8.RuneCountInString(field) > 150 {
			return f, errors.New("use up to 150 characters in each search or filter field")
		}
	}
	if f.sort == "" {
		f.sort = "relevance"
	}
	if _, ok := sortOrder[f.sort]; !ok {
		return f, errors.New("unknown sort order")
	}
	var err error
	if f.min, err = priceBound(values.Get("min")); err != nil {
		return f, err
	}
	if f.max, err = priceBound(values.Get("max")); err != nil {
		return f, err
	}
	if f.min != nil && f.max != nil && *f.min > *f.max {
		return f, errors.New("minimum price exceeds maximum price")
	}
	return f, nil
}

func readCatalog(ctx context.Context, database *sql.DB, f catalogOptions) ([]game, error) {
	// All interpolated ordering expressions are selected by application code.
	order := sortOrder[f.sort]
	switch f.section {
	case "featured":
		order = "p.position"
	case "recommended", "promotions":
		order = "pick.position"
	case "deals":
		order = "max(o.original_cents-o.price_cents) DESC"
	case "arrivals":
		order = sortOrder["newest"]
	case "legacy":
		order = "lower(g.title)"
	}
	if f.section != "" && f.sort != "" && f.sort != "relevance" {
		order = sortOrder[f.sort]
	}
	query := `SELECT g.slug,g.title,g.genre,g.description,g.artwork,g.banner,g.overview,g.play_mode,
        json_agg(json_build_object('id',o.id,'seller',s.name,'platform',o.platform,
            'region',o.region,'priceCents',o.price_cents,'originalCents',o.original_cents,'stock',o.stock)
            ORDER BY (o.stock>0) DESC,o.price_cents,o.id)
        FROM games g JOIN offers o ON o.game_slug=g.slug JOIN sellers s ON s.slug=o.seller_slug
        LEFT JOIN featured_picks p ON p.game_slug=g.slug
        LEFT JOIN home_picks pick ON pick.game_slug=g.slug AND pick.kind=$6
        WHERE ($1='' OR strpos(lower(g.title),lower($1))>0 OR
            (length($1)>=3 AND word_similarity(lower($1),lower(g.title))>=0.45))
          AND ($2='' OR o.platform=$2) AND ($3='' OR o.region=$3)
          AND ($4::integer IS NULL OR o.price_cents >= $4)
          AND ($5::integer IS NULL OR o.price_cents <= $5)
          AND ($6!='featured' OR p.position IS NOT NULL)
          AND ($6!='deals' OR (o.original_cents > o.price_cents AND o.stock>0))
          AND ($6!='legacy' OR g.featured)
          AND ($8='' OR g.slug=$8)
          AND ($9='' OR g.genre=$9)
          AND ($6 NOT IN ('promotions','recommended') OR pick.position IS NOT NULL)
        GROUP BY g.slug,p.position,pick.position
        ORDER BY ` + order + `, lower(g.title),g.slug LIMIT nullif($7::integer,0)`
	rows, err := database.QueryContext(ctx, query, f.query, f.platform, f.region, f.min, f.max, f.section, f.limit, f.slug, f.genre)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	games := []game{}
	for rows.Next() {
		var g game
		if err := rows.Scan(&g.Slug, &g.Title, &g.Genre, &g.Description, &g.Artwork, &g.Banner, &g.Overview, &g.PlayMode, &g.Offers); err != nil {
			return nil, err
		}
		games = append(games, g)
	}
	return games, rows.Err()
}

type homeSection struct {
	Kind  string `json:"kind"`
	Title string `json:"title"`
	limit int
	Games []game `json:"games"`
}

func homepage(ctx context.Context, db *sql.DB) ([]homeSection, error) {
	rows, err := db.QueryContext(ctx, "SELECT kind,title,item_limit FROM home_sections ORDER BY position")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	sections := []homeSection{}
	for rows.Next() {
		var section homeSection
		if err := rows.Scan(&section.Kind, &section.Title, &section.limit); err != nil {
			return nil, err
		}
		sections = append(sections, section)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for i := range sections {
		s := &sections[i]
		s.Games, err = readCatalog(ctx, db, catalogOptions{section: s.Kind, limit: s.limit})
		if err != nil {
			return nil, err
		}
	}
	return sections, nil
}

func storefront(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
		defer cancel()
		var data any
		var err error
		if slug := r.PathValue("slug"); slug != "" {
			games, err := readCatalog(ctx, db, catalogOptions{slug: slug, sort: "title"})
			if err != nil {
				log.Printf("read product: %v", err)
				respond(w, 503, map[string]string{"error": "Product unavailable"})
				return
			}
			if len(games) == 0 {
				respond(w, 404, map[string]string{"error": "Game not found"})
				return
			}
			respond(w, 200, games[0])
			return
		}
		switch r.URL.Path {
		case "/api/home":
			data, err = homepage(ctx, db)
		case "/api/filters":
			var options struct {
				Platforms []string        `json:"platforms"`
				Regions   []string        `json:"regions"`
				Genres    json.RawMessage `json:"genres"`
			}
			err = db.QueryRowContext(ctx, `SELECT ARRAY(SELECT DISTINCT platform FROM offers ORDER BY platform),
                ARRAY(SELECT DISTINCT region FROM offers ORDER BY region),
                (SELECT coalesce(json_agg(category ORDER BY name),'[]')
                 FROM (SELECT DISTINCT ON (genre) genre AS name, artwork FROM games
                       WHERE EXISTS (SELECT 1 FROM offers WHERE game_slug=games.slug)
                       ORDER BY genre, added_at DESC, slug) category)`).
				Scan(pq.Array(&options.Platforms), pq.Array(&options.Regions), &options.Genres)
			data = options
		case "/api/featured":
			data, err = readCatalog(ctx, db, catalogOptions{section: "legacy"})
		case "/api/games":
			filters, parseErr := parseOptions(r.URL.Query())
			if parseErr != nil {
				respond(w, 400, map[string]string{"error": parseErr.Error()})
				return
			}
			data, err = readCatalog(ctx, db, filters)
		default:
			err = fmt.Errorf("unknown storefront path %s", r.URL.Path)
		}
		if err != nil {
			log.Printf("read storefront: %v", err)
			respond(w, 503, map[string]string{"error": "Store unavailable"})
			return
		}
		respond(w, 200, data)
	}
}
