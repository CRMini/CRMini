CREATE TABLE IF NOT EXISTS opportunity_options (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('technology', 'service_type')),
  name TEXT NOT NULL,
  UNIQUE (type, name)
);
