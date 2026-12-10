-- The survey's D1 database: one row per response. Run once (D1 console in the dashboard, or: npx wrangler d1 execute space-survey --remote --file worker/schema.sql).
CREATE TABLE IF NOT EXISTS responses (
	response_id TEXT PRIMARY KEY,                 -- the page's random id; a retry with the same id is ignored
	submitted_utc TEXT NOT NULL,                  -- when the worker received it (ISO 8601, UTC)
	local_time TEXT NOT NULL,                     -- the phone's clock time with its UTC offset
	building_id TEXT NOT NULL,                    -- 32 hexadecimal digits
	floor_id TEXT NOT NULL DEFAULT '',
	floor_name TEXT NOT NULL DEFAULT '',
	point_id TEXT NOT NULL,
	point_name TEXT NOT NULL DEFAULT '',
	x_cm INTEGER,                                 -- where the point was when its code was made (centimetres on its floor)
	y_cm INTEGER,
	noise INTEGER NOT NULL CHECK (noise BETWEEN 0 AND 100),
	busy INTEGER NOT NULL CHECK (busy BETWEEN 0 AND 100),
	comfort INTEGER NOT NULL CHECK (comfort BETWEEN 0 AND 100)
);

CREATE INDEX IF NOT EXISTS responses_by_building ON responses (building_id, submitted_utc);
