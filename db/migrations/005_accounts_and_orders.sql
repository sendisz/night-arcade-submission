CREATE TABLE accounts (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email text NOT NULL UNIQUE,
    password_hash text NOT NULL
);
CREATE TABLE sessions (
    token_hash bytea PRIMARY KEY,
    account_id bigint NOT NULL REFERENCES accounts ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_expiry ON sessions(expires_at);

CREATE TABLE orders (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    account_id bigint NOT NULL REFERENCES accounts,
    attempt uuid NOT NULL,
    request_hash bytea NOT NULL,
    total_cents bigint NOT NULL DEFAULT 0 CHECK (total_cents >= 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (account_id, attempt)
);
CREATE INDEX orders_by_owner ON orders(account_id, id DESC);

-- Each purchased copy has its own demo key and immutable offer details.
CREATE TABLE order_keys (
    demo_key text PRIMARY KEY,
    order_id bigint NOT NULL REFERENCES orders,
    offer_id integer NOT NULL,
    title text NOT NULL,
    seller text NOT NULL,
    platform text NOT NULL,
    region text NOT NULL,
    unit_cents integer NOT NULL CHECK (unit_cents >= 0)
);
CREATE INDEX keys_by_order ON order_keys(order_id);

