-- @applied-if: SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tasks' AND column_name = 'responsible'
-- @init-check: SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tasks' AND column_name = 'responsible'
ALTER TABLE tasks ADD COLUMN responsible TEXT CHECK (responsible IS NULL OR length(responsible) <= 200);
UPDATE tasks SET contact_type = 'Tarefa' WHERE contact_type IN ('email', 'telefone', 'compromisso');
