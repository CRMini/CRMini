-- @init-check: SELECT 1 WHERE EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tasks' AND column_name = 'duration_minutes') AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tasks' AND column_name = 'status' AND column_default LIKE '%Agendada%')
-- Ciclo de vida das tarefas: novos tipos de atividade, status
-- Agendada/Concluída/Cancelada e duração opcional em minutos.
-- O runner executa esta migration dentro de BEGIN/COMMIT; o init.sql é aplicado
-- depois, de forma idempotente.

-- A coluna `status` é criada se faltar, porque bancos antigos podem não tê-la;
-- nesse caso não há valor legado para converter.
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS duration_minutes INTEGER;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'Agendada';

ALTER TABLE tasks DROP CONSTRAINT IF EXISTS tasks_status_check;
ALTER TABLE tasks DROP CONSTRAINT IF EXISTS tasks_contact_type_check;

-- `Aberto` vira `Agendada` e `Concluído` vira `Concluída`. Valores fora dos dois
-- legados não existem (o CHECK antigo) e são mantidos como estão para falhar
-- de forma visível em vez de inventar um estado.
UPDATE tasks
SET status = CASE
  WHEN status = 'Aberto' THEN 'Agendada'
  WHEN status = 'Concluído' THEN 'Concluída'
  ELSE status
END
WHERE status IN ('Aberto', 'Concluído');

ALTER TABLE tasks ALTER COLUMN status SET DEFAULT 'Agendada';

-- Os tipos legados (email/telefone/compromisso) continuam aceitos para que
-- linhas históricas permaneçam válidas; novas tarefas usam os tipos novos.
ALTER TABLE tasks
  ADD CONSTRAINT tasks_status_check
  CHECK (status IN ('Agendada', 'Concluída', 'Cancelada')),
  ADD CONSTRAINT tasks_contact_type_check
  CHECK (contact_type IN ('Tarefa', 'Ligar', 'Reunião', 'Almoço', 'Visita', 'WhatsApp', 'email', 'telefone', 'compromisso')),
  ADD CONSTRAINT tasks_duration_minutes_check
  CHECK (duration_minutes IS NULL OR duration_minutes > 0);
