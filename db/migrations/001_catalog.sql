CREATE TABLE games (
    slug text PRIMARY KEY,
    title text NOT NULL,
    genre text NOT NULL,
    description text NOT NULL,
    artwork text NOT NULL,
    banner text NOT NULL DEFAULT '',
    featured boolean NOT NULL DEFAULT false
);

CREATE UNIQUE INDEX one_featured_game ON games (featured) WHERE featured;

CREATE TABLE sellers (
    slug text PRIMARY KEY,
    name text NOT NULL UNIQUE
);

CREATE TABLE offers (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    game_slug text NOT NULL REFERENCES games(slug),
    seller_slug text NOT NULL REFERENCES sellers(slug),
    platform text NOT NULL,
    region text NOT NULL,
    price_cents integer NOT NULL CHECK (price_cents >= 0),
    UNIQUE (game_slug, seller_slug, platform, region)
);
