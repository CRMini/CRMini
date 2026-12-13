# Especificação de domínio — Lead e agregados

> Revisão de 13/12/2026. Este documento descreve o domínio e a experiência desejada.
> Para retomar a implementação, consulte o [plano de Leads, §5](./plano-funcionalidades-leads.md#5-acompanhamento-da-implementação):
> histórico/API e tarefas gerais estão entregues; Grid/Kanban, ficha e fluxos
> abrangidos receberam aceite manual da usuária em 13/12/2026: status somente
> leitura e abertura da ficha, régua/alteração de status, modal de qualificação,
> criação/listagem de tarefa e comportamento visual dos modais. Em confirmação
> posterior, a usuária informou que uma conversão bem-sucedida ocorreu e tudo
> funcionou como esperado: nome obrigatório, valor/horas opcionais, campos
> restantes vazios/padrão e navegação para `/oportunidades` (D9/D11, aprovadas
> em 13/12/2026). Também foram confirmadas as regras de cancelamento, validação
> e prevenção de duplicidade (§5–7); isso não afirma aceite manual desses cenários.
> Proprietário/Responsável estão adiados até haver usuários.
> Validação local PostgreSQL real concluída em 13/12/2026: `npm run test:postgres`
> passou com 117 testes em container isolado PostgreSQL 17; após D10, nova
> execução passou com 120 testes. O runner cria seu próprio serviço Docker.
> A usuária confirmou que o job remoto do GitHub Actions passou; sem run ID nem
> data exata registrados. Consulte o plano
> para entregas, limites de validação e próximos passos.
> Fonte principal: instruções do usuário de 09/12/2026; conteúdo não conflitante da
> especificação anterior de 23/11/2026 foi preservado.
> Escopo: modelo de domínio do Lead (entidades, value objects, campos, enumerações,
> estados, invariantes, conversão e fronteiras de agregado), mais o contrato funcional
> de mudança para `Qualificado` e conversão. Apresentação detalhada, CSS, plano por
> arquivo, SQL executável, migrations, testes e cronograma ficam fora deste documento;
> ver `docs/plano-funcionalidades-leads.md`.

---

## 1. Objetivo e escopo

O **Lead** é uma oportunidade de negócio **ainda não qualificada como conta** no CRM. Ele
captura uma empresa prospectada, o contato que a representa e as respostas de qualificação
comercial (BANT, prioridade, prazo, budget) e a comunicação iniciada, **antes** de existir
cliente, contato ou oportunidade.

O Lead é a **raiz** de um agregado próprio. Fica **de fora** deste agregado (são agregados
independentes que já existem ou que serão expandidos):

| Conceito | Agregado | Relação com o Lead |
|---|---|---|
| Empresa (conta) | `clients` | criada **na conversão** a partir do snapshot do Lead |
| Contato | `contacts` | criado **na conversão** a partir do contato do Lead |
| Oportunidade | `opportunities` | criada **na conversão**, vinculada ao Lead |
| Tarefa/evento de relacionamento | `tasks` / `events` | podem ser derivados da Comunicação do Lead |
| Ambiente Tecnológico, Contrato, Faturamento, Principais Concorrentes, Áreas de Oportunidade | `clients` (expansão futura) | preenchidos **depois** da conversão, não fazem parte do Lead |

As seções CONTATOS e EMPRESA da fonte existem apenas porque a conversão precisa preenchê-las;
não são entidades do agregado Lead.

**Por que o Lead não é um cliente inativo.** Um cliente (`clients.is_active = 0`) é uma conta
que já existiu, com relacionamento estabelecido; o Lead ainda não virou conta e pode terminar
em `Desqualificado` — um estado que não tem correspondente em `clients`. Reusar `clients`
exigiria inventar um estado "lead" sobre a mesma tabela e misturar dois ciclos de vida.

**Por que o Lead não é uma oportunidade em estado inicial.** `opportunities` exige
`client_id` e `contact_id` (um contato de um cliente) e tem o próprio ciclo
(`Em andamento` … `Ganha`/`Perdida`) com valores/horas de projeto. O Lead precede a conta e a
oportunidade; a oportunidade nasce **a partir** do Lead, na conversão, e não o substitui.

---

## 2. Mapa de agregados e fronteiras

```
Lead (raiz)
├── Empresa do lead            (value object snapshot — materializado em clients na conversão)
├── Contato do lead            (value object snapshot, 1:1 — materializado em contacts na conversão)
├── Qualificação comercial     (value object — BANT, prioridade, prazo, budget; exclusivo do Lead)
├── Comunicação                (value object — histórico, tipo, próxima interação; permanece no Lead nesta conversão)
├── Estado do lead             (enum de status + motivo de desqualificação + vínculo de conversão)
└── Histórico de status        (registros ordenados em lead_status_history, associados por lead_id)
```

- **Entidades internas do Lead:** Empresa, contato, qualificação e comunicação são
  **value objects** que só ganham identidade (tornam-se linhas em `clients`, `contacts`,
  `opportunities`) **no momento da conversão**. O histórico registra as transições
  do Lead; não se reconstroem fases anteriores sem eventos registrados.
- **Cópia materializada na conversão:** Empresa → `clients`; Contato → `contacts`;
  parte da Comunicação → `opportunities` (e/ou `tasks`). Os value objects **não são**
  linhas pré-existentes em `clients`/`contacts`; são cópias feitas na transação de conversão.
- **Agregados independentes:** `clients`, `contacts`, `opportunities`, `tasks`, `events`
  continuam sendo seus próprios agregados. O Lead **referencia** a oportunidade criada
  (`opportunity_id`) depois da conversão, mas não é dono dela.

Fronteira de consistência: dentro do agregado Lead, a invariante "Desqualificado exige motivo"
e "conversão é idempotente" são garantidas pelo Lead. A consistência entre cliente/contato e
oportunidade (mesmo `client_id`) continua garantida pelas FKs compostas já existentes.

---

## 3. Entidades, value objects e campos

Convenções de tipo físico aplicadas (AGENTS.md e `database/init.sql`): IDs `TEXT` (UUID gerado
pela aplicação); booleanos `INTEGER` 0/1; dinheiro e horas `TEXT` decimal canônico; datas
civis `TEXT YYYY-MM-DD`; instantes `TEXT ISO-8601 UTC`; enumerações fechadas `TEXT` + CHECK;
listas extensíveis como FK para tabela de referência.

Nomes técnicos em snake_case, coerentes com as colunas existentes (`company_name`, `trade_name`,
`tax_id`, `industry`, `website`, `phone`, `email`, `postal_code`, `street`, `street_number`,
`complement`, `city`, `state`, `country`, `notes` em `clients`; `full_name`, `job_title`,
`email`, `phone`, `mobile` em `contacts`).

> Nota de modelagem: o contato do Lead é 1:1 e sem identidade própria, então foi modelado como
> colunas inline da raiz `leads` (prefixo `contact_`), e não como tabela filha. A alternativa
> (tabela filha) só se justifica se QA-11 concluir que o Lead pode ter mais de um contato.

### 3.1 Raiz — identidade, empresa e estado (tabela `leads`)

| Campo de negócio | Nome técnico | Tipo físico | Obrig. | Domínio/enumeração | Card. | Observação |
|---|---|---|---|---|---|---|
| ID | `id` | TEXT UUID | sim | — | 1 | PK |
| Razão Social | `company_name` | TEXT | sim | texto | 1 | obrigatória (como `clients.company_name`) |
| Nome Fantasia | `trade_name` | TEXT | sim | texto | 1 | |
| CNPJ | `tax_id` | TEXT | sim | CNPJ 14 pos. (máscara) | 1 | validação de formato; **sem unicidade** (QA-07) |
| Setor de Atuação | `industry_id` | TEXT → ref | sim | lista extensível | 1 | "adicionar opção" no combobox |
| Segmento | `segment_id` | TEXT → ref | sim | lista extensível | 1 | "adicionar opção" |
| Faturamento | `revenue_band` | TEXT | sim | enum fechado (6 faixas) | 1 | §4.1 |
| Nº de Funcionários | `employee_band` | TEXT | sim | enum fechado (5 faixas) | 1 | §4.1 |
| Endereço | `street` | TEXT | sim | texto | 1 | |
| Número | `street_number` | TEXT | sim | texto | 1 | |
| Complemento | `complement` | TEXT | não | texto | 0..1 | opcional (D-01) |
| Bairro | `neighborhood` | TEXT | sim | texto | 1 | obrigatório (D-01); não existe em `clients` hoje |
| Cidade | `city_id` | TEXT → ref | sim | lista extensível (seed 11) | 1 | "adicionar opção" |
| Estado | `state` | TEXT | sim | enum fechado 27 UFs | 1 | fonte omite SP/SE/TO (QA-13) |
| CEP | `postal_code` | TEXT | sim | CEP (máscara) | 1 | |
| País | `country_id` | TEXT → ref | sim | lista extensível (Brasil, México) | 1 | "adicionar opção" |
| Site da Empresa | `website` | TEXT | não | URL | 0..1 | opcional (D-01) |
| Descrição da Empresa | `description` | TEXT | não | texto livre | 0..1 | opcional (D-01) |
| Origem do Lead | `lead_source_id` | TEXT → ref | sim | lista extensível + "Outro" | 1 | |
| Origem do Lead (outro) | `lead_source_other` | TEXT | cond. | texto livre | 0..1 | exigido iff Origem = Outro |

> Escopo de D-01 (confirmado): **Complemento, Site da Empresa e Descrição da Empresa** são
> opcionais. **Bairro permanece obrigatório**, assim como Endereço, Número, Cidade, Estado,
> CEP e País.

### 3.2 Contato do lead (value object inline)

Todo o bloco `contact_*` é **opcional** (D-05). A exigência dos campos de endereço do contato
passa a ser regra de domínio condicional (§6.9), não obrigatoriedade de coluna.

| Campo de negócio | Nome técnico | Tipo físico | Obrig. | Domínio/enumeração | Card. | Observação |
|---|---|---|---|---|---|---|
| Nome do Contato | `contact_first_name` | TEXT | não | texto | 0..1 | |
| Sobrenome | `contact_last_name` | TEXT | não | texto | 0..1 | |
| Endereço = empresa? | `contact_same_address` | INTEGER 0/1 | não | booleano | 0..1 | default sugerido `1`; default não decidido (D-05) |
| Endereço (contato) | `contact_street` | TEXT | não | texto | 0..1 | exigido iff `same_address = 0` e contato capturado (§6.9) |
| Número | `contact_street_number` | TEXT | não | texto | 0..1 | idem |
| Complemento | `contact_complement` | TEXT | não | texto | 0..1 | idem |
| Bairro | `contact_neighborhood` | TEXT | não | texto | 0..1 | idem |
| Cidade | `contact_city_id` | TEXT → ref | não | mesma lista extensível da raiz | 0..1 | idem |
| Estado | `contact_state` | TEXT | não | enum 27 UFs | 0..1 | idem |
| CEP | `contact_postal_code` | TEXT | não | CEP | 0..1 | idem |
| País | `contact_country_id` | TEXT → ref | não | mesma lista extensível da raiz | 0..1 | idem |
| E-mail | `contact_email` | TEXT | não | e-mail (formato) | 0..1 | validação de formato; **sem unicidade** (D-08) |
| Telefone / WhatsApp | `contact_phone` | TEXT | não | telefone (máscara) | 0..1 | 1 campo para telefone/WhatsApp no Lead |
| Cargo | `contact_job_title_id` | TEXT → ref | não | lista extensível (seed 30) | 0..1 | "adicionar opção" |

O contato do Lead **não** mapeia 1:1 para `contacts`: embora `contacts` armazene
endereço desde a migration D-07, não separa nome/sobrenome (usa `full_name`).
Na conversão, os campos de endereço do contato são copiados para `contacts`; ver §7.

### 3.3 Qualificação comercial (value object inline)

| Campo de negócio | Nome técnico | Tipo físico | Obrig. | Domínio/enumeração | Card. | Observação |
|---|---|---|---|---|---|---|
| Solução desejada | `desired_solution` | TEXT | não | texto livre | 0..1 | opcional (D-06) |
| Dor Identificada | `identified_pain` | TEXT | não | texto livre | 0..1 | opcional (D-06) |
| Prioridade | `priority` | TEXT | não | enum fechado (4) | 0..1 | §4.1 |
| Previsão de Prazo | `expected_timeframe` | TEXT | não | enum fechado (5) | 0..1 | §4.1 |
| Budget | `budget` | TEXT decimal | não | moeda BRL, ≥ 0 | 0..1 | convenção de dinheiro; QA-14 (moeda) |
| BANT — Orçamento | `bant_budget` | TEXT | não | enum fechado (3) | 0..1 | Sim/Não/Em Definição |
| BANT — Decisor | `bant_authority` | TEXT | não | enum fechado (5) | 0..1 | Sim/Influenciador/Usuário/Compras/Outro |
| BANT — Decisor (outro) | `bant_authority_other` | TEXT | cond. | texto livre | 0..1 | exigido iff Decisor = Outro |
| BANT — Necessidade | `bant_need` | TEXT | não | enum fechado (3) | 0..1 | Sim/Parcial/Não |
| BANT — Prazo | `bant_timing` | TEXT | não | enum fechado (3) | 0..1 | Curto/Médio/Longo |

### 3.4 Comunicação (value object inline)

| Campo de negócio | Nome técnico | Tipo físico | Obrig. | Domínio/enumeração | Card. | Observação |
|---|---|---|---|---|---|---|
| Histórico do Contato | `contact_history` | TEXT (longo) | não | texto livre | 0..1 | campo largo com rolagem |
| Tipo de Integração | `communication_type` | TEXT | não | enum fechado (5) | 0..1 | §4.1 |
| Data Próxima Interação | `next_interaction_date` | TEXT YYYY-MM-DD | não | data civil | 0..1 | |
| Hora Próxima Interação | `next_interaction_time` | TEXT HH:MM | não | hora civil | 0..1 | QA-17 |

**Tarefa vinculada ao Lead (tela geral e ficha).** A tarefa tem contexto
`lead` e pode ser criada antes de existir empresa ou contato. A API grava tarefa e
vínculo na mesma transação. Preencher a próxima interação não cria uma tarefa.
Novas atividades aceitam `Tarefa`, `Ligar`, `Reunião`, `Almoço`, `Visita` e `WhatsApp`;
os tipos legados continuam legíveis. `duration_minutes` é uma estimativa opcional
em minutos inteiros positivos. Os estados persistidos são `Agendada`, `Concluída`
e `Cancelada`; uma `Agendada` com instante de agendamento já passado aparece como
`Atrasada`, independentemente da duração. Proprietário do Lead e Responsável da
tarefa foram adiados até haver identidade confiável.

Na Comunicação, **Criar Tarefa** usa a empresa salva do Lead, sem edição.
As tarefas aparecem abaixo do Histórico de Contato por `created_at` decrescente
(desempate por ID decrescente). Após converter, permanecem vinculadas ao Lead
e visíveis na ficha e na lista geral, sem transferência ou cópia (D6/D13).

**Agenda da listagem (D12 do plano, aprovada).** A agenda usa somente tarefas
`Agendada` vinculadas explicitamente ao contexto `lead`, incluindo atrasadas.
A próxima atividade é a de menor instante `scheduled_at`; a reunião é a de menor
instante entre os tipos `Reunião` e legado `compromisso`. Tarefas concluídas e
canceladas não compõem a agenda. Os campos civis da Comunicação não são fallback
e não criam tarefas implicitamente.

Dentro de cada status, o Kanban ordena pelo menor instante entre reunião e
atividade, crescente, com Leads sem data ao final. Empates usam nome fantasia
(razão social quando ausente), ordem alfabética em português, e ID. Instantes são
exibidos em São Paulo; datas civis continuam sem conversão de fuso.

**Último contato.** Não há instante estruturado de contato realizado no modelo
atual. A listagem mostra **Não registrado**; não infere a data de auditoria,
texto livre nem do agendamento de uma tarefa concluída. Registrar esse fato exige
uma evolução própria, fora desta entrega.

### 3.5 Estado, conversão e auditoria (colunas transversais da raiz)

| Campo de negócio | Nome técnico | Tipo físico | Obrig. | Domínio/enumeração | Card. | Observação |
|---|---|---|---|---|---|---|
| Status do Lead | `status` | TEXT | sim | enum fechado (6) | 1 | default `Novo`; pedido de mudança para `Qualificado` abre conversão (§5) |
| Motivo de desqualificação | `disqualification_reason` | TEXT | cond. | enum fechado (7) | 0..1 | exigido no status `Desqualificado`; em conversão a partir dele, preservar o motivo no histórico do Lead (§5–7) |
| Oportunidade vinculada | `opportunity_id` | TEXT → `opportunities(id)` | cond. | única | 0..1 | bicondicional com `status = Qualificado` (§6) |
| Convertido em | `converted_at` | TEXT ISO-8601 UTC | cond. | instante | 0..1 | bicondicional com `status = Qualificado` (§6) |
| Ativo | `is_active` | INTEGER 0/1 | sim | booleano, default 1 | 1 | soft delete, convenção do repositório — a fonte não trata desativação de Lead (QA-20) |
| Criado em / Atualizado em | `created_at` / `updated_at` | TEXT ISO-8601 UTC | sim | instante | 1 | auditoria padrão |

---

## 4. Enumerações e listas de referência

Três naturezas distintas, com implicações de modelagem diferentes:

| Natureza | Onde o valor vive | Consequência no modelo |
|---|---|---|
| Enumeração **fechada** | código do domínio (CHECK no banco; constante no código) | só muda com release/migration |
| Lista **extensível** pelo usuário ("adicionar opção") | **tabela de referência** com seed + inserção pelo usuário; campo aponta por FK | usuário pode incluir sem tocar em schema |
| Campo **"Outro"** + texto livre | enum fechada `Outro` **+** coluna texto companheira (`*_other`) | captura o valor digitado quando a opção não cobre |

### 4.1 Enumerações fechadas (valores exatos)

| Enumeração | Valores |
|---|---|
| Faturamento | `Até R$ 10 milhões`, `R$ 10 milhões a R$ 50 milhões`, `R$ 50 milhões a R$ 100 milhões`, `R$ 100 milhões a R$ 500 milhões`, `R$ 500 milhões a R$ 1 bilhão`, `Acima de R$ 1 bilhão` |
| Nº de Funcionários | `1-50`, `51-200`, `201-500`, `501-1.000`, `+1.001` |
| Estado (UF) | `AC, AL, AP, AM, BA, CE, DF, ES, GO, MA, MT, MS, MG, PA, PB, PR, PE, PI, RJ, RN, RS, RO, RR, SC, SE, SP, TO` (27; ver QA-13) |
| Prioridade | `Baixa`, `Média`, `Alta`, `Urgente` |
| Previsão de Prazo | `Imediato`, `3 meses`, `6 meses`, `12 meses`, `Sem Previsão` |
| BANT — Orçamento | `Sim`, `Não`, `Em Definição` |
| BANT — Decisor | `Sim`, `Influenciador`, `Usuário`, `Compras`, `Outro` |
| BANT — Necessidade | `Sim`, `Parcial`, `Não` |
| BANT — Prazo | `Curto`, `Médio`, `Longo` |
| Status do Lead | `Novo`, `Em contato`, `Qualificando`, `Qualificado`, `Reunião agendada`, `Desqualificado` |
| Motivo de desqualificação | `Orçamento`, `Prazo`, `Sem Resposta`, `Fechado com o Concorrente`, `Optou por Solução Interna`, `Sem Capacidade de Entrega`, `Dados Inválidos` |
| Tipo de Integração | `Ligação`, `E-mail`, `WhatsApp`, `Reunião`, `Demonstração` |

> Nota: a fonte chama o campo de "Tipo de Integração", mas os valores descrevem o **canal da
> próxima interação**, não uma integração de sistema. O nome técnico adotado é
> `communication_type`; se o negócio confirmar que o rótulo é "Tipo de Interação", só o rótulo
> muda (QA-19).

### 4.2 Listas extensíveis pelo usuário (tabela de referência + seed)

| Lista | Seed (valores iniciais) |
|---|---|
| Setor de Atuação | (fonte não fornece seed; tabela começa vazia ou com valores atuais de `clients.industry`) |
| Segmento | (idem) |
| Cidade | `São Paulo, Santo André, São Bernardo do Campo, São Caetano do Sul, Diadema, Belo Horizonte, Canoas, Porto Alegre, Farroupilha, Bento Gonçalves, Itu` |
| País | `Brasil`, `México` |
| Cargo | `CEO (Diretor Presidente), COO (Diretor de Operações), CFO (Diretor Financeiro), CIO (Diretor de TI), CTO (Diretor de Tecnologia), CISO (Diretor de Segurança da Informação), Gerente Geral, Gerente de TI, Gerente de Infraestrutura, Gerente de Sistemas, Gerente de Segurança da Informação, Gerente de Projetos, Gerente Financeiro, Gerente de Compras, Gerente de RH, Gerente Comercial, Gerente de Marketing, Gerente de Operações, Coordenador de TI, Coordenador de Projetos, Coordenador Financeiro, Coordenador de Compras, Coordenador de RH, Arquiteto de Soluções, Analista de Infraestrutura, Analista de Segurança da Informação, Analista Financeiro, Analista de Compras, Analista de RH, Analista de Dados` |
| Origem do Lead | `Site, LinkedIn, Indicação de Funcionário, Indicação de Clientes, Indicação de Fornecedor, Indicação Microsoft, Evento, Webinar, Google Ads, Parceiro, Outbound, E-mail Marketing, Outro` |

### 4.3 Campos "Outro" com texto livre

| Campo | Coluna da opção | Coluna de texto companheira | Regra |
|---|---|---|---|
| Origem do Lead | `lead_source_id = Outro` | `lead_source_other` | exigida iff Origem = Outro |
| BANT — Decisor | `bant_authority = Outro` | `bant_authority_other` | exigida iff Decisor = Outro |

**Campos que podem ser vários (coleções).** A fonte pede multivalor em `Principais
Concorrentes`, `Áreas de Interesse` (contato) e `Áreas de Oportunidade` (empresa). Nenhum deles
pertence ao formulário de Lead: são da ficha de Contato/Empresa preenchida **depois** da
conversão. Por isso entram como coleção (tabela de ligação N:N para listas de referência, ou
linhas-filhas para concorrentes livres) **nos agregados `contacts`/`clients`**, não no `leads`.
Modelar como coleção — e não como string separada por vírgula — porque preserva integridade por
item, permite filtro/contagem e evita ambiguidade de parsing. Ver §11 (deltas).

---

## 5. Máquina de estados do Lead

Estados: `Novo`, `Em contato`, `Qualificando`, `Qualificado`, `Reunião agendada`,
`Desqualificado`.

- **Estado inicial:** `Novo` (quando o Lead é criado).
- `Qualificado` é uma mudança de status **solicitada pelo usuário**. Selecioná-lo
  inicia a conversão da Lead em empresa, contato e oportunidade; o status só é
  persistido como `Qualificado` quando a conversão é concluída com sucesso.
- A solicitação para `Qualificado` é permitida a partir de qualquer status
  anterior diferente de `Qualificado`, incluindo `Desqualificado`. Essa regra
  substitui a limitação histórica a `Em contato` e `Qualificando`.
- `Qualificado` é terminal após a conversão bem-sucedida e a conversão é
  idempotente. `Desqualificado` permanece um status de origem elegível para
  solicitar `Qualificado`; isso não autoriza por si só outras transições de
  saída de `Desqualificado`.
- Por ajuste posterior de UX solicitado pelo usuário, Grid e Kanban são somente
  consulta de status: para alterá-lo, é necessário abrir o registro. A mudança
  para `Qualificado` pode ser solicitada na régua horizontal segmentada no topo
  do formulário do Lead. A escolha abre um
  modal com o formulário de criação da oportunidade; não há ação de conversão
  no rodapé da ficha.
- Cancelar o modal fecha-o e restaura o status anterior sem persistir
  `Qualificado` nem criar empresa, contato ou oportunidade. Erro de validação
  mantém o modal e os dados informados para correção.
- As transições entre os demais status seguem as regras abaixo. A persistência do
  histórico alimenta a régua e o detalhe de cada passagem.

**Régua e duração (D2/D3 do plano).** A ordem visual é a dos seis estados
listados acima, como no Kanban. Não representa transições obrigatórias. As
alterações de status são salvas separadamente dos campos da ficha.
Por `event_order`, cada passagem conta as viradas de data em `America/Sao_Paulo`
desde a entrada até a saída, sem incluir o dia da saída (mesmo dia = zero).
A fase atual conta até hoje; `Qualificado` encerra a contagem na conversão.
Somam-se as reentradas por status. Sem registro, exibir “—”. Histórico parcial
começa na primeira observação disponível, sem reconstruir períodos anteriores
à migração ou preencher lacunas.

Tabela das transições manuais conhecidas:

| De → Para | Permitida | Gatilho | Guarda/efeito |
|---|---|---|---|
| Novo → Em contato | sim | manual | — |
| Novo → Qualificando | sim | manual | — |
| Novo → Reunião agendada | sim | manual | — |
| Novo → Desqualificado | sim | manual | exige motivo |
| Em contato → Qualificando | sim | manual | — |
| Em contato → Reunião agendada | sim | manual | — |
| Em contato → Novo | sim | manual | (voltar) |
| Em contato → Desqualificado | sim | manual | exige motivo |
| Qualificando → Em contato | sim | manual | — |
| Qualificando → Reunião agendada | sim | manual | — |
| Qualificando → Desqualificado | sim | manual | exige motivo |
| Reunião agendada → Em contato | sim | manual | — |
| Reunião agendada → Qualificando | sim | manual | — |
| Reunião agendada → Desqualificado | sim | manual | exige motivo |
| Novo / Em contato / Qualificando / Reunião agendada / Desqualificado → Qualificado | sim | usuário solicita no dropdown ou régua; modal de conversão | origem permitida; status só muda no sucesso |
| Qualificado → * | **não** | — | terminal após conversão |

**Motivo de desqualificação na conversão.** Cancelar a conversão originada em
`Desqualificado` restaura o status e o motivo anteriores. Após sucesso, o motivo
deve continuar disponível como histórico do Lead; não deve ser descartado.
Como o contrato legado do campo corrente exige motivo somente enquanto o status
é `Desqualificado`, a conversão grava `disqualification_reason_snapshot` no
histórico da transição para `Qualificado`, na mesma transação.

---

## 6. Invariantes e regras de validação de domínio

Regras no nível do domínio (não de UI), expressas de forma testável:

1. `status` é sempre um dos 6 valores; `Novo` é o estado inicial.
2. `Desqualificado` **exige** `disqualification_reason`. Em conversão iniciada nesse status,
   preservar o motivo como dado histórico associado ao Lead; o campo corrente pode ser limpo
   para satisfazer a constraint legada, desde que o snapshot histórico seja persistido na mesma
   transação.
3. **Bicondicional de conversão:** `status = Qualificado` **se e somente se**
   `opportunity_id IS NOT NULL` e `converted_at IS NOT NULL`.
4. `Qualificado` é terminal e imutável: uma vez alcançado, `status`, `opportunity_id` e
   `converted_at` não podem mais ser alterados (conversão idempotente).
5. **Atomicidade:** a conversão cria empresa + contato + oportunidade e grava `Qualificado`,
    `converted_at` e `opportunity_id` na mesma transação. Falha ou cancelamento ⇒ zero linhas
    criadas e nenhum status/vínculo de conversão alterado. Em cancelamento, restaura-se o status
    anterior no formulário; se a origem era `Desqualificado`, também se preserva seu motivo.
    No sucesso originado de `Desqualificado`, copiar o motivo para o histórico do Lead antes de
    limpar o campo corrente exigido pela constraint antiga.
6. `budget` ≥ 0 quando presente (espelha `opportunity_nonnegative_values`).
7. `tax_id` deve ter CNPJ válido no formato (14 posições, dígitos verificadores) quando
   presente — **sem** unicidade (QA-07).
8. `contact_email`, quando presente, deve ter formato de e-mail válido — **sem** unicidade
   (D-08).
9. Se `contact_same_address = 0` e o contato estiver sendo capturado, os campos de endereço do
   contato são exigidos; se `= 1` ou sem contato, ficam vazios. Default de `contact_same_address`
   sugerido `1`, ainda não decidido (D-05).
10. `lead_source_other` é exigido **se e somente se** `lead_source_id = Outro`; vazio caso
    contrário. Idem para `bant_authority_other` com `bant_authority = Outro`.
11. `next_interaction_time` (HH:MM) é válido quando presente; `next_interaction_date` é data
    civil válida (`YYYY-MM-DD`, round-trip), sem conversão de fuso.
12. `company_name` é obrigatório e não pode ser vazio (mesmo contrato de `clients`).
13. Contato é opcional para persistir o Lead (D-05), **mas** a conversão exige
    `contact_first_name` não vazio e `contact_email` válido, porque `contacts.full_name` é
    NOT NULL (D-10). Sobrenome continua opcional; `full_name` é composto com o que houver.
14. O usuário pode solicitar `Qualificado` a partir de qualquer status diferente de
    `Qualificado`, inclusive `Desqualificado`; a mudança só se efetiva com conversão bem-sucedida.

---

## 7. Conversão do Lead — contrato de fronteira

A conversão é solicitada quando o usuário escolhe `Qualificado` na régua
horizontal segmentada do topo do formulário. A escolha abre um modal
com o formulário de criação da oportunidade; não há ação de conversão no rodapé
da ficha. É **atômica** e **tudo ou nada** (D-02).

**Status de origem e pré-condições:** a solicitação é permitida a partir de
qualquer status diferente de `Qualificado`, inclusive `Desqualificado`. Mantêm-se
as pré-condições de contato definidas em D-10: `contact_first_name` não vazio e
`contact_email` válido. O Lead pode ter sido salvo sem contato (D-05), mas não
pode ser convertido sem esses campos.

**Ordem efetiva da transação:** empresa → contato → oportunidade, para respeitar as FKs de
`opportunities` (`client_id` + `contact_id` obrigatórios). A tela pode apresentar o cadastro da
oportunidade primeiro, mas a persistência materializa empresa e contato antes de criar a
oportunidade.

| Passo | O que é criado/atualizado | Fonte |
|---|---|---|
| 1 | `companies` (empresa) | snapshot da Empresa do Lead (§3.1) |
| 2 | `contacts` (contato) | snapshot do Contato do Lead (§3.2) |
| 3 | `opportunities` | nome, valor e horas informados no modal; demais campos vazios/padrão (D9) |
| 4 | histórico da transição | status anterior → `Qualificado`; incluir snapshot de `disqualification_reason` quando a origem for `Desqualificado` |
| 5 | promoção do Lead | `status = Qualificado` + `opportunity_id` + `converted_at`; limpar o campo corrente de motivo se necessário para a constraint |

| Destino | Fonte (Lead) → campo de destino |
|---|---|
| `companies` | `company_name`, `trade_name`, `tax_id`, `revenue_band`, `employee_band`, `website`, `postal_code`, `street`, `street_number`, `complement`, `neighborhood`, `state` → colunas homônimas; `industry_id`, `segment_id`, `city_id`, `country_id` → nomes resolvidos em `industry`, `segment`, `city`, `country`; `description` → `notes`; `lead_source_id` → nome da origem em `lead_source`, exceto `Outro` com detalhe: `Outro — <lead_source_other>` no mesmo campo, sem duplicar em `notes`. |
| `contacts` | `contact_first_name` + `contact_last_name` → `full_name` (composição; QA-10); `contact_job_title_id` → `job_title` (nome resolvido); `contact_email` → `email`; `contact_phone` → `phone`, sem duplicar em `mobile`; endereço homônimo do contato → `street`, `street_number`, `complement`, `neighborhood`, `state`, `postal_code`, com `contact_city_id`/`contact_country_id` resolvidos em `city`/`country`. Quando `contact_same_address = 1`, usa-se o endereço da empresa. |
| `opportunities` | nome obrigatório, valor e horas opcionais informados no modal (D9); empresa e contato vinculados aos registros criados do Lead; demais campos vazios/padrão, sem copiar budget, solução, dor ou Comunicação do Lead |

**D10 resolvido em 13/12/2026:** copiar ao máximo os dados de Empresa e
Contato com correspondência direta, conforme acima, sem alterar schema.
Origem regular mantém o nome da referência; `Outro` sem detalhe mantém `Outro`
(compatibilidade com registros legados). Detalhe de `Outro` permanece também no
Lead. Comunicação e qualificação não são copiadas para Empresa, Contato,
Oportunidade ou Tarefas; tarefas existentes permanecem vinculadas ao Lead,
sem transferência ou duplicação.

**Verificação manual posterior (13/12/2026):** a usuária converteu um Lead com
origem `Outro` e confirmou o valor `Outro — detalhe` na Empresa. Também confirmou
que o job remoto do GitHub Actions passou; não há run ID nem data exata
registrados. As regras de cancelamento, validação e duplicidade foram
confirmadas separadamente; isso não significa teste manual desses cenários.

**O que permanece exclusivo do Lead (não é copiado para empresa/contato/oportunidade/tarefa):**
`priority`, `expected_timeframe`, o bloco BANT completo, `budget`,
`desired_solution`, `identified_pain`, o histórico do motivo de
desqualificação, `contact_history` e a Comunicação. Esses dados descrevem a
**qualificação**, não a conta.

**Atomicidade e tudo ou nada.** Empresa + contato + oportunidade + promoção do Lead
(`Qualificado` + `opportunity_id` + `converted_at`) ocorrem na **mesma transação**, com rollback
total em qualquer falha. Erro de validação mantém o modal aberto e os dados para correção.
Se o usuário cancelar, o modal fecha, o status anterior é restaurado e **nada** da conversão é
persistido: nem empresa, nem contato, nem oportunidade, nem vínculo ou timestamp de conversão
(D-02). Se a origem era `Desqualificado`, o motivo anterior também permanece no cancelamento.

**Idempotência.** Um Lead converte **no máximo uma vez**: `Qualificado` é terminal (imutável) e
`opportunity_id` é único. Nova tentativa em Lead já `Qualificado` é rejeitada.

**Não existe gravação direta de `Qualificado`.** O usuário pode solicitá-lo a partir de qualquer
status anterior diferente de `Qualificado`; o único caminho que persiste o estado é a conversão
bem-sucedida. A escolha de status abre o modal e não modifica a persistência enquanto estiver
pendente.

**Depois da conversão.** O Lead permanece `Qualificado` (sem estado "Convertido" — D-03) e
continua existindo como histórico da qualificação, referenciando a oportunidade. Se ficar
readonly/arquivado na listagem é decisão de produto, não de domínio.

**Implementação em 11/12/2026.** A API aceita Leads ativos de qualquer status
não qualificado, inclusive `Desqualificado`. A régua da ficha abre o modal ao
selecionar `Qualificado`, sem persistência antecipada; cancelamento mantém o
estado anterior e erros preservam os valores. O modal mantém os campos existentes
(nome obrigatório, valor e horas opcionais) e o destino `/oportunidades` após
sucesso. D9/D11 aprovadas em 13/12/2026: não ampliar o modal; a oportunidade
usa apenas nome (obrigatório), valor e horas (opcionais) informados nele,
empresa/contato do Lead e demais campos vazios/padrão (`BRL`, `Em andamento`,
data de abertura). Não há cópia implícita da qualificação do Lead.
A Grid e o Kanban exibem o status apenas como texto, sem dropdown nem modal; sua linha e
os links da empresa abrem a ficha para edição.
A régua da ficha usa o mesmo modal. Alterações locais da ficha precisam ser
salvas antes de confirmar a conversão, que usa os dados persistidos.

**Aceite manual (13/12/2026).** A usuária confirmou a ficha e os fluxos
abrangidos: Grid/Kanban com status somente leitura e abertura da ficha pelo
registro/card; régua e alteração de status; modal de qualificação; criação e
listagem de tarefa; e comportamento visual dos modais. Em confirmação posterior,
a usuária informou que uma conversão bem-sucedida ocorreu e tudo funcionou como
esperado: nome obrigatório, valor/horas opcionais, demais campos vazios/padrão e
navegação para `/oportunidades` (D9/D11, aprovadas em 13/12/2026). As regras de
validação, cancelamento e prevenção de duplicidade estão confirmadas, mas isso
não equivale a aceite manual. Proprietário e Responsável seguem adiados até
existirem usuários/identidade confiável, sem identidade livre ou fictícia. A
validação local PostgreSQL real foi concluída em
13/12/2026 com 117 testes em container isolado PostgreSQL 17 (`npm run
test:postgres`); após D10, nova execução passou com 120 testes. O job remoto do
GitHub Actions foi confirmado como aprovado pela usuária; não há run ID nem
data exata registrados.

---

## 8. Convenções transversais

| Tema | Convenção aplicada ao Lead |
|---|---|
| Datas civis vs instantes | `next_interaction_date` (e `next_interaction_time` como hora civil) são civis, sem fuso; `created_at`, `updated_at`, `converted_at` são instantes ISO-8601 UTC |
| Moeda/dinheiro | `budget` é `TEXT` decimal canônico (ex.: `"1234.56"`), BRL; sem float |
| Booleanos | `contact_same_address`, `is_active` são `INTEGER` 0/1 |
| IDs | `id` é UUID `TEXT` gerado pela aplicação; FKs `TEXT` |
| Ativo/inativo | soft delete por `is_active` (Lead desativado não é deletado); `Desqualificado` **não** é `is_active = 0` — são conceitos distintos |
| Auditoria | `created_at`/`updated_at` em toda raiz, atualizados pela aplicação |
| Enumeração fechada | CHECK no banco + constantes no código; mudança exige migration |
| Lista extensível | tabela de referência + seed; usuário insere sem migration |
| Validação | no domínio/API, não só na UI; mensagens seguem `docs/padrao-visual.md` |

---

## 9. Dados pessoais e LGPD

Classificação dos campos do Lead (sem inventar base legal):

**Dado pessoal (identifica/relaciona a pessoa física):** `contact_first_name`,
`contact_last_name`, `contact_email`, `contact_phone`, `contact_job_title` (cargo), e o
endereço do contato quando preenchido (`contact_street` etc.). Também `contact_history` e
`lead_source_other`/`bant_authority_other` podem conter dado pessoal por serem texto livre.

**Dado pessoal indireto (PF) vs dado empresarial (PJ):** CNPJ, Razão Social, Nome Fantasia,
faturamento, nº de funcionários, segmento/setor e o endereço **da empresa** são dados da pessoa
jurídica — não são dado pessoal, mas o endereço/site podem eventualmente identificar pessoas
(sobretudo em empresas de pequeno porte/titular único).

**Sensível ao negócio (não é dado pessoal, mas é confidencial):** BANT (orçamento, autoridade,
necessidade, timing), `budget`, `desired_solution`, `identified_pain`, prioridade, prazo e o
motivo de desqualificação. Riscos comerciais se vazarem.

**Riscos a mitigar:** não expor contato/histórico do Lead em mensagens de erro, logs ou respostas
de API desnecessárias; manter dados no banco local; minimizar o que é copiado entre Lead e
oportunidade (copiar só o necessário à §7); considerar que "Dados Inválidos" como motivo de
desqualificação não exige guardar o dado inválido para provar o motivo. A decisão D-07 (expandir
`contacts` com endereço, já implementada, **amplia a superfície de dado pessoal persistido**:
o endereço do contato é copiado para `contacts` na conversão e deve entrar na minimização/retensão,
não apenas no Lead. A definição de base legal (consentimento/legítimo interesse) é externa a
este documento.

---

## 10. Decisões e questões abertas

### 10.1 Decisões ativas

| # | Decisão | QAs resolvidas | Consequência no modelo |
|---|---|---|---|
| D-01 | Complemento, Site da Empresa e Descrição da Empresa são **opcionais**; Bairro permanece **obrigatório** (23/11/2026) | QA-01 | §3.1: Complemento/Site/Descrição nullable; Bairro segue obrigatório junto com Endereço, Número, Cidade, Estado, CEP e País |
| D-02 | Conversão **atômica**, ordem empresa → contato → oportunidade; cancelar restaura o status anterior e não persiste registros parciais (23/11/2026, complementada em 09/12/2026) | QA-02, QA-04 | §5, §7: tudo ou nada; UI restaura status e motivo anterior; conversão cancelada não cria histórico de transição |
| D-03 | Após converter, o Lead permanece `Qualificado` (sem estado "Convertido") (23/11/2026) | QA-03 | §5, §6: `Qualificado` + `converted_at`/`opportunity_id` preenchidos |
| D-05 | Bloco `contact_*` inteiro é **opcional** no Lead (23/11/2026) | QA-16 | §3.2: todos nullable; `contact_same_address` default sugerido `1`, não decidido |
| D-06 | Qualificação Comercial e Comunicação são **opcionais** (23/11/2026) | QA-18 | §3.3, §3.4: todos nullable |
| D-07 | `contacts` foi **expandida** com endereço (decisão de 23/11/2026, implementada) | QA-09 | Migration SQLite 005; schema ativo e conversão copiam endereço para `contacts` (§7, §11.2). |
| D-08 | Sem `UNIQUE` em e-mail; validar formato e, no máximo, avisar duplicidade na consulta/UI (23/11/2026) | QA-06 | §6.8: `contact_email` sem unicidade |
| D-10 | A conversão exige `contact_first_name` e `contact_email` válido, ainda que o Lead possa ser salvo sem contato (23/11/2026) | QA-22 | §6.13, §7: pré-condição da transação; sobrenome opcional na composição de `full_name` |
| D-11 | Usuário pode solicitar `Qualificado` a partir de qualquer status diferente de `Qualificado`, inclusive `Desqualificado` (09/12/2026) | — | §5–7: conversão abre ao selecionar o status na régua do topo; só efetiva no sucesso |
| D-12 | A seleção de `Qualificado` abre modal de conversão; cancelar restaura o status anterior, erro de validação mantém modal e dados, sem ação no rodapé (09/12/2026) | — | §5, §7: modal iniciado pela mudança de status; campos permanecem para correção; cancelamento não persiste a conversão |
| D-13 | Ao converter de `Desqualificado`, preservar o motivo como histórico no próprio Lead (09/12/2026) | — | §5–7: snapshot do motivo é gravado no histórico de transição, na mesma transação; o campo corrente pode ser limpo para respeitar a constraint legado |
| D-14 | O Lead deve manter histórico de transições e dados para duração em cada status (09/12/2026) | QA-23 | `lead_status_history` registra origem, destino, instante, ordem e snapshot do motivo. Contagem aprovada em §5. |

### 10.2 Questões abertas

As confirmações abaixo fecham as questões de domínio não bloqueantes levantadas
na análise. A coluna final indica apenas em que circunstância uma decisão já
registrada poderia ser reavaliada; não representa pendência para esta entrega.
Integrações externas de Comunicação permanecem fora do escopo e só serão
especificadas se surgir requisito futuro (QA-08). Atribuição de Proprietário e
Responsável também segue adiada até existirem usuários e identidade confiável
(D5/D15); não usar identidade livre ou fictícia.

| # | Pergunta | Por que importa | Recomendação | Classificação | Se a resposta for outra |
|---|---|---|---|---|---|
| QA-07 | CNPJ do Lead deve ser único? | AGENTS.md proíbe inventar unicidade | Confirmado: não; apenas validar formato | Decidido, não bloqueante | Reavaliar apenas com novo requisito e análise prévia de duplicados |
| QA-08 | Há integração externa de Comunicação (e-mail/WhatsApp) além do registro interno? | Define se há envio/sincronização fora do CRM | Confirmado: sem integração externa nesta etapa; Comunicação é registro interno e não cria tarefa automaticamente | Decisão futura, não bloqueante | Reabrir somente se surgir requisito; especificar antes de implementar |
| QA-10 | Lead pede Nome/Sobrenome separados; `contacts` usa `full_name` | Define a composição na conversão | Confirmado: compor `full_name` com nome e sobrenome, se houver | Decidido, não bloqueante | Se o modelo de contatos mudar, avaliar migration e migração de dados |
| QA-11 | O Lead tem exatamente um contato, ou pode ter vários? (contato agora é opcional) | Afeta a cardinalidade do value object e a conversão | Confirmado: um contato quando houver | Decidido, não bloqueante | Reavaliar cardinalidade se surgir requisito para múltiplos contatos |
| QA-12 | "Origem do Lead" e "Origem do Contato" usam a mesma lista — é a mesma tabela de referência? | Evita duas listas duplicadas | Confirmado: compartilhar uma lista de origem | Decidido, não bloqueante | Reavaliar somente se o domínio exigir valores distintos |
| QA-13 | A lista de UFs da fonte omite SP, SE e TO (lista com 24); a ficha de Empresa diz "27 UFs" | Define o enum de `state` | Confirmado: usar as 27 UFs oficiais, incluindo SP, SE e TO | Decidido, não bloqueante | — |
| QA-14 | Budget do Lead é sempre BRL ou reusa o enum de moedas (`BRL/USD/EUR/PES`)? | Afeta o tipo de `budget` | Confirmado: BRL fixo no Lead | Decidido, não bloqueante | Reavaliar se surgir requisito multimoeda |
| QA-17 | "Hora da Próxima Interação" é hora civil (HH:MM) sem fuso? A "próxima interação" pode ser data passada? | Define tipo e validação | Confirmado: hora civil HH:MM; data pode ser hoje ou futura | Decidido, não bloqueante | Reavaliar somente se o campo passar a representar um instante |
| QA-19 | "Tipo de Integração" é o canal da próxima interação ou uma integração de sistema? | O rótulo sugere integração, mas os valores são canais de contato | Confirmado: representa canal/tipo da próxima interação; não é integração externa | Decidido, não bloqueante | Reabrir se surgir requisito de integração de sistema |
| QA-20 | O Lead tem desativação (soft delete) como `clients`/`contacts`, ou só sai de cena por `Desqualificado`? | Define `is_active` e o filtro padrão das listagens | Confirmado: manter `is_active`; desqualificação é estado de negócio distinto | Decidido, não bloqueante | Reavaliar apenas com mudança explícita de requisito |

---

## 11. Deltas em relação ao modelo atual (clients/contacts)

### 11.1 Campos do formulário (Empresa) que **não existem** hoje em `clients`

| Campo (fonte) | Situação em `clients` | Impacto |
|---|---|---|
| Segmento | não existe (só `industry` = Setor) | coluna nova `segment` + tabela de referência |
| Faturamento (faixas) | não existe | coluna nova + enum fechado |
| Nº de Funcionários (faixas) | não existe | coluna nova + enum fechado |
| Bairro | não existe (`street`, `street_number`, `complement`, `city`, `state`, `postal_code`, `country` existem; `neighborhood` não) | coluna nova `neighborhood` |
| Matriz/Filial | não existe | coluna nova (fora do Lead, pós-conversão) |
| Pertence a Grupo + nome do Grupo | não existe | colunas novas (fora do Lead) |
| Porte da Empresa | não existe | coluna nova (fora do Lead) |
| Tipo de Conta | não existe | coluna nova (fora do Lead) |
| Status (Inativa/Ativa) | mapeia para `is_active` (0/1) | reuso, sem coluna nova |
| Origem do Lead | não existe | coluna nova `lead_source` + tabela de referência |
| Dados de Faturamento (contato, e-mail, moeda, telefone, condição, inadimplência) | não existe | colunas novas (fora do Lead) |
| Ambiente Tecnológico | não existe | coleção nova (fora do Lead) |
| Principais Concorrentes | não existe | coleção nova (fora do Lead) |
| Maturidade Digital | não existe | coluna nova (fora do Lead) |
| Áreas de Oportunidade | não existe | coleção nova (fora do Lead) |
| Contrato (data, vigência) | não existe | colunas novas (fora do Lead) |

### 11.2 Campos do formulário (Contato) que **não existem** hoje em `contacts`

| Campo (fonte) | Situação em `contacts` | Impacto |
|---|---|---|
| Nome + Sobrenome separados | existe `full_name` único | colisão (QA-10) |
| Departamento | não existe | coluna nova |
| E-mail corporativo (com duplicidade) | existe `email` (sem unicidade) | colisão de regra — decidido sem UNIQUE (D-08) |
| Telefone fixo / Celular/WhatsApp | existem `phone` e `mobile` | reuso |
| Endereço completo do contato | Existe desde a migration 005 (rua, número, complemento, bairro, cidade, estado, CEP e país) | A conversão copia o endereço próprio do contato; quando `contact_same_address = 1`, copia o endereço da empresa (§7). |
| Idioma preferencial | não existe | coluna nova |
| Papel no processo de compra | não existe | coluna nova (enum) |
| Nível de relacionamento | não existe | coluna nova (enum) |
| Posição em relação à Reply | não existe | coluna nova (enum) |
| Reporta a | não existe | coluna nova (autorreferência) |
| Áreas de interesse | não existe | coleção nova |
| Origem do Contato | não existe | coluna nova + tabela de referência (QA-12) |
| Status (Ativo/Inativo/Saiu da Empresa/Não Contatar) | existe `is_active` (booleano, 2 estados) | colisão: 4 estados vs booleano |
| Data da Última Interação | não existe | coluna nova (automática) |
| Empresa Relacionada | existe `client_id` | reuso |

### 11.3 Colisões e duplicações conceituais

| Colisão | Detalhe |
|---|---|
| `full_name` vs Nome/Sobrenome | `contacts` guarda um único campo; a fonte quer dois (Lead e Contato) |
| `is_active` (0/1) vs Status do Contato (4 estados) | a ficha de contato quer 4 estados; hoje só há ativo/inativo |
| `industry` (Setor) vs `segment` (Segmento) | dois campos que o usuário enxerga como distintos mas próximos; manter separados por tabela de referência |
| Origem do Lead vs Origem do Contato | mesma lista de valores em dois lugares (QA-12) |
| `phone`/`email` da empresa vs `contact_phone`/`contact_email` | hoje `clients` tem `phone`/`email` próprios; o Lead separa empresa e contato, e a conversão precisa decidir para onde cada um vai |
| `notes` vs `description` vs `contact_history` | três textos longos com papéis diferentes (descrição da empresa, observações da conta, histórico do contato) que não devem ser a mesma coluna |

---

## Referências citadas

- `database/init.sql` — tabelas `clients`, `contacts`, `opportunities`, `tasks`, `events` e convenções (IDs UUID, booleanos 0/1, moeda/horas TEXT decimal, datas civis vs instantes, CHECKs de `opportunities`).
- `src/lib/repositories/contracts.ts` — contratos atuais de `ClientsRepository`, `ContactsRepository`, `OpportunitiesRepository` (base para o contrato futuro de `LeadsRepository`).
- `database/migrations/README.md` — convenção append-only, sincronia `init.sql` ↔ migration, marcador `@applied-if`.
- `AGENTS.md` — regras de domínio, proibição de inventar unicidade/obrigatoriedade, transação, LGPD.
- `src/lib/cnpj.ts` / `src/lib/email.ts` — validação de formato existente (sem unicidade).
- `docs/plano-historico-eventos.md` — tom e nível de detalhe de documento do projeto.
