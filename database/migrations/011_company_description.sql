-- @applied-if: SELECT 1 FROM pragma_table_info('companies') WHERE name = 'description'
-- Descrição é separada das observações legadas; nenhuma nota existente é apagada.
ALTER TABLE companies ADD COLUMN description TEXT;
