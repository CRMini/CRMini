# Baseline de consultas (SQLite isolado)

Execute `node scripts/benchmark-sqlite.cjs 1000` a partir da raiz do projeto.
O argumento opcional é a quantidade de tarefas e eventos sintéticos (`1..20000`,
padrão `1000`); o script gera aproximadamente uma empresa, um contato e uma
oportunidade por dez tarefas. **Abre exclusivamente SQLite `:memory:`**,
carrega `database/init.sql`, preenche registros artificiais com IDs previsíveis,
executa `ANALYZE` e fecha a conexão. Não usa `SQLITE_PATH`, arquivo local,
serviço PostgreSQL ou dados pessoais. Não instale dependências nem execute
migrations para obter esta medição.

As três consultas *representativas* exercitam página de tarefas por vínculo
direto e dia, timeline de eventos por empresa e contagens do painel. Não medem
os joins/projeções completos dos endpoints, a pesquisa textual, nem a soma
monetária decimal; **não são benchmark end-to-end**. Cada consulta tem uma
execução de aquecimento e 20 execuções cronometradas; o relatório JSON inclui
milissegundos por execução e `EXPLAIN QUERY PLAN`. Repita em máquina e volume
comparáveis para testar hipóteses; variações de CPU, cache e distribuição de
dados impedem usar uma execução como meta ou prova de ganho.

Exemplo de baseline nesta máquina com 1000 tarefas (21/12/2026):

| Consulta | ms/execução | Observação do plano |
| --- | ---: | --- |
| Página de tarefas | 0,049 | `task_entity_links_entity_idx` e PK de tarefas; B-tree temporária para ordem |
| Timeline de eventos | 0,035 | `events_company_id_idx`; B-tree para termos finais de desempate |
| Contagens do painel | 0,020 | varredura de contatos; índice de status de oportunidades |

Esses resultados **não justificam índice novo** sem medir consulta real com
distribuição e volumes relevantes, em banco descartável. Não aplicar índices
ou migrations em bancos existentes/produção por causa deste relatório.
PostgreSQL real não foi medido (`CRM_TEST_POSTGRES_URL` não configurado nesta
etapa); para compará-lo, será preciso um ambiente descartável autorizado,
população sintética e `EXPLAIN (ANALYZE, BUFFERS)` após conferir as queries reais.
Não há k6 instalado nesta etapa: latência HTTP, throughput e concorrência não
foram medidos. Os tempos acima são apenas do driver SQLite em memória, não do
React nem das rotas Next.js.

## Auditoria do painel e dos históricos (sem alteração de contrato)

- O painel consulta contagens no SQL e agrega `value` textual das oportunidades
  abertas em centavos por **registro** e por moeda no JavaScript. `0.005` duas
  vezes em BRL produz `0.02`; somar antes de arredondar produziria `0.01`.
  `value` é `TEXT` nos dois schemas. SQLite `SUM(CAST(value AS REAL))` introduz
  ponto flutuante; PostgreSQL precisaria validar o texto antes de converter
  para `NUMERIC` e replicar arredondamento por registro, inclusive formatos
  históricos inválidos que o consumidor atual ignora. Testes de moedas e
  centavos cobrem SQLite em memória e o caminho PostgreSQL mockado; há teste
  de integração PostgreSQL **condicional, não executado** sem banco descartável.
  Não se comprovou economia de transferência/CPU suficiente para trocar a
  agregação nem equivalência de `SUM`; manter a implementação atual. A soma em
  `number` também tem limite de inteiros seguros para volumes monetários
  extremos, que requer decisão de produto/teste de escala antes de mudar.
- `GET /api/events` exige empresa ou oportunidade, aceita `limit` até 100 e
  retorna 50 por padrão. Os dois drivers aplicam `LIMIT` no SQL e ordenam por
  data civil, criação e ID; existem índices por `(company_id, occurred_at DESC)`
  e `(opportunity_id, occurred_at DESC)` nos schemas. A tela `EventTimeline`
  mistura eventos com tarefas concluídas e permite editar/filtrar eventos, mas
  **não oferece navegação** para eventos além dos 50 primeiros; a mesma tela
  carrega todas as tarefas da empresa via contrato legado. Paginar apenas
  eventos sem UX e sem tratar a fusão com tarefas alteraria o histórico visto.
- `GET /api/leads/{id}/history` devolve toda a sequência ordenada por
  `event_order`. `leadDuration` usa eventos consecutivos para duração por fase,
  incluindo sinalização de histórico parcial: cortar a sequência muda os
  resultados. Ambos os schemas têm `UNIQUE(lead_id, event_order)` e índice de
  timeline `(lead_id, changed_at, event_order)`. Não houve medição real que
  justifique novo índice ou paginação desse contrato.

## Próximas decisões

- Eventos já usam `LIMIT` parametrizado (50 padrão, máximo 100) e ordem com
  desempate nos dois drivers. Não ampliar retorno só por este benchmark.
- Histórico de status de um Lead carrega a sequência completa para a régua e
  duração por fase; paginação exigiria decisão de UX/semântica antes de alterar
  contrato. A timeline de eventos precisaria navegação e critério para fundir
  tarefas ao histórico antes de tornar os 50+ eventos acessíveis.
- Painel conta no SQL, mas materializa valores monetários abertos em texto para
  somar centavos por moeda em JavaScript. Não substituir por `SUM` em `REAL` ou
  por `NUMERIC` sem testar precisão, escalas e moedas com dados sintéticos.
