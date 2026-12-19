ALTER TABLE ideas ADD COLUMN featuredUntil TEXT;
UPDATE ideas SET featuredUntil=strftime('%Y-%m-%dT%H:%M:%fZ','now','+7 days') WHERE featured=1;
