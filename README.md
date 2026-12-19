# Night Arcade

Night Arcade is a game-key marketplace for the Eneba internship assignment. Browse 24 fictional games, compare offers from three sellers, and buy a demo key. The storefront uses original artwork, a bright purple palette, and lime accents across desktop and mobile.

[Live demo](https://night-arcade-x0te.onrender.com) · [Full AI conversation](AI-CONVERSATION.md)

Render’s Free web service sleeps after 15 minutes without traffic. Allow about a minute for the first request to wake it. Orders, accounts, and inventory persist in the project’s Neon Free PostgreSQL database. [Render cold-start documentation](https://render.com/docs/free#spinning-down-on-idle)

## Try the purchase flow

1. From any page, search for `midnigt` or `overdr` to find *Midnight Overdrive*. In the store, filter by platform, activation region, or price and change the sort order.
2. Open the product page, compare seller offers, and add the platform and region you want. Change the quantity in the cart or refresh the page to see it persist.
3. Register or sign in from the cart. Choose **Decline demo payment** to keep the cart, then **Approve demo payment** to receive one fictional key per copy.
4. Open **Account → Order history** to revisit the receipt and keys.

## Local setup

Use Node.js 24 with npm, Go 1.26 or newer, and PostgreSQL 17 with `pg_trgm` available. Docker Compose v2 can run PostgreSQL for you. Run all commands from the repository root.

1. Copy the local configuration.

   ```sh
   cp .env.example .env
   ```

   In PowerShell, use `Copy-Item .env.example .env`. The sample matches the loopback-only Compose database. If you already run PostgreSQL, set `DATABASE_URL` to a dedicated empty database. Its role must be able to create tables and enable `pg_trgm`.

2. Start the database and API in the first terminal. With your own PostgreSQL instance, skip the Compose command.

   ```sh
   docker compose up -d --wait db
   go run ./server
   ```

   Go applies pending SQL migrations and seeds 24 games, three sellers, and 72 offers on first startup. Check database readiness at [localhost:8080/api/health](http://localhost:8080/api/health).

3. Start the frontend in a second terminal.

   ```sh
   npm --prefix web ci --include=dev
   npm --prefix web run dev
   ```

   Open the URL Vite prints, usually [localhost:5173](http://localhost:5173). Vite proxies `/api` to Go. Restart Go after backend changes. Stop the processes with Ctrl+C and use `docker compose stop db` to stop PostgreSQL while preserving its volume.

| Setting | Purpose |
| --- | --- |
| `DATABASE_URL` | Required PostgreSQL connection string. Keep the hosted TLS connection string in Render’s secret environment. |
| `PORT` | Go’s listening port, default `8080`. Vite reads the same setting for its development proxy. |
| `BIND_HOST` | Defaults to `127.0.0.1` locally. Render uses `0.0.0.0`. |
| `COOKIE_SECURE` | Set to `false` for local HTTP as shown in the sample. Render always uses secure cookies. |

## Architecture and technical decisions

React and TypeScript render the storefront. Vite builds static assets into `web/dist`. In production, a single Go process serves those assets and the REST API from one origin, so the browser can use a first-party session cookie. PostgreSQL handles the catalog, search, sessions, inventory, and orders.

| Area | How it works |
| --- | --- |
| Homepage | `GET /api/home` reads section titles, order, and limits from PostgreSQL. The database supplies featured games, promotions, curated recommendations, discounts, and new arrivals. `GET /api/filters` provides platform links and illustrated genre categories. |
| Catalog and search | `GET /api/games` applies filters to individual seller offers. Price sorting uses the lowest matching in-stock price. Exact and partial title matches rank first, with `pg_trgm` word similarity for queries of at least three characters. Prices in page URLs use euros. The API uses integer cents. |
| Products and cart | A game has multiple offers, each with its own seller, platform, region, price, and stock. The browser saves offer IDs, quantities, and last-seen prices. `POST /api/cart/quote` checks them against current inventory before displaying the total. |
| Authentication | Passwords use bcrypt. The browser receives a seven-day HttpOnly, SameSite=Lax session cookie. PostgreSQL stores the token digest and expiry. Logout revokes the session. Order and key queries are scoped to the signed-in account. |
| Checkout | `POST /api/checkout` locks the selected offers in ID order, rechecks prices and stock, and commits the inventory deduction, receipt, and unique keys in one transaction. A unique checkout attempt ID per account makes retries return the original order. Receipts retain the price and seller details at purchase. |

The implementation is divided into [React screens](web/src), [Go handlers and queries](server), and [numbered SQL migrations](db/migrations). Go embeds the migrations and serializes startup with a PostgreSQL advisory lock. Go sends fresh HTML and API responses on each request. Browsers revalidate artwork and can keep fingerprinted Vite files for a year. The [Render Blueprint](render.yaml) records the free service’s build command, port binding, and health check.

## Run the tests

Start with the Go checks and a production frontend build.

```sh
go test ./...
go vet ./...
npm --prefix web ci --include=dev
npm --prefix web run build
```

With the database running, start `go run ./server` from the repository root and open [localhost:8080](http://localhost:8080) to use the built storefront. To run a compiled binary, use `go build -o bin/night-arcade ./server` followed by `./bin/night-arcade`. On Windows, use `bin/night-arcade.exe` as the build output and run `.\bin\night-arcade.exe`.

Run the following checks from another terminal against a freshly seeded local test database.

```sh
node scripts/smoke.mjs http://127.0.0.1:8080
node scripts/checkout-smoke.mjs http://127.0.0.1:8080 --race-stock
```

- The storefront suite is read-only. It checks database health, built pages, artwork, homepage collections, filters, sorting, typo search, product pages, and cart validation. To verify the deployment, run `node scripts/smoke.mjs https://night-arcade-x0te.onrender.com`.
- The checkout suite creates test accounts and consumes demo inventory. It checks cookie handling, logout, failed payments, stale prices, duplicate submissions, unique keys, and order ownership. The optional `--race-stock` case sends two competing purchases and checks the final stock. To test development proxy behavior, pass the Vite URL to the checkout suite.
- For a browser check, follow the purchase flow above at desktop and mobile widths. Verify that refreshing preserves the cart, signing in returns to checkout, and signing out prevents access to the receipt.

## Known limitations

- Payments are simulated. Keys are fictional and cannot activate commercial games.
- Inventory is finite. Adding an offer to the cart does not reserve it. Another purchase can change availability before checkout, and restarting the server preserves those changes.
- The guest cart belongs to the browser profile. Clearing site storage clears the cart. Signed-in order history is stored on the server.
- The sign-in throttle is in memory and resets when the Go process restarts. The demo has no email verification or password recovery.
- Search is tuned for a small English-language catalog. One- and two-character queries support literal matches. Fuzzy matching starts at three characters.
