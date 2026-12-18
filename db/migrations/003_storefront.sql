CREATE EXTENSION IF NOT EXISTS pg_trgm;

ALTER TABLE games ADD COLUMN added_at timestamptz NOT NULL DEFAULT now();
-- Backfill catalog arrival dates for the original demo releases.
UPDATE games AS g SET added_at = seed.added_at::date
FROM (VALUES
    ('midnight-overdrive','2026-10-12'), ('orbit-of-silence','2026-11-06'),
    ('ember-passage','2026-09-04'), ('below-the-blue','2026-12-10'),
    ('crimson-canopy','2026-10-23'), ('vector-rush','2026-11-20'),
    ('skyglass-garden','2026-12-14'), ('northbound-signal','2026-11-27'),
    ('amethyst-choir','2026-12-04'), ('iron-hollow','2026-10-02'),
    ('the-last-lookout','2026-09-18'), ('astral-freight','2026-12-16')
) AS seed(slug, added_at) WHERE g.slug = seed.slug;

ALTER TABLE offers ADD COLUMN original_cents integer CHECK (original_cents > price_cents);
UPDATE offers AS o SET original_cents = sale.original_cents
FROM (VALUES ('ember-passage',1599), ('crimson-canopy',2999),
             ('iron-hollow',2199), ('orbit-of-silence',2499)) AS sale(slug, original_cents)
WHERE o.game_slug = sale.slug AND o.platform = 'Steam' AND o.region = 'Global';

CREATE TABLE home_sections (
    kind text PRIMARY KEY CHECK (kind IN ('featured','deals','arrivals')),
    title text NOT NULL,
    position integer NOT NULL UNIQUE,
    item_limit integer NOT NULL CHECK (item_limit BETWEEN 1 AND 12)
);
INSERT INTO home_sections VALUES
    ('featured','Featured games',1,3), ('deals','Arcade deals',2,4), ('arrivals','New arrivals',3,4);

CREATE TABLE featured_picks (
    game_slug text PRIMARY KEY REFERENCES games(slug),
    position integer NOT NULL UNIQUE
);
INSERT INTO featured_picks VALUES ('midnight-overdrive',1), ('northbound-signal',2), ('skyglass-garden',3);
