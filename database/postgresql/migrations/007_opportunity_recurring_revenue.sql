-- @applied-if: SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'opportunities' AND column_name = 'recurring_revenue'
-- @init-check: SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'opportunities' AND column_name = 'recurring_revenue'
ALTER TABLE opportunities ADD COLUMN recurring_revenue INTEGER NOT NULL DEFAULT 0 CHECK (recurring_revenue IN (0, 1));
