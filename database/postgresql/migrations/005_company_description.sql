-- @init-check: SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'companies' AND column_name = 'description'
-- Descrição é separada das observações legadas; nenhuma nota existente é apagada.
ALTER TABLE companies ADD COLUMN IF NOT EXISTS description TEXT;
