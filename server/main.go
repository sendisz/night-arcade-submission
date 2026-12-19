package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"log"
	"net"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/joho/godotenv"
	_ "github.com/lib/pq"
	"nightarcade/db"
)

func main() {
	if err := godotenv.Load(); err != nil && !errors.Is(err, os.ErrNotExist) {
		log.Fatal("cannot read .env")
	}
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		log.Fatal("DATABASE_URL is required. See .env.example.")
	}
	database, err := sql.Open("postgres", url)
	if err != nil {
		log.Fatal("invalid DATABASE_URL")
	}
	defer database.Close()
	database.SetMaxOpenConns(5)
	database.SetMaxIdleConns(2)
	database.SetConnMaxIdleTime(time.Minute)
	ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
	defer cancel()
	if err := db.Apply(ctx, database); err != nil {
		log.Fatalf("database setup failed: %v", err)
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
		defer cancel()
		if err := database.PingContext(ctx); err != nil {
			respond(w, http.StatusServiceUnavailable, map[string]string{"status": "unavailable"})
			return
		}
		respond(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	for _, path := range []string{"/api/games", "/api/featured", "/api/home", "/api/filters"} {
		mux.HandleFunc("GET "+path, storefront(database))
	}
	mux.HandleFunc("GET /api/games/{slug}", storefront(database))
	mux.HandleFunc("POST /api/cart/quote", quoteCart(database))
	mux.HandleFunc("POST /api/auth/register", credentials(database, true))
	mux.HandleFunc("POST /api/auth/login", credentials(database, false))
	mux.HandleFunc("POST /api/auth/logout", logout(database))
	mux.HandleFunc("GET /api/session", func(w http.ResponseWriter, r *http.Request) {
		a, err := currentAccount(database, r)
		if errors.Is(err, sql.ErrNoRows) {
			respond(w, 200, nil)
			return
		}
		if err != nil {
			fail(w, 503, "Could not check your session.")
			return
		}
		respond(w, 200, a)
	})
	mux.HandleFunc("POST /api/checkout", checkout(database))
	mux.HandleFunc("GET /api/orders", orderHistory(database))
	mux.HandleFunc("GET /api/orders/{id}", orderDetail(database))
	servePage := func(w http.ResponseWriter, r *http.Request, status int) {
		// Always send the current Vite entry point, even with an older If-Modified-Since.
		page, err := os.ReadFile("web/dist/index.html")
		if err != nil {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.WriteHeader(status)
		w.Write(page)
	}
	for _, path := range []string{"/{$}", "/store", "/games/{slug}", "/cart", "/account", "/orders", "/orders/{id}"} {
		mux.HandleFunc("GET "+path, func(w http.ResponseWriter, r *http.Request) {
			servePage(w, r, http.StatusOK)
		})
	}
	mux.HandleFunc("GET /api/", http.NotFound)
	static := http.FileServer(http.Dir("web/dist"))
	for _, prefix := range []string{"/art/", "/assets/"} {
		mux.HandleFunc("GET "+prefix, func(w http.ResponseWriter, r *http.Request) {
			if strings.HasSuffix(r.URL.Path, "/") {
				http.NotFound(w, r)
				return
			}
			if prefix == "/assets/" {
				w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
			} else {
				w.Header().Set("Cache-Control", "public, no-cache")
			}
			static.ServeHTTP(w, r)
		})
	}
	mux.HandleFunc("GET /", func(w http.ResponseWriter, r *http.Request) {
		if !strings.Contains(r.Header.Get("Accept"), "text/html") {
			http.NotFound(w, r)
			return
		}
		servePage(w, r, http.StatusNotFound)
	})

	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	host := os.Getenv("BIND_HOST")
	if host == "" {
		host = "127.0.0.1"
	}
	addr := net.JoinHostPort(host, port)
	handler := http.NewCrossOriginProtection().Handler(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "private, no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'")
		w.Header().Set("Referrer-Policy", "strict-origin-when-cross-origin")
		mux.ServeHTTP(w, r)
	}))
	server := &http.Server{Addr: addr, Handler: handler, ReadTimeout: 15 * time.Second, ReadHeaderTimeout: 5 * time.Second, WriteTimeout: 30 * time.Second, IdleTimeout: 60 * time.Second}
	log.Printf("Night Arcade listening on %s", addr)
	log.Fatal(server.ListenAndServe())
}

func respond(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(value); err != nil {
		log.Printf("write response: %v", err)
	}
}
