-- @applied-if: SELECT 1 FROM pragma_table_info('tasks') WHERE name = 'status_changed_at'
-- @init-check: SELECT 1 FROM pragma_table_info('tasks') WHERE name = 'status_changed_at'
-- Não inferir a data de conclusão/cancelamento de updated_at para registros legados.
ALTER TABLE tasks ADD COLUMN status_changed_at TEXT;
