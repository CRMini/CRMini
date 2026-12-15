-- @applied-if: SELECT 1 FROM pragma_table_info('opportunities') WHERE name = 'recurring_revenue'
ALTER TABLE opportunities ADD COLUMN recurring_revenue INTEGER NOT NULL DEFAULT 0 CHECK (recurring_revenue IN (0, 1));
