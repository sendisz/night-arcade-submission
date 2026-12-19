-- Extend the catalog without replacing offers referenced by existing carts and receipts.
INSERT INTO games (slug,title,genre,artwork,description,overview,play_mode,added_at) VALUES
 ('cloud-corsair','Cloud Corsair','Adventure','/art/cloud-corsair.webp',
  'Hoist the sun sails and chase a stolen compass above the clouds.',
  'Captain a skyship through moving islands. Recruit a crew in floating harbors, board rival ships and use wind currents to escape the royal fleet.',
  'Single player','2026-12-19'),
 ('stagfall','Stagfall','Mystery','/art/stagfall.webp',
  'Follow a stag whose tracks appear only in moonlight.',
  'Photograph strange markings and compare the forest at dusk and dawn. A shuttered lodge holds the last clues to a missing survey team.',
  'Single player','2026-12-18'),
 ('coastline-redline','Coastline Redline','Racing','/art/coastline-redline.webp',
  'Race a hand-built motorcycle along the coastal sunrise circuit.',
  'Choose a gear ratio for each mountain pass and master the braking points above the sea. Challenge a friend on the same screen.',
  'Solo or local multiplayer','2026-12-17'),
 ('moss-and-motor','Moss and Motor','Cozy sim','/art/moss-and-motor.webp',
  'Help a tiny garden robot grow a home in a forgotten greenhouse.',
  'Repair a leaky irrigation system, trade cuttings with visiting birds and coax rare plants into bloom through four quiet seasons.',
  'Single player','2026-12-15'),
 ('bastion-nine','Bastion Nine','Action','/art/bastion-nine.webp',
  'Pilot a rescue mech through a city caught in an electric storm.',
  'Swap armor for mobility between missions. Shield evacuation routes, clear the rooftops and defend the final power station with a co-pilot.',
  'Solo or online co-op','2026-12-13'),
 ('glacier-wake','Glacier Wake','Survival','/art/glacier-wake.webp',
  'Paddle a red kayak through a shifting maze of sea ice.',
  'Read tides and chart the mouths of submerged caves. Keep your supplies dry and find a sheltered campsite before the next freeze.',
  'Single player','2026-12-11'),
 ('atlas-of-light','Atlas of Light','Puzzle','/art/atlas-of-light.webp',
  'Rebuild a map of the heavens inside a clockwork observatory.',
  'Rotate brass orreries, bend light through lenses and compare star charts to unlock the cartographer’s final room.',
  'Single player','2026-12-08'),
 ('alpine-express','Alpine Express','Management','/art/alpine-express.webp',
  'Run a mountain railway through a chain of lakeside towns.',
  'Plan timetables around passing loops, deliver mail and restore a scenic steam line. Adapt your routes when the snow closes a pass.',
  'Single player','2026-12-07'),
 ('bell-of-ashes','Bell of Ashes','Action','/art/bell-of-ashes.webp',
  'Carry a cursed bell through the ruins of a fallen citadel.',
  'Chain together resonant strikes and turn the echoes against the guardians. Each tower changes the rhythm of the battles beyond it.',
  'Single player','2026-12-02'),
 ('reef-relay','Reef Relay','Simulation','/art/reef-relay.webp',
  'Guide a diving drone through a reef of luminous jellyfish.',
  'Calibrate your sensors, track the migration of deep-sea creatures and establish a network of coral nurseries on the ocean floor.',
  'Single player','2026-11-25'),
 ('solar-drift','Solar Drift','Exploration','/art/solar-drift.webp',
  'Fly the rings of a red planet in a gold-winged scout ship.',
  'Catch gravitational currents to reach derelict stations and photograph rare solar events before the planet slips into eclipse.',
  'Single player','2026-11-15'),
 ('lantern-noodles','Lantern Noodles','Management','/art/lantern-noodles.webp',
  'Serve steaming bowls of ramen at a bustling night market.',
  'Balance broth, toppings and a queue of hungry neighbors. Run the stall alone or share the kitchen with a friend to unlock new recipes.',
  'Solo or local multiplayer','2026-11-12');

WITH prices(slug, cents, original, console) AS (VALUES
 ('cloud-corsair',2199,3499,'Xbox'), ('stagfall',1249,NULL,'PlayStation'),
 ('coastline-redline',1699,2499,'PlayStation'), ('moss-and-motor',799,1499,'Xbox'),
 ('bastion-nine',2499,3999,'Xbox'), ('glacier-wake',1149,NULL,'PlayStation'),
 ('atlas-of-light',949,NULL,'Xbox'), ('alpine-express',1599,2199,'PlayStation'),
 ('bell-of-ashes',1799,2999,'Xbox'), ('reef-relay',699,1199,'PlayStation'),
 ('solar-drift',1299,NULL,'Xbox'), ('lantern-noodles',849,NULL,'PlayStation')
)
INSERT INTO offers(game_slug,seller_slug,platform,region,price_cents,original_cents,stock)
SELECT p.slug, o.seller, o.platform, o.region, o.cents, o.original, o.stock
FROM prices p CROSS JOIN LATERAL (VALUES
 ('lunar-locker','Steam','Global',p.cents,p.original,16),
 ('pixel-port','Steam','Europe',p.cents+125,NULL,10),
 ('violet-vault',p.console,'Global',p.cents+250,NULL,8)
) AS o(seller,platform,region,cents,original,stock);

UPDATE games SET banner='/art/' || slug || '-wide.webp'
WHERE slug IN ('northbound-signal','skyglass-garden');

ALTER TABLE home_sections DROP CONSTRAINT home_sections_kind_check;
ALTER TABLE home_sections ADD CHECK (kind IN ('featured','promotions','recommended','deals','arrivals'));
UPDATE home_sections SET position=4, title='Best deals', item_limit=6 WHERE kind='deals';
UPDATE home_sections SET position=5, item_limit=6 WHERE kind='arrivals';
INSERT INTO home_sections VALUES ('promotions','Spotlight',2,2), ('recommended','Recommended games',3,6);

CREATE TABLE home_picks (
    kind text NOT NULL REFERENCES home_sections(kind),
    game_slug text NOT NULL REFERENCES games(slug),
    position integer NOT NULL,
    PRIMARY KEY (kind,game_slug),
    UNIQUE (kind,position)
);
INSERT INTO home_picks VALUES
 ('promotions','bell-of-ashes',1), ('promotions','moss-and-motor',2),
 ('recommended','crimson-canopy',1), ('recommended','solar-drift',2),
 ('recommended','lantern-noodles',3), ('recommended','orbit-of-silence',4),
 ('recommended','vector-rush',5), ('recommended','atlas-of-light',6),
 ('recommended','iron-hollow',7), ('recommended','the-last-lookout',8),
 ('recommended','reef-relay',9), ('recommended','glacier-wake',10),
 ('recommended','amethyst-choir',11), ('recommended','ember-passage',12);
