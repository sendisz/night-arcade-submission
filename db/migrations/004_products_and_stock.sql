ALTER TABLE offers ADD COLUMN stock integer NOT NULL DEFAULT 0 CHECK (stock >= 0);
UPDATE offers SET stock = CASE platform WHEN 'Steam' THEN 12 WHEN 'Xbox' THEN 4 ELSE 6 END;

ALTER TABLE games ADD COLUMN overview text NOT NULL DEFAULT '';
ALTER TABLE games ADD COLUMN play_mode text NOT NULL DEFAULT 'Single player';
UPDATE games AS g SET overview = details.overview, play_mode = details.mode
FROM (VALUES
 ('midnight-overdrive','Thread a custom coupe through five neon districts. Learn the shortcuts in time trials, then race a friend for the fastest route home.','Solo or local multiplayer'),
 ('orbit-of-silence','Land on quiet moons and triangulate a lost transmission. Your recorder turns the sounds of each landscape into clues.','Single player'),
 ('ember-passage','Travel between canyon settlements with a map that changes after every sandstorm. Trade stories for shelter and trace a path through the archways.','Single player'),
 ('below-the-blue','Restore a deep-sea laboratory one flooded chamber at a time. Balance air and power while a new ecosystem grows outside the glass.','Single player'),
 ('crimson-canopy','Follow the courier’s trail across misty shrines. Read an opponent’s stance and time your parry to reach the next mountain pass.','Single player'),
 ('vector-rush','Tune a hoverbike for banked corners and track down cleaner lines through a solar city. Race against a friend on the same screen.','Solo or local multiplayer'),
 ('skyglass-garden','Collect windborne seeds, build glasshouses and arrange a floating conservatory. Every island brings a different climate to plant for.','Single player'),
 ('northbound-signal','Plot a safe route across an ice shelf in a tracked rover. Repair relay beacons while the weather closes in.','Single player'),
 ('amethyst-choir','Follow a melody through resonant crystal halls. Match pitches and redirect sound to wake the cathedral’s pipe organ.','Single player'),
 ('iron-hollow','Direct a crew of salvage machines in a terraced pit. Recover lost equipment while keeping the supply lift running.','Single player'),
 ('the-last-lookout','Keep watch over a forest after dark. Compare radio calls with your field notes to locate a signal that moves between towers.','Single player'),
 ('astral-freight','Design a rail network above a ringed planet. Coordinate departures, balance cargo and reroute freight through orbital junctions.','Single player')
) AS details(slug,overview,mode) WHERE details.slug=g.slug;
