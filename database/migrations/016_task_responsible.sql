-- @applied-if: SELECT 1 FROM pragma_table_info('tasks') WHERE name = 'responsible'
-- @init-check: SELECT 1 FROM pragma_table_info('tasks') WHERE name = 'responsible'
ALTER TABLE tasks ADD COLUMN responsible TEXT CHECK (responsible IS NULL OR length(responsible) <= 200);
UPDATE tasks SET contact_type = 'Tarefa' WHERE contact_type IN ('email', 'telefone', 'compromisso');
