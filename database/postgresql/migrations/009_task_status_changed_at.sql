-- @applied-if: SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tasks' AND column_name = 'status_changed_at'
-- @init-check: SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tasks' AND column_name = 'status_changed_at'
-- Não inferir a data de conclusão/cancelamento de updated_at para registros legados.
ALTER TABLE tasks ADD COLUMN status_changed_at TEXT;
