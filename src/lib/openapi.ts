/**
 * Especificação OpenAPI mantida manualmente para as rotas de `src/app/api`.
 *
 * Ao criar ou alterar uma rota, atualize este documento junto com os testes da
 * rota. A especificação é servida em `/api/openapi` apenas em desenvolvimento.
 */
import { COMPANY_PROFILE_FIELDS } from "./company-profile";
import { eventTypes } from "./event-validation";
import { LEAD_DISQUALIFICATION_REASONS, LEAD_STATUSES } from "./lead-status";
import {
  TASK_CONTACT_TYPES,
  TASK_DISPLAY_STATUSES,
  TASK_STATUSES,
} from "./task-validation";

const statuses = [
  "Em andamento",
  "Desenvolvimento",
  "Proposta",
  "Aceite da proposta",
  "Ganha",
  "Perdida",
];

const lossReasons = ["Preço", "Prazo", "Tecnologia", "Solução"];
const currencies = ["BRL", "USD", "EUR", "PES"];
// Tipos novos aceitos pela API em cadastro e edição.
const taskContactTypes = [...TASK_CONTACT_TYPES];
// Tarefas históricas podem continuar retornando os tipos legados, que a API
// não aceita mais em entrada nova.
const taskStoredContactTypes = [
  ...TASK_CONTACT_TYPES,
  "email",
  "telefone",
  "compromisso",
];
const taskStatuses = [...TASK_STATUSES];
const taskDisplayStatuses = [...TASK_DISPLAY_STATUSES];
// `Agendada` não é aceito no PATCH para impedir reabrir tarefa encerrada.
const taskStatusPatchStatuses = ["Concluída", "Cancelada"];

type JsonSchema = Record<string, unknown>;

function ref(name: string): JsonSchema {
  return { $ref: `#/components/schemas/${name}` };
}

function jsonContent(schema: JsonSchema): Record<string, unknown> {
  return { "application/json": { schema } };
}

function success(
  description: string,
  schema: JsonSchema,
): Record<string, unknown> {
  return { description, content: jsonContent(schema) };
}

function errorResponse(description: string): Record<string, unknown> {
  return {
    description,
    content: jsonContent(ref("ErrorResponse")),
  };
}

function noContent(description: string): Record<string, unknown> {
  return { description };
}

function nullableString(description?: string): JsonSchema {
  return {
    type: ["string", "null"],
    ...(description ? { description } : {}),
  };
}

/**
 * Valores monetários e horas são persistidos como texto decimal canônico, mas
 * as rotas aceitam string ou número (`Number(body[key])`); `null` limpa o campo.
 */
function decimalInput(description: string): JsonSchema {
  return {
    description,
    anyOf: [{ type: "string" }, { type: "number" }, { type: "null" }],
  };
}

const idParameter: JsonSchema = {
  name: "id",
  in: "path",
  required: true,
  description: "Identificador UUID do registro.",
  schema: { type: "string", format: "uuid" },
};

const logoNameParameter: JsonSchema = {
  name: "name",
  in: "path",
  required: true,
  description:
    "Nome do arquivo de logo no padrão `<uuid>.<extensão>`, com extensão png, jpg ou webp.",
  schema: {
    type: "string",
    pattern: "^[\\w-]+\\.(png|jpg|webp)$",
  },
};

const leadStatusParameter: JsonSchema = {
  name: "status",
  in: "query",
  required: false,
  description:
    "Filtra por um ou vários status. Repita o parâmetro para combinar valores.",
  style: "form",
  explode: true,
  schema: { type: "array", items: { type: "string", enum: LEAD_STATUSES } },
};

const qParameter: JsonSchema = {
  name: "q",
  in: "query",
  required: false,
  description: "Busca textual livre, sem diferenciar maiúsculas de minúsculas.",
  schema: { type: "string" },
};

const compactParameter: JsonSchema = {
  name: "compact",
  in: "query",
  required: false,
  description:
    "Quando `1` ou `true`, retorna apenas as opções de empresa (`id`, `company_name`, `trade_name`, `is_active`).",
  schema: { type: "string", enum: ["1", "true"] },
};

const companyViewParameter: JsonSchema = {
  name: "view",
  in: "query",
  required: false,
  description: "Com `list`, retorna campos da listagem e o contato ativo prioritário; com `references`, retorna empresas (inclusive inativas) e apenas IDs e nomes dos contatos ativos para seleção. Ignorado em `compact`.",
  schema: { type: "string", enum: ["list", "references"] },
};

const companyPaginationParameters: JsonSchema[] = [
  {
    name: "paginated",
    in: "query",
    required: false,
    description: "Somente em `view=list`: `1` ou `true` retorna um objeto paginado em vez do array legado.",
    schema: { type: "string", enum: ["1", "true"] },
  },
  {
    name: "page",
    in: "query",
    required: false,
    description: "Número da página (a partir de 1); padrão 1. Usado com `paginated=1` e `view=list`.",
    schema: { type: "integer", minimum: 1, default: 1 },
  },
  {
    name: "pageSize",
    in: "query",
    required: false,
    description: "Registros por página; padrão 25. Usado com `paginated=1` e `view=list`.",
    schema: { type: "integer", enum: [25, 50, 100], default: 25 },
  },
];

const opportunityPaginationParameters: JsonSchema[] = [
  {
    name: "paginated",
    in: "query",
    required: false,
    description: "Com `1` ou `true`, retorna projeção paginada em vez do array legado.",
    schema: { type: "string", enum: ["1", "true"] },
  },
  {
    name: "page",
    in: "query",
    required: false,
    description: "Página a partir de 1, padrão 1, somente quando `paginated` está ativo.",
    schema: { type: "integer", minimum: 1, default: 1 },
  },
  {
    name: "pageSize",
    in: "query",
    required: false,
    description: "Tamanho da página, padrão 25, somente quando `paginated` está ativo.",
    schema: { type: "integer", enum: [25, 50, 100], default: 25 },
  },
  {
    name: "sort",
    in: "query",
    required: false,
    description: "Ordena pela previsão de fechamento (`asc` padrão, `desc`), com datas ausentes por último; desempate por criação e ID. Somente em modo paginado.",
    schema: { type: "string", enum: ["asc", "desc"], default: "asc" },
  },
];

const includeInactiveParameter: JsonSchema = {
  name: "include_inactive",
  in: "query",
  required: false,
  description:
    "Quando `1` ou `true`, inclui registros inativos. Em `/api/companies` só tem efeito junto com `compact`.",
  schema: { type: "string", enum: ["1", "true"] },
};

const companyIdQueryParameter: JsonSchema = {
  name: "company_id",
  in: "query",
  required: false,
  description: "Filtra pelo identificador UUID da empresa.",
  schema: { type: "string", format: "uuid" },
};

const opportunityStatusQueryParameter: JsonSchema = {
  name: "status",
  in: "query",
  required: false,
  description: "Filtra oportunidades pelo status.",
  schema: { type: "string", enum: statuses },
};

const taskStatusQueryParameter: JsonSchema = {
  name: "status",
  in: "query",
  required: false,
  description:
    "Filtra tarefas pelo status. `Atrasada` é um estado derivado de `Agendada` com agendamento vencido e nunca é persistido.",
  schema: { type: "string", enum: taskDisplayStatuses },
};

const eventTypeQueryParameter: JsonSchema = {
  name: "type",
  in: "query",
  required: false,
  description: "Filtra o histórico pelo tipo de evento.",
  schema: { type: "string", enum: eventTypes },
};

export const openApiDocument = {
  openapi: "3.1.0",
  info: {
    title: "CRMini API",
    version: "0.8.0",
    description:
      "API do CRMini para empresas, contatos, oportunidades, tarefas, histórico de eventos, configurações e consultas externas. As rotas legadas `/api/clients` permanecem temporariamente disponíveis com o campo `client_id`.",
  },
  servers: [{ url: "/" }],
  tags: [
    { name: "Empresas", description: "Empresas e seus contatos." },
    { name: "Contatos", description: "Contatos vinculados a empresas." },
    {
      name: "Leads",
      description: "Leads em qualificação e sua conversão em conta.",
    },
    {
      name: "Oportunidades",
      description: "Oportunidades comerciais e seus status.",
    },
    { name: "Tarefas", description: "Tarefas de acompanhamento." },
    { name: "Eventos", description: "Histórico de eventos do relacionamento." },
    { name: "Configurações", description: "Preferências do aplicativo." },
    {
      name: "Consultas externas",
      description: "Integrações com ViaCEP e sites públicos.",
    },
    { name: "Logos", description: "Upload e leitura de logos de empresas." },
  ],
  paths: {
    "/api/companies": {
      get: {
        operationId: "listCompanies",
        tags: ["Empresas"],
        summary: "Lista empresas",
        description:
           "Com `compact=1` ou `compact=true`, retorna opções de empresa; com `view=list`, a projeção de listagem; com `view=references`, empresas e seus contatos ativos para formulários (inclui empresas inativas, ignora `q` e `active`); caso contrário, retorna as empresas completas com seus contatos ativos. A busca padrão/listagem considera o nome da empresa ou de qualquer contato ativo.",
        parameters: [
          qParameter,
           compactParameter,
           companyViewParameter,
          ...companyPaginationParameters,
          includeInactiveParameter,
          {
            name: "active",
            in: "query",
            required: false,
            description: "Filtra empresas ativas (`true`), inativas (`false`) ou todas (`all`); omitido retorna todas. Ignorado em `compact`.",
            schema: { type: "string", enum: ["true", "false", "all"] },
          },
        ],
        responses: {
          "200": {
            description:
               "Lista de empresas, opções compactas, projeção de listagem ou referências para formulários.",
            content: {
              "application/json": {
                schema: {
                  oneOf: [
                    { type: "array", items: ref("Company") },
                     { type: "array", items: ref("CompanyOption") },
                     { type: "array", items: ref("CompanySummary") },
                      { type: "array", items: ref("CompanyContactOption") },
                    ref("CompanySummaryPage"),
                  ],
                },
              },
            },
          },
          "503": errorResponse(
            "Não foi possível carregar as empresas por falha no banco de dados.",
          ),
           "400": errorResponse("Filtro de atividade ou paginação inválido."),
        },
      },
      post: {
        operationId: "createCompany",
        tags: ["Empresas"],
        summary: "Cadastra uma empresa",
        description:
          "O nome da empresa é obrigatório. Contatos sem nome são ignorados.",
        requestBody: {
          required: true,
          content: jsonContent(ref("CompanyInput")),
        },
        responses: {
          "201": success("Empresa criada.", ref("Company")),
          "400": errorResponse(
            "Corpo JSON inválido ou ausente, ou nome da empresa não informado.",
          ),
          "500": errorResponse("Não foi possível cadastrar a empresa."),
        },
      },
    },
    "/api/companies/{id}": {
      parameters: [idParameter],
      get: {
        operationId: "getCompany",
        tags: ["Empresas"],
        summary: "Consulta uma empresa",
        responses: {
          "200": success(
            "Empresa encontrada, com contatos ativos.",
            ref("Company"),
          ),
          "404": errorResponse("Empresa não encontrada."),
          "503": errorResponse("Erro ao consultar empresa."),
        },
      },
      put: {
        operationId: "updateCompany",
        tags: ["Empresas"],
        summary: "Atualiza uma empresa",
        description:
          "Substitui os dados da empresa. Contatos enviados sem `id` são criados; contatos ativos omitidos são desativados.",
        requestBody: {
          required: true,
          content: jsonContent(ref("CompanyInput")),
        },
        responses: {
          "200": success("Empresa atualizada.", ref("Company")),
          "400": errorResponse(
            "Corpo JSON inválido ou ausente, ou nome da empresa não informado.",
          ),
          "404": errorResponse("Empresa não encontrada."),
          "500": errorResponse("Não foi possível atualizar a empresa."),
        },
      },
      delete: {
        operationId: "deactivateCompany",
        tags: ["Empresas"],
        summary: "Remove uma empresa sem vínculos; caso contrário, desativa",
        responses: {
          "204": noContent("Empresa removida ou desativada."),
          "404": errorResponse("Empresa não encontrada."),
          "500": errorResponse("Não foi possível remover ou desativar a empresa."),
        },
      },
    },
    "/api/contacts": {
      get: {
        operationId: "listContacts",
        tags: ["Contatos"],
        summary: "Lista contatos",
        parameters: [
          qParameter,
          includeInactiveParameter,
          {
            name: "segment",
            in: "query",
            required: false,
            description: "Filtra pelo segmento/indústria da empresa.",
            schema: { type: "string" },
          },
          {
            name: "paginated",
            in: "query",
            required: false,
            description: "Use 1 ou true para receber página; sem parâmetro retorna o array legado.",
            schema: { type: "string", enum: ["1", "true"] },
          },
          {
            name: "page",
            in: "query",
            required: false,
            description: "Página positiva (somente com paginated). Padrão: 1.",
            schema: { type: "integer", minimum: 1, default: 1 },
          },
          {
            name: "pageSize",
            in: "query",
            required: false,
            description: "Itens por página (somente com paginated). Padrão: 25.",
            schema: { type: "integer", enum: [25, 50, 100], default: 25 },
          },
        ],
        responses: {
          "200": success("Array legado ou página global de contatos de empresas e leads, ordenada por empresa, principal, nome e ID.", {
            oneOf: [
              { type: "array", items: ref("Contact") },
              {
                type: "object",
                required: ["items", "page", "pageSize", "hasMore"],
                properties: {
                  items: { type: "array", items: ref("ContactListItem") },
                  page: { type: "integer" },
                  pageSize: { type: "integer" },
                  hasMore: { type: "boolean" },
                },
              },
            ],
          }),
          "400": errorResponse("Paginação, página ou tamanho inválido."),
          "503": errorResponse("Não foi possível carregar os contatos."),
        },
      },
      post: {
        operationId: "createContact",
        tags: ["Contatos"],
        summary: "Cadastra um contato",
        requestBody: {
          required: true,
          content: jsonContent(ref("ContactCreate")),
        },
        responses: {
          "201": success("Contato criado.", ref("Contact")),
          "400": errorResponse(
            "Corpo JSON inválido, nome do contato ausente ou empresa não informado.",
          ),
          "404": errorResponse("Empresa não encontrado ou inativo."),
          "500": errorResponse("Não foi possível cadastrar o contato."),
        },
      },
    },
    "/api/tasks/references": {
      get: {
        operationId: "listTaskContextOptions",
        tags: ["Tarefas"],
        summary: "Lista vínculos compactos das tarefas para filtros",
        description: "Retorna apenas tipos, IDs e rótulos distintos dos registros vinculados às tarefas, sem carregar tarefas ou entidades completas. Independente da página e do status.",
        parameters: [{
          name: "date",
          in: "query",
          required: false,
          description: "Dia civil em America/Sao_Paulo (YYYY-MM-DD).",
          schema: { type: "string", format: "date" },
        }],
        responses: {
          "200": success("Opções de vínculos.", {
            type: "array",
            items: {
              type: "object",
              required: ["type", "id", "label"],
              properties: {
                type: { type: "string", enum: ["company", "contact", "opportunity", "lead"] },
                id: { type: "string" },
                label: { type: "string" },
              },
            },
          }),
          "400": errorResponse("Data inválida ou falha ao carregar os vínculos."),
        },
      },
    },
    "/api/contacts/{id}": {
      parameters: [idParameter],
      get: {
        operationId: "getContact",
        tags: ["Contatos"],
        summary: "Consulta um contato",
        responses: {
          "200": success("Contato encontrado.", ref("Contact")),
          "404": errorResponse("Contato não encontrado."),
          "503": errorResponse("Não foi possível carregar o contato."),
        },
      },
      put: {
        operationId: "updateContact",
        tags: ["Contatos"],
        summary: "Atualiza um contato",
        requestBody: {
          required: true,
          content: jsonContent(ref("ContactUpdate")),
        },
        responses: {
          "200": success("Contato atualizado.", ref("Contact")),
          "400": errorResponse(
            "Corpo JSON inválido ou nome do contato não informado.",
          ),
          "404": errorResponse("Contato não encontrado."),
          "500": errorResponse("Não foi possível atualizar o contato."),
        },
      },
      patch: {
        operationId: "setContactStatus",
        tags: ["Contatos"],
        summary: "Ativa ou desativa um contato",
        requestBody: {
          required: true,
          content: jsonContent(ref("ContactStatusUpdate")),
        },
        responses: {
          "200": success("Contato com o novo status.", ref("Contact")),
          "400": errorResponse(
            "Corpo JSON inválido ou campo `is_active` ausente/não booleano.",
          ),
          "404": errorResponse("Contato não encontrado."),
          "500": errorResponse(
            "Não foi possível atualizar o status do contato.",
          ),
        },
      },
      delete: {
        operationId: "deactivateContact",
        tags: ["Contatos"],
        summary: "Desativa um contato",
        responses: {
          "204": noContent("Contato desativado."),
          "404": errorResponse("Contato não encontrado."),
          "500": errorResponse("Não foi possível desativar o contato."),
        },
      },
    },
    "/api/contacts/import": {
      post: {
        operationId: "importContacts",
        tags: ["Contatos"],
        summary: "Importa contatos em lote",
        description:
          "Aceita de 1 a 1000 itens. Com `dryRun: true`, apenas planeja a importação e devolve o que seria feito.",
        requestBody: {
          required: true,
          content: jsonContent(ref("ContactImportRequest")),
        },
        responses: {
          "200": success(
            "Resultado da importação ou do planejamento.",
            ref("ContactImportResponse"),
          ),
          "400": errorResponse(
            "Corpo JSON inválido ou item fora das regras de validação (lote, `rowId`, empresa, nome, cargo, e-mail ou LinkedIn).",
          ),
          "500": errorResponse("Não foi possível importar os contatos."),
        },
      },
    },
    "/api/leads": {
      get: {
        operationId: "listLeads",
        tags: ["Leads"],
        summary: "Lista leads ativos",
        parameters: [
          {
            name: "search",
            in: "query",
            required: false,
            description:
              "Busca por razão social, nome fantasia, contato ou CNPJ, sem diferenciar acentos e maiúsculas.",
            schema: { type: "string" },
          },
          leadStatusParameter,
          {
            name: "paginated",
            in: "query",
            required: false,
            description:
              "Use 1 ou true para receber página; sem parâmetro retorna o array legado.",
            schema: { type: "string", enum: ["1", "true"] },
          },
          {
            name: "page",
            in: "query",
            required: false,
            description: "Página positiva (somente com paginated). Padrão: 1.",
            schema: { type: "integer", minimum: 1, default: 1 },
          },
          {
            name: "pageSize",
            in: "query",
            required: false,
            description: "Itens por página (somente com paginated). Padrão: 25.",
            schema: { type: "integer", enum: [25, 50, 100], default: 25 },
          },
        ],
        responses: {
          "200": {
            description:
              "Sem paginated, array de leads com agenda real das tarefas vinculadas. Com paginated, objeto { items, page, pageSize, hasMore } com projeção compacta para Grid. Ordenados por última atualização decrescente e id decrescente. A ordenação cronológica do Kanban é aplicada pela interface.",
            content: {
              "application/json": {
                schema: {
                  oneOf: [
                    { type: "array", items: ref("LeadListItem") },
                    {
                      type: "object",
                      required: ["items", "page", "pageSize", "hasMore"],
                      properties: {
                        items: { type: "array", items: ref("LeadGridItem") },
                        page: { type: "integer" },
                        pageSize: { type: "integer" },
                        hasMore: { type: "boolean" },
                      },
                    },
                  ],
                },
              },
            },
          },
          "400": errorResponse(
            "Status, página ou tamanho inválido, ou falha ao consultar os leads.",
          ),
        },
      },
      post: {
        operationId: "createLead",
        tags: ["Leads"],
        summary: "Cadastra um lead",
        description:
          "O lead nasce sempre em Novo. Campos de qualificação e comunicação são opcionais; campos com opção Outro exigem o texto correspondente.",
        requestBody: {
          required: true,
          content: jsonContent(ref("LeadInput")),
        },
        responses: {
          "201": success("Lead criado.", ref("LeadCreated")),
          "400": errorResponse(
            "Corpo JSON inválido, campo obrigatório ausente, CNPJ/CEP/e-mail inválido, valor condicional ausente ou violação de constraint.",
          ),
          "500": errorResponse("Não foi possível cadastrar o lead."),
        },
      },
    },
    "/api/leads/{id}": {
      parameters: [idParameter],
      get: {
        operationId: "getLead",
        tags: ["Leads"],
        summary: "Consulta um lead",
        responses: {
          "200": success("Lead encontrado, com todos os campos.", ref("Lead")),
          "404": errorResponse("Lead não encontrado."),
          "500": errorResponse("Não foi possível carregar o lead."),
        },
      },
      put: {
        operationId: "updateLead",
        tags: ["Leads"],
        summary: "Edita um lead e seu status",
        description:
          "O corpo pode atualizar somente os campos informados. O status só muda por transição permitida. Qualificado é consequência da conversão, não uma escolha. Desqualificado exige motivo e é terminal para transições manuais.",
        requestBody: {
          required: true,
          content: jsonContent(ref("LeadUpdateInput")),
        },
        responses: {
          "200": success("Lead atualizado.", ref("Lead")),
          "400": errorResponse(
            "Dados inválidos, transição de status não permitida ou motivo de desqualificação ausente.",
          ),
          "404": errorResponse("Lead não encontrado."),
          "500": errorResponse("Não foi possível salvar o lead."),
        },
      },
    },
    "/api/leads/{id}/convert": {
      parameters: [idParameter],
      post: {
        operationId: "convertLead",
        tags: ["Leads"],
        summary: "Converte o lead em empresa, contato e oportunidade",
        description:
          "Exige contato com nome e e-mail e aceita qualquer status ainda não Qualificado. Cria as três entidades e o evento de promoção na mesma transação.",
        requestBody: {
          required: true,
          content: jsonContent(ref("LeadConversionInput")),
        },
        responses: {
          "201": success("Lead convertido.", ref("LeadConversionResult")),
          "400": errorResponse(
            "Lead já Qualificado, contato sem nome ou e-mail válido, ou oportunidade inválida.",
          ),
          "404": errorResponse("Lead não encontrado."),
          "409": errorResponse("O lead não pode mais ser convertido."),
          "500": errorResponse("Não foi possível converter o lead."),
        },
      },
    },
    "/api/leads/{id}/history": {
      parameters: [idParameter],
      get: {
        operationId: "listLeadStatusHistory",
        tags: ["Leads"],
        summary: "Consulta o histórico de status de um lead",
        description:
          "Retorna eventos em ordem temporal crescente. O primeiro evento marca o baseline (Novo na criação ou status corrente no instante da implantação).",
        responses: {
          "200": {
            description: "Eventos do mais antigo para o mais recente.",
            content: {
              "application/json": {
                schema: {
                  type: "array",
                  items: ref("LeadStatusHistoryEntry"),
                },
              },
            },
          },
          "404": errorResponse("Lead não encontrado."),
          "500": errorResponse(
            "Não foi possível carregar o histórico do lead.",
          ),
        },
      },
    },
    "/api/leads/references": {
      get: {
        operationId: "listLeadReferences",
        tags: ["Leads"],
        summary: "Lista as opções das listas extensíveis",
        description:
          "Devolve setor, segmento, cidade, país, cargo e origem, ordenados em português.",
        responses: {
          "200": {
            description: "As seis listas de referência.",
            content: {
              "application/json": {
                schema: ref("LeadReferences"),
              },
            },
          },
          "400": errorResponse("Não foi possível carregar as opções."),
        },
      },
      post: {
        operationId: "createLeadReference",
        tags: ["Leads"],
        summary: "Adiciona uma opção a uma lista extensível",
        requestBody: {
          required: true,
          content: jsonContent(ref("LeadReferenceInput")),
        },
        responses: {
          "201": success("Opção criada.", ref("LeadReference")),
          "400": errorResponse(
            "Tipo inválido, nome vazio ou acima de 80 caracteres.",
          ),
          "409": errorResponse("Essa opção já existe."),
          "500": errorResponse("Não foi possível salvar a opção."),
        },
      },
    },
    "/api/opportunities": {
      get: {
        operationId: "listOpportunities",
        tags: ["Oportunidades"],
        summary: "Lista oportunidades",
        description: "Sem paginação, retorna o array completo legado. Com paginação, busca (`q`), empresa e status são aplicados no servidor; a projeção contém apenas os campos usados pela listagem em grade. O Kanban permanece com a resposta legada para conservar contagens por status.",
        parameters: [
          qParameter,
          companyIdQueryParameter,
          opportunityStatusQueryParameter,
          ...opportunityPaginationParameters,
        ],
        responses: {
          "200": success("Lista legada ou página de oportunidades.", {
            oneOf: [
              { type: "array", items: ref("Opportunity") },
              ref("OpportunitySummaryPage"),
            ],
          }),
          "400": errorResponse("Filtro de empresa, página, tamanho ou ordenação inválidos."),
          "503": errorResponse("Não foi possível carregar as oportunidades."),
        },
      },
      post: {
        operationId: "createOpportunity",
        tags: ["Oportunidades"],
        summary: "Cadastra uma oportunidade",
        description:
          "Empresa e contato são obrigatórios e precisam pertencer ao mesma empresa. O status padrão é `Em andamento`; moeda padrão `BRL`; abertura padrão é a data atual.",
        requestBody: {
          required: true,
          content: jsonContent(ref("OpportunityCreate")),
        },
        responses: {
          "201": success("Oportunidade criada.", ref("Opportunity")),
          "400": errorResponse(
            "Corpo inválido, campos obrigatórios ausentes, status/motivo/moeda inválidos, valor negativo ou empresa/contato não encontrados.",
          ),
        },
      },
    },
    "/api/opportunities/{id}": {
      parameters: [idParameter],
      get: {
        operationId: "getOpportunity",
        tags: ["Oportunidades"],
        summary: "Consulta uma oportunidade",
        responses: {
          "200": success("Oportunidade encontrada.", ref("Opportunity")),
          "404": errorResponse("Oportunidade não encontrada."),
          "503": errorResponse("Erro ao consultar oportunidade."),
        },
      },
      patch: {
        operationId: "updateOpportunityStatus",
        tags: ["Oportunidades"],
        summary: "Altera o status de uma oportunidade",
        description:
          "O motivo de perda é obrigatório quando o status é `Perdida` e proibido nos demais status.",
        requestBody: {
          required: true,
          content: jsonContent(ref("OpportunityStatusUpdate")),
        },
        responses: {
          "200": success("Status alterado.", {
            type: "object",
            required: ["ok"],
            properties: { ok: { type: "boolean", const: true } },
          }),
          "400": errorResponse("Status ou motivo de perda inválido."),
          "404": errorResponse("Oportunidade não encontrada."),
        },
      },
      put: {
        operationId: "updateOpportunity",
        tags: ["Oportunidades"],
        summary: "Atualiza uma oportunidade",
        description:
          "Substitui os dados enviados. Status, motivo de perda, moeda e valores precisam respeitar as mesmas regras da criação.",
        requestBody: {
          required: true,
          content: jsonContent(ref("OpportunityUpdate")),
        },
        responses: {
          "200": success("Oportunidade atualizada.", ref("Opportunity")),
          "400": errorResponse(
            "Corpo inválido, campos obrigatórios ausentes, status/motivo/moeda inválidos ou valor negativo.",
          ),
          "404": errorResponse(
            "Oportunidade ou associação válida de empresa/contato não encontrada.",
          ),
        },
      },
    },
    "/api/tasks": {
      get: {
        operationId: "listTasks",
        tags: ["Tarefas"],
        summary: "Lista tarefas",
        parameters: [
          {
            name: "lead_id",
            in: "query",
            required: false,
            description: "Somente tarefas do Lead, por criação decrescente.",
            schema: { type: "string", minLength: 1 },
          },
          {
            name: "company_id",
            in: "query",
            required: false,
            description: "Tarefas da empresa, inclusive de contatos, oportunidades e Leads convertidos; não combinar com `lead_id`.",
            schema: { type: "string", minLength: 1 },
          },
          {
            name: "opportunity_id",
            in: "query",
            required: false,
            description: "Somente tarefas vinculadas diretamente à oportunidade; não combinar com `lead_id` ou `company_id`.",
            schema: { type: "string", minLength: 1 },
          },
          {
            name: "date",
            in: "query",
            required: false,
            description:
              "Data civil (`YYYY-MM-DD`) no fuso `America/Sao_Paulo`; filtra as tarefas daquele dia.",
            schema: { type: "string", format: "date" },
          },
          taskStatusQueryParameter,
          {
            name: "paginated",
            in: "query",
            required: false,
            description: "Use 1 ou true para receber página; sem parâmetro retorna o array legado.",
            schema: { type: "string", enum: ["1", "true"] },
          },
          {
            name: "page",
            in: "query",
            required: false,
            description: "Página positiva (somente com paginated). Padrão: 1.",
            schema: { type: "integer", minimum: 1, default: 1 },
          },
          {
            name: "pageSize",
            in: "query",
            required: false,
            description: "Itens por página (somente com paginated). Padrão: 25.",
            schema: { type: "integer", enum: [25, 50, 100], default: 25 },
          },
          {
            name: "context_type",
            in: "query",
            required: false,
            description: "Somente com paginated; filtra vínculo direto por company, contact, opportunity ou lead.",
            schema: { type: "string", enum: ["company", "contact", "opportunity", "lead"] },
          },
          {
            name: "context_id",
            in: "query",
            required: false,
            description: "Somente com paginated e context_type; ID do registro vinculado diretamente à tarefa.",
            schema: { type: "string", minLength: 1 },
          },
          {
            name: "contact_type",
            in: "query",
            required: false,
            description: "Somente com paginated; tipo da atividade, inclusive tipos históricos.",
            schema: {
              type: "string",
              enum: ["Tarefa", "Ligar", "Reunião", "Almoço", "Visita", "WhatsApp", "email", "telefone", "compromisso"],
            },
          },
        ],
        responses: {
          "200": success("Lista legada ou página de tarefas com ordenação estável.", {
            oneOf: [
              { type: "array", items: ref("Task") },
              {
                type: "object",
                required: ["items", "page", "pageSize", "hasMore"],
                properties: {
                  items: { type: "array", items: ref("Task") },
                  page: { type: "integer" },
                  pageSize: { type: "integer" },
                  hasMore: { type: "boolean" },
                },
              },
            ],
          }),
          "400": errorResponse(
            "Contexto, status, data ou paginação inválidos ou falha ao carregar as tarefas.",
          ),
        },
      },
      post: {
        operationId: "createTask",
        tags: ["Tarefas"],
        summary: "Cadastra uma tarefa",
        requestBody: {
          required: true,
          content: jsonContent(ref("TaskCreate")),
        },
        responses: {
          "201": success("Tarefa criada.", ref("Task")),
          "400": errorResponse(
            "Corpo, tipo, assunto, data ou contexto inválido; descrição longa demais ou registro do contexto não encontrado.",
          ),
        },
      },
    },
    "/api/tasks/{id}": {
      parameters: [idParameter],
      get: {
        operationId: "getTask",
        tags: ["Tarefas"],
        summary: "Consulta uma tarefa",
        responses: {
          "200": success("Tarefa encontrada.", ref("Task")),
          "400": errorResponse("Falha ao carregar a tarefa."),
          "404": errorResponse("Tarefa não encontrada."),
        },
      },
      put: {
        operationId: "replaceTask",
        tags: ["Tarefas"],
        summary: "Substitui os campos editáveis de uma tarefa",
        description:
          "Substitui tipo, assunto, descrição, responsável, duração e agendamento de tarefa não finalizada. O contexto é preservado e campos opcionais omitidos são limpos.",
        requestBody: {
          required: true,
          content: jsonContent(ref("TaskUpdate")),
        },
        responses: {
          "200": success("Tarefa atualizada.", ref("Task")),
          "400": errorResponse(
            "Corpo, tipo, assunto, data ou duração inválidos; descrição longa demais ou falha ao atualizar.",
          ),
          "404": errorResponse("Tarefa não encontrada."),
          "409": errorResponse("Tarefa encerrada ou cancelada não pode ser alterada."),
        },
      },
      patch: {
        operationId: "updateTaskStatus",
        tags: ["Tarefas"],
        summary: "Altera o status de uma tarefa",
        description:
          "Permite encerrar (`Concluída`) ou cancelar (`Cancelada`) uma tarefa ainda agendada, inclusive atrasada. Repetir o estado final não altera a tarefa.",
        requestBody: {
          required: true,
          content: jsonContent(ref("TaskStatusUpdate")),
        },
        responses: {
          "200": success("Status da tarefa alterado.", ref("Task")),
          "400": errorResponse("Status inválido."),
          "404": errorResponse("Tarefa não encontrada."),
          "409": errorResponse("Tarefa encerrada ou cancelada não pode ser alterada."),
        },
      },
    },
    "/api/events": {
      get: {
        operationId: "listEvents",
        tags: ["Eventos"],
        summary: "Lista o histórico de eventos",
        description:
          "É obrigatório informar `company_id` ou `opportunity_id`. O limite padrão é 50.",
        parameters: [
          companyIdQueryParameter,
          {
            name: "opportunity_id",
            in: "query",
            required: false,
            description: "Filtra pelo identificador UUID da oportunidade.",
            schema: { type: "string", format: "uuid" },
          },
          eventTypeQueryParameter,
          {
            name: "limit",
            in: "query",
            required: false,
            description: "Quantidade máxima de eventos (1 a 100).",
            schema: { type: "integer", minimum: 1, maximum: 100 },
          },
        ],
        responses: {
          "200": success("Lista de eventos ativos.", {
            type: "array",
            items: ref("Event"),
          }),
          "400": errorResponse(
            "Empresa/oportunidade não informados, tipo de evento inválido ou limite inválido.",
          ),
          "503": errorResponse("Não foi possível carregar o histórico."),
        },
      },
      post: {
        operationId: "createEvent",
        tags: ["Eventos"],
        summary: "Cadastra um evento",
        description:
          "`event_type` padrão é `nota` e `occurred_at` padrão é a data atual no fuso `America/Sao_Paulo`. A data não pode ser futura.",
        requestBody: {
          required: true,
          content: jsonContent(ref("EventCreate")),
        },
        responses: {
          "201": success("Evento criado.", ref("Event")),
          "400": errorResponse(
            "Corpo inválido, campos de validação do evento inválidos ou empresa/oportunidade/contato não encontrados.",
          ),
        },
      },
    },
    "/api/events/{id}": {
      parameters: [idParameter],
      patch: {
        operationId: "updateEvent",
        tags: ["Eventos"],
        summary: "Atualiza um evento",
        description:
          "A empresa e a origem do evento não podem ser alterados. Eventos de origem também não podem trocar de oportunidade.",
        requestBody: {
          required: true,
          content: jsonContent(ref("EventUpdate")),
        },
        responses: {
          "200": success("Evento atualizado.", ref("Event")),
          "400": errorResponse(
            "Corpo inválido, alteração de empresa/origem não permitida, validação do evento falhou ou associação inválida.",
          ),
          "404": errorResponse("Evento não encontrado ou inativo."),
        },
      },
      delete: {
        operationId: "deleteEvent",
        tags: ["Eventos"],
        summary: "Exclui um evento",
        responses: {
          "204": noContent("Evento desativado (ou já estava inativo)."),
          "404": errorResponse("Evento não encontrado."),
          "409": errorResponse("Eventos de origem não podem ser excluídos."),
          "400": errorResponse("Não foi possível excluir o evento."),
        },
      },
    },
    "/api/settings": {
      get: {
        operationId: "getSettings",
        tags: ["Configurações"],
        summary: "Consulta as configurações",
        responses: {
          "200": success("Configurações atuais.", ref("Settings")),
          "500": errorResponse("Não foi possível carregar as configurações."),
        },
      },
      put: {
        operationId: "updateSettings",
        tags: ["Configurações"],
        summary: "Salva as configurações",
        requestBody: {
          required: true,
          content: jsonContent(ref("SettingsUpdate")),
        },
        responses: {
          "200": success("Configurações salvas.", ref("Settings")),
          "400": errorResponse(
            "Corpo inválido, nome do usuário ausente ou acima de 80 caracteres.",
          ),
          "500": errorResponse("Não foi possível salvar as configurações."),
        },
      },
    },
    "/api/cep": {
      get: {
        operationId: "lookupCep",
        tags: ["Consultas externas"],
        summary: "Consulta um CEP",
        description:
          "Consulta o ViaCEP e devolve o endereço normalizado. Depende de acesso à internet.",
        parameters: [
          {
            name: "cep",
            in: "query",
            required: true,
            description: "CEP com 8 dígitos, com ou sem máscara.",
            schema: { type: "string" },
          },
        ],
        responses: {
          "200": success("Endereço encontrado.", ref("CepAddress")),
          "400": errorResponse(
            "CEP não informado ou fora do formato de 8 dígitos.",
          ),
          "404": errorResponse("CEP não encontrado no ViaCEP."),
          "502": errorResponse("Não foi possível consultar o CEP no ViaCEP."),
        },
      },
    },
    "/api/company/from-site": {
      post: {
        operationId: "lookupCompanyFromSite",
        tags: ["Consultas externas"],
        summary: "Extrai dados cadastrais de um site",
        description:
          "Busca a home do site informado e extrai dados públicos de empresa. Endereços privados ou bloqueados são recusados.",
        requestBody: {
          required: true,
          content: jsonContent(ref("SiteLookupRequest")),
        },
        responses: {
          "200": success(
            "Dados cadastrais encontrados.",
            ref("CompanyProfile"),
          ),
          "400": errorResponse(
            "Site não informado, inválido ou endereço bloqueado.",
          ),
          "404": errorResponse("Nenhum dado cadastral encontrado no site."),
          "502": errorResponse("Não foi possível acessar o site informado."),
        },
      },
    },
    "/api/logo": {
      post: {
        operationId: "uploadLogo",
        tags: ["Logos"],
        summary: "Envia um logo",
        description:
          "Aceita PNG, JPG ou WebP com até 2 MB. O arquivo é salvo e o caminho público é devolvido.",
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: {
                type: "object",
                required: ["file"],
                properties: {
                  file: {
                    type: "string",
                    format: "binary",
                    description: "Imagem PNG, JPG ou WebP com até 2 MB.",
                  },
                },
              },
            },
          },
        },
        responses: {
          "200": success("Logo salvo.", ref("LogoUploadResponse")),
          "400": errorResponse(
            "Arquivo não enviado, formato não permitido ou imagem acima de 2 MB.",
          ),
          "500": errorResponse(
            "Não foi possível salvar a imagem na pasta de assets.",
          ),
        },
      },
    },
    "/api/logo/{name}": {
      parameters: [logoNameParameter],
      get: {
        operationId: "getLogo",
        tags: ["Logos"],
        summary: "Lê um logo salvo",
        responses: {
          "200": {
            description: "Conteúdo binário da imagem.",
            content: {
              "image/png": { schema: { type: "string", format: "binary" } },
              "image/jpeg": { schema: { type: "string", format: "binary" } },
              "image/webp": { schema: { type: "string", format: "binary" } },
            },
          },
          "404": {
            description:
              "Nome fora do padrão permitido ou arquivo não encontrado (corpo vazio).",
          },
        },
      },
    },
    "/api/logo/from-site": {
      post: {
        operationId: "importLogoFromSite",
        tags: ["Logos"],
        summary: "Busca o logo de um site",
        description:
          "Tenta baixar ícones do site informado e salva o primeiro compatível. Endereços privados ou bloqueados são recusados.",
        requestBody: {
          required: true,
          content: jsonContent(ref("SiteLookupRequest")),
        },
        responses: {
          "200": success("Logo encontrado e salvo.", ref("LogoUploadResponse")),
          "400": errorResponse(
            "Site não informado, inválido ou endereço bloqueado.",
          ),
          "404": errorResponse("Nenhum logo encontrado no site."),
          "413": errorResponse("O logo encontrado excede 2 MB."),
          "415": errorResponse(
            "O logo encontrado não está em PNG, JPG ou WebP.",
          ),
          "500": errorResponse(
            "Não foi possível salvar a imagem na pasta de assets.",
          ),
          "502": errorResponse("Não foi possível acessar o site informado."),
        },
      },
    },
  },
  components: {
    schemas: {
      ErrorResponse: {
        type: "object",
        description: "Erro padronizado das rotas da API.",
        required: ["error"],
        properties: {
          error: {
            type: "string",
            description: "Mensagem de erro em português, pronta para exibição.",
          },
        },
      },
      CompanyOption: {
        type: "object",
        description: "Opção resumida de empresa usada em seletores.",
        required: ["id", "company_name", "is_active"],
        properties: {
          id: { type: "string", format: "uuid" },
          company_name: { type: "string" },
          trade_name: nullableString("Nome fantasia."),
          is_active: { type: "boolean" },
        },
      },
      CompanySummary: {
        type: "object",
        description: "Campos da listagem; contato é o principal ativo ou, na ausência dele, o primeiro ativo por criação e id.",
        required: ["id", "company_name", "is_active", "contact_name", "contact_email", "last_contact_at"],
        properties: {
          id: { type: "string", format: "uuid" },
          company_name: { type: "string" },
          trade_name: nullableString("Nome fantasia."),
          industry: nullableString("Segmento."),
          phone: nullableString("Telefone da empresa."),
          email: nullableString("E-mail da empresa."),
          logo_path: nullableString("Caminho do logo."),
          is_active: { type: "boolean" },
          contact_name: nullableString("Nome do contato exibido."),
          contact_email: nullableString("E-mail do contato exibido."),
          last_contact_at: nullableString("Data da última interação ativa."),
        },
      },
      CompanySummaryPage: {
        type: "object",
        description: "Página de empresas em ordem decrescente de criação e ID; `hasMore` é calculado sem contagem total.",
        required: ["items", "page", "pageSize", "hasMore"],
        properties: {
          items: { type: "array", items: ref("CompanySummary") },
          page: { type: "integer", minimum: 1 },
          pageSize: { type: "integer", enum: [25, 50, 100] },
          hasMore: { type: "boolean" },
        },
      },
      OpportunitySummary: {
        type: "object",
        description: "Projeção de listagem; não inclui notas ou outros campos exclusivos da edição.",
        required: ["id", "name", "company_id", "contact_id", "company_name", "contact_name", "status", "value", "currency", "opened_at", "expected_close_at"],
        properties: {
          id: { type: "string", format: "uuid" },
          name: { type: "string" },
          company_id: { type: "string", format: "uuid" },
          contact_id: { type: "string", format: "uuid" },
          company_name: { type: "string" },
          contact_name: { type: "string" },
          status: { type: "string", enum: statuses },
          value: nullableString("Valor decimal canônico."),
          currency: { type: "string", enum: currencies },
          opened_at: { type: "string", format: "date" },
          expected_close_at: nullableString("Data civil prevista para fechamento."),
          service_type: nullableString("Tipo de serviço."),
          technology: nullableString("Tecnologia."),
        },
      },
      OpportunitySummaryPage: {
        type: "object",
        description: "Página sem total exato; `hasMore` é obtido com uma linha adicional.",
        required: ["items", "page", "pageSize", "hasMore"],
        properties: {
          items: { type: "array", items: ref("OpportunitySummary") },
          page: { type: "integer", minimum: 1 },
          pageSize: { type: "integer", enum: [25, 50, 100] },
          hasMore: { type: "boolean" },
        },
      },
      CompanyContactOption: {
        type: "object",
        description: "Empresa para seleção de oportunidade, incluindo inativas para preservar edição. Contatos inativos não são retornados.",
        required: ["id", "company_name", "is_active", "contacts"],
        properties: {
          id: { type: "string", format: "uuid" },
          company_name: { type: "string" },
          is_active: { type: "boolean" },
          contacts: {
            type: "array",
            items: {
              type: "object",
              required: ["id", "full_name"],
              properties: {
                id: { type: "string", format: "uuid" },
                full_name: { type: "string" },
              },
            },
          },
        },
      },
      CompanyContact: {
        type: "object",
        description: "Contato embutido na resposta de uma empresa.",
        required: ["id", "full_name", "is_primary", "is_active"],
        properties: {
          id: { type: "string", format: "uuid" },
          company_id: { type: "string", format: "uuid" },
          full_name: { type: "string" },
          job_title: nullableString("Cargo."),
          email: nullableString("E-mail do contato."),
          phone: nullableString("Telefone fixo."),
          mobile: nullableString("Celular."),
          birthday: {
            type: ["string", "null"],
            format: "date",
            description:
              "Data civil de aniversário (`YYYY-MM-DD`), sem hora nem fuso.",
          },
          linkedin_url: nullableString("URL do perfil no LinkedIn."),
          notes: nullableString("Observações."),
          is_primary: {
            type: "boolean",
            description:
              "Indica contato principal. Não há exclusividade garantida pelo schema.",
          },
          is_active: { type: "boolean" },
          created_at: {
            type: "string",
            format: "date-time",
            description: "Instante de criação em ISO-8601 UTC.",
          },
          updated_at: {
            type: "string",
            format: "date-time",
            description: "Instante da última atualização em ISO-8601 UTC.",
          },
        },
      },
      Company: {
        type: "object",
        description: "Empresa empresa do CRM.",
        required: [
          "id",
          "company_name",
          "is_active",
          "created_at",
          "updated_at",
        ],
        properties: {
          id: { type: "string", format: "uuid" },
          company_name: { type: "string" },
          trade_name: nullableString("Nome fantasia."),
          tax_id: nullableString("CNPJ ou documento fiscal."),
          industry: nullableString("Segmento/indústria."),
          website: nullableString("Site da empresa."),
          phone: nullableString("Telefone."),
          email: nullableString("E-mail."),
          postal_code: nullableString("CEP."),
          street: nullableString("Logradouro."),
          street_number: nullableString("Número."),
          complement: nullableString("Complemento."),
          city: nullableString("Cidade."),
          state: nullableString("UF ou estado."),
          country: {
            type: ["string", "null"],
            description: "País.",
          },
          notes: nullableString("Observações."),
          logo_path: nullableString(
            "Caminho público do logo, como `/api/logo/<arquivo>`.",
          ),
          is_active: { type: "boolean" },
          created_at: {
            type: "string",
            format: "date-time",
            description: "Instante de criação em ISO-8601 UTC.",
          },
          updated_at: {
            type: "string",
            format: "date-time",
            description: "Instante da última atualização em ISO-8601 UTC.",
          },
          contacts: {
            type: "array",
            description:
              "Contatos ativos; presente nas respostas de listagem e consulta de empresa.",
            items: ref("CompanyContact"),
          },
        },
      },
      CompanyContactInput: {
        type: "object",
        description:
          "Contato enviado junto da empresa. Sem `id`, é criado; com `id` existente, é atualizado.",
        properties: {
          id: { type: "string", format: "uuid" },
          full_name: { type: "string" },
          job_title: nullableString("Cargo."),
          email: nullableString("E-mail."),
          phone: nullableString("Telefone."),
          mobile: nullableString("Celular."),
          birthday: {
            type: ["string", "null"],
            format: "date",
            description: "Data civil de aniversário (`YYYY-MM-DD`).",
          },
          linkedin_url: nullableString("URL do perfil no LinkedIn."),
          notes: nullableString("Observações."),
          is_primary: { type: "boolean" },
        },
      },
      LeadFields: {
        type: "object",
        description: "Campos editáveis do lead.",
        properties: {
          company_name: { type: "string" },
          trade_name: { type: "string" },
          tax_id: { type: "string", description: "CNPJ com ou sem máscara." },
          industry_id: { type: "string" },
          segment_id: { type: "string" },
          revenue_band: {
            type: "string",
            enum: [
              "Até R$ 10 milhões",
              "R$ 10 milhões a R$ 50 milhões",
              "R$ 50 milhões a R$ 100 milhões",
              "R$ 100 milhões a R$ 500 milhões",
              "R$ 500 milhões a R$ 1 bilhão",
              "Acima de R$ 1 bilhão",
            ],
          },
          employee_band: {
            type: "string",
            enum: ["1-50", "51-200", "201-500", "501-1.000", "+1.001"],
          },
          street: { type: "string" },
          street_number: { type: "string" },
          complement: nullableString(),
          neighborhood: { type: "string" },
          city_id: { type: "string" },
          state: { type: "string", description: "Sigla da UF." },
          postal_code: {
            type: "string",
            description: "CEP com ou sem máscara.",
          },
          country_id: { type: "string" },
          website: nullableString(),
          description: nullableString(),
          lead_source_id: { type: "string" },
          lead_source_other: nullableString(
            "Obrigatório quando a origem é a opção Outro.",
          ),
          contact_first_name: nullableString(),
          contact_last_name: nullableString(),
          contact_email: nullableString("Validado apenas por formato."),
          contact_phone: nullableString(),
          contact_job_title_id: nullableString(),
          contact_same_address: {
            type: ["integer", "boolean"],
            description: "1/true quando o endereço do contato é o da empresa.",
          },
          contact_street: nullableString(),
          contact_street_number: nullableString(),
          contact_complement: nullableString(),
          contact_neighborhood: nullableString(),
          contact_city_id: nullableString(),
          contact_state: nullableString(),
          contact_postal_code: nullableString(),
          contact_country_id: nullableString(),
          desired_solution: nullableString(),
          identified_pain: nullableString(),
          priority: {
            type: ["string", "null"],
            enum: [null, "Baixa", "Média", "Alta", "Urgente"],
          },
          expected_timeframe: {
            type: ["string", "null"],
            enum: [
              null,
              "Imediato",
              "3 meses",
              "6 meses",
              "12 meses",
              "Sem Previsão",
            ],
          },
          budget: decimalInput("Budget em BRL."),
          bant_budget: {
            type: ["string", "null"],
            enum: [null, "Sim", "Não", "Em Definição"],
          },
          bant_authority: {
            type: ["string", "null"],
            enum: [null, "Sim", "Influenciador", "Usuário", "Compras", "Outro"],
          },
          bant_authority_other: nullableString(
            "Obrigatório quando o decisor é Outro.",
          ),
          bant_need: {
            type: ["string", "null"],
            enum: [null, "Sim", "Parcial", "Não"],
          },
          bant_timing: {
            type: ["string", "null"],
            enum: [null, "Curto", "Médio", "Longo"],
          },
          contact_history: nullableString(),
          communication_type: {
            type: ["string", "null"],
            enum: [
              null,
              "Ligação",
              "E-mail",
              "WhatsApp",
              "Reunião",
              "Demonstração",
            ],
          },
          next_interaction_date: nullableString("Data civil YYYY-MM-DD."),
          next_interaction_time: nullableString("Hora HH:MM."),
        },
      },
      LeadInput: {
        allOf: [
          ref("LeadFields"),
          {
            type: "object",
            required: [
              "company_name",
              "trade_name",
              "tax_id",
              "industry_id",
              "segment_id",
              "revenue_band",
              "employee_band",
              "street",
              "street_number",
              "neighborhood",
              "city_id",
              "state",
              "postal_code",
              "country_id",
              "lead_source_id",
            ],
          },
        ],
      },
      LeadUpdateInput: {
        allOf: [
          ref("LeadFields"),
          {
            type: "object",
            properties: {
              status: { type: "string", enum: LEAD_STATUSES },
              disqualification_reason: {
                type: ["string", "null"],
                enum: [null, ...LEAD_DISQUALIFICATION_REASONS],
                description:
                  "Obrigatório em Desqualificado e proibido nos demais status.",
              },
            },
          },
        ],
      },
      LeadCreated: {
        type: "object",
        required: ["id"],
        properties: { id: { type: "string", format: "uuid" } },
      },
      LeadListItem: {
        type: "object",
        description:
          "Resumo do Lead para Grid/Kanban. Não infere último contato a partir de agendamentos ou auditoria.",
        properties: {
          id: { type: "string", format: "uuid" },
          company_name: { type: "string" },
          trade_name: { type: "string" },
          tax_id: { type: "string" },
          contact_first_name: nullableString(),
          contact_last_name: nullableString(),
          contact_phone: nullableString(),
          contact_email: nullableString(),
          status: { type: "string", enum: LEAD_STATUSES },
          lead_source: nullableString(),
          industry: nullableString(),
          segment: nullableString(),
          city: nullableString(),
          country: nullableString(),
          updated_at: { type: "string", format: "date-time" },
          next_activity_at: nullableString(
            "Menor instante scheduled_at entre tarefas Agendada do contexto lead, incluindo atrasadas; null se ausente. Comunicação não é fallback.",
          ),
          meeting_at: nullableString(
            "Menor instante scheduled_at entre tarefas Agendada Reunião ou compromisso do contexto lead; null se ausente.",
          ),
        },
      },
      LeadGridItem: {
        type: "object",
        description:
          "Resumo compacto do lead na Grid paginada, sem dados de agenda ou campos de cadastro.",
        required: ["id", "company_name", "trade_name", "status", "updated_at"],
        properties: {
          id: { type: "string", format: "uuid" },
          company_name: { type: "string" },
          trade_name: { type: "string" },
          contact_first_name: nullableString(),
          contact_last_name: nullableString(),
          contact_email: nullableString(),
          status: { type: "string", enum: LEAD_STATUSES },
          lead_source: nullableString(),
          updated_at: { type: "string", format: "date-time" },
        },
      },
      Lead: {
        type: "object",
        description: "Lead com todos os campos persistidos.",
        properties: {
          id: { type: "string", format: "uuid" },
          company_name: { type: "string" },
          trade_name: { type: "string" },
          tax_id: { type: "string" },
          industry_id: { type: "string" },
          segment_id: { type: "string" },
          revenue_band: { type: "string" },
          employee_band: { type: "string" },
          street: { type: "string" },
          street_number: { type: "string" },
          complement: nullableString(),
          neighborhood: { type: "string" },
          city_id: { type: "string" },
          state: { type: "string" },
          postal_code: { type: "string" },
          country_id: { type: "string" },
          website: nullableString(),
          description: nullableString(),
          lead_source_id: { type: "string" },
          lead_source_other: nullableString(),
          contact_first_name: nullableString(),
          contact_last_name: nullableString(),
          contact_email: nullableString(),
          contact_phone: nullableString(),
          contact_job_title_id: nullableString(),
          contact_same_address: { type: "integer", enum: [0, 1] },
          contact_street: nullableString(),
          contact_street_number: nullableString(),
          contact_complement: nullableString(),
          contact_neighborhood: nullableString(),
          contact_city_id: nullableString(),
          contact_state: nullableString(),
          contact_postal_code: nullableString(),
          contact_country_id: nullableString(),
          desired_solution: nullableString(),
          identified_pain: nullableString(),
          priority: nullableString(),
          expected_timeframe: nullableString(),
          budget: decimalInput("Budget em BRL, em texto decimal canônico."),
          bant_budget: nullableString(),
          bant_authority: nullableString(),
          bant_authority_other: nullableString(),
          bant_need: nullableString(),
          bant_timing: nullableString(),
          contact_history: nullableString(),
          communication_type: nullableString(),
          next_interaction_date: nullableString(),
          next_interaction_time: nullableString(),
          status: { type: "string", enum: LEAD_STATUSES },
          disqualification_reason: nullableString(),
          opportunity_id: nullableString("Preenchido só após a conversão."),
          converted_at: nullableString("Instante ISO-8601 em UTC."),
          is_active: { type: "integer", enum: [0, 1] },
          created_at: { type: "string" },
          updated_at: { type: "string" },
        },
      },
      LeadConversionInput: {
        type: "object",
        required: ["name"],
        properties: {
          name: { type: "string", description: "Nome da oportunidade." },
          value: decimalInput("Valor da oportunidade."),
          currency: { type: "string", enum: currencies },
          technology: nullableString(),
          service_type: nullableString(),
          resources: nullableString(),
          budget: decimalInput("Se ausente, herda o budget do lead."),
          budget_currency: {
            type: ["string", "null"],
            enum: [null, ...currencies],
          },
          notes: nullableString("Se ausente, herda o histórico do contato."),
          customer_need: nullableString(
            "Se ausente, herda a dor identificada.",
          ),
          offered_solution: nullableString(
            "Se ausente, herda a solução desejada.",
          ),
          project_hours: decimalInput("Horas de projeto."),
          opened_at: nullableString("Data civil YYYY-MM-DD."),
          expected_close_at: nullableString("Data civil YYYY-MM-DD."),
          status: { type: "string", enum: statuses },
          loss_reason: {
            type: ["string", "null"],
            enum: [null, ...lossReasons],
          },
        },
      },
      LeadConversionResult: {
        type: "object",
        required: ["company_id", "contact_id", "opportunity_id"],
        properties: {
          company_id: { type: "string", format: "uuid" },
          contact_id: { type: "string", format: "uuid" },
          opportunity_id: { type: "string", format: "uuid" },
        },
      },
      LeadStatusHistoryEntry: {
        type: "object",
        required: [
          "id",
          "lead_id",
          "from_status",
          "to_status",
          "changed_at",
          "event_order",
          "disqualification_reason_snapshot",
        ],
        properties: {
          id: { type: "string", format: "uuid" },
          lead_id: { type: "string", format: "uuid" },
          from_status: {
            type: ["string", "null"],
            enum: [null, ...LEAD_STATUSES],
          },
          to_status: { type: "string", enum: LEAD_STATUSES },
          changed_at: { type: "string", format: "date-time" },
          event_order: { type: "integer", minimum: 1 },
          disqualification_reason_snapshot: {
            type: ["string", "null"],
            enum: [null, ...LEAD_DISQUALIFICATION_REASONS],
          },
        },
      },
      LeadReference: {
        type: "object",
        required: ["id", "name"],
        properties: {
          id: { type: "string" },
          name: { type: "string" },
        },
      },
      LeadReferenceInput: {
        type: "object",
        required: ["type", "name"],
        properties: {
          type: {
            type: "string",
            enum: [
              "industries",
              "segments",
              "cities",
              "countries",
              "job_titles",
              "lead_sources",
            ],
          },
          name: { type: "string", description: "Até 80 caracteres." },
        },
      },
      LeadReferences: {
        type: "object",
        properties: {
          industries: { type: "array", items: ref("LeadReference") },
          segments: { type: "array", items: ref("LeadReference") },
          cities: { type: "array", items: ref("LeadReference") },
          countries: { type: "array", items: ref("LeadReference") },
          job_titles: { type: "array", items: ref("LeadReference") },
          lead_sources: { type: "array", items: ref("LeadReference") },
        },
      },
      CompanyInput: {
        type: "object",
        description:
          "Dados de criação/atualização de empresa. Em atualizações, os contatos ativos omitidos são desativados.",
        required: ["company_name"],
        properties: {
          company_name: { type: "string", description: "Nome da empresa." },
          trade_name: nullableString("Nome fantasia."),
          tax_id: nullableString("CNPJ ou documento fiscal."),
          industry: nullableString("Segmento/indústria."),
          website: nullableString("Site da empresa."),
          phone: nullableString("Telefone."),
          email: nullableString("E-mail."),
          postal_code: nullableString("CEP."),
          street: nullableString("Logradouro."),
          street_number: nullableString("Número."),
          complement: nullableString("Complemento."),
          city: nullableString("Cidade."),
          state: nullableString("UF ou estado."),
          country: nullableString("País; padrão `Brasil` quando omitido."),
          notes: nullableString("Observações."),
          logo_path: nullableString("Caminho público do logo."),
          contacts: {
            type: "array",
            items: ref("CompanyContactInput"),
          },
        },
      },
      ContactListItem: {
        type: "object",
        description: "Resumo da Grid paginada, de empresa ou lead (um dos vínculos é nulo).",
        required: ["id", "full_name", "company_name", "is_primary", "is_active", "updated_at", "company_id", "lead_id"],
        properties: {
          id: { type: "string", format: "uuid" },
          full_name: { type: "string" },
          job_title: nullableString(),
          email: nullableString(),
          phone: nullableString(),
          mobile: nullableString(),
          linkedin_url: nullableString(),
          is_primary: { type: "boolean" },
          is_active: { type: "boolean" },
          updated_at: { type: "string", format: "date-time" },
          company_id: nullableString(),
          lead_id: nullableString(),
          company_name: { type: "string" },
          trade_name: nullableString(),
          industry: nullableString(),
          logo_path: nullableString(),
        },
      },
      Contact: {
        type: "object",
        description: "Contato vinculado a uma empresa.",
        required: ["id", "company_id", "full_name", "is_primary", "is_active"],
        properties: {
          id: { type: "string", format: "uuid" },
          company_id: { type: "string", format: "uuid" },
          full_name: { type: "string" },
          job_title: nullableString("Cargo."),
          email: nullableString("E-mail."),
          phone: nullableString("Telefone fixo."),
          mobile: nullableString("Celular."),
          birthday: {
            type: ["string", "null"],
            format: "date",
            description:
              "Data civil de aniversário (`YYYY-MM-DD`), sem hora nem fuso.",
          },
          linkedin_url: nullableString("URL do perfil no LinkedIn."),
          notes: nullableString("Observações."),
          is_primary: {
            type: "boolean",
            description:
              "Indica contato principal. Não há exclusividade garantida pelo schema.",
          },
          is_active: { type: "boolean" },
          company_name: nullableString(
            "Nome da empresa; presente nas respostas de consulta/listagem.",
          ),
          trade_name: nullableString("Nome fantasia da empresa."),
          industry: nullableString("Segmento/indústria da empresa."),
          logo_path: nullableString(
            "Caminho público do logo da empresa; presente na listagem.",
          ),
          created_at: {
            type: "string",
            format: "date-time",
            description: "Instante de criação em ISO-8601 UTC.",
          },
          updated_at: {
            type: "string",
            format: "date-time",
            description: "Instante da última atualização em ISO-8601 UTC.",
          },
        },
      },
      ContactCreate: {
        type: "object",
        required: ["full_name", "company_id"],
        properties: {
          full_name: { type: "string", description: "Nome do contato." },
          company_id: { type: "string", format: "uuid" },
          job_title: nullableString("Cargo."),
          email: nullableString("E-mail."),
          phone: nullableString("Telefone fixo."),
          mobile: nullableString("Celular."),
          birthday: {
            type: ["string", "null"],
            format: "date",
            description: "Data civil de aniversário (`YYYY-MM-DD`).",
          },
          linkedin_url: nullableString("URL do perfil no LinkedIn."),
          notes: nullableString("Observações."),
          is_primary: { type: "boolean" },
        },
      },
      ContactUpdate: {
        type: "object",
        description:
          "Dados de atualização do contato. O vínculo com a empresa não é alterado.",
        required: ["full_name"],
        properties: {
          full_name: { type: "string", description: "Nome do contato." },
          job_title: nullableString("Cargo."),
          email: nullableString("E-mail."),
          phone: nullableString("Telefone fixo."),
          mobile: nullableString("Celular."),
          birthday: {
            type: ["string", "null"],
            format: "date",
            description: "Data civil de aniversário (`YYYY-MM-DD`).",
          },
          linkedin_url: nullableString("URL do perfil no LinkedIn."),
          notes: nullableString("Observações."),
          is_primary: { type: "boolean" },
        },
      },
      ContactStatusUpdate: {
        type: "object",
        required: ["is_active"],
        properties: {
          is_active: {
            type: "boolean",
            description: "`true` reativa o contato; `false` o desativa.",
          },
        },
      },
      ContactImportItem: {
        type: "object",
        required: ["rowId", "companyId", "fullName"],
        properties: {
          rowId: {
            type: "number",
            description: "Identificador da linha no arquivo de origem.",
          },
          companyId: { type: "string", description: "UUID da empresa." },
          fullName: {
            type: "string",
            description: "Nome do contato; até 200 caracteres após trim.",
          },
          jobTitle: nullableString("Cargo; até 200 caracteres."),
          email: nullableString("E-mail válido."),
          linkedinUrl: nullableString("URL de perfil válido do LinkedIn."),
        },
      },
      ContactImportRequest: {
        type: "object",
        required: ["items"],
        properties: {
          dryRun: {
            type: "boolean",
            description:
              "Quando `true`, apenas planeja a importação sem gravar contatos.",
          },
          items: {
            type: "array",
            minItems: 1,
            maxItems: 1000,
            items: ref("ContactImportItem"),
          },
        },
      },
      ContactImportOutcome: {
        type: "object",
        required: ["rowId", "status"],
        properties: {
          rowId: { type: "number" },
          status: {
            type: "string",
            enum: [
              "imported",
              "would_import",
              "duplicate",
              "duplicate_in_batch",
              "invalid_client",
              "invalid_name",
            ],
          },
          contactId: {
            type: "string",
            format: "uuid",
            description: "Presente quando o contato foi importado.",
          },
          existingContactId: {
            type: "string",
            format: "uuid",
            description: "Presente quando o item é duplicado.",
          },
        },
      },
      ContactImportResponse: {
        type: "object",
        required: ["dryRun", "counts", "items"],
        properties: {
          dryRun: { type: "boolean" },
          counts: {
            type: "object",
            required: ["received", "imported", "wouldImport", "skipped"],
            properties: {
              received: { type: "integer" },
              imported: { type: "integer" },
              wouldImport: { type: "integer" },
              skipped: { type: "integer" },
            },
          },
          items: {
            type: "array",
            items: ref("ContactImportOutcome"),
          },
        },
      },
      Opportunity: {
        type: "object",
        description:
          "Oportunidade comercial vinculada a uma empresa e contato.",
        required: [
          "id",
          "name",
          "company_id",
          "contact_id",
          "currency",
          "status",
          "opened_at",
          "created_at",
          "updated_at",
        ],
        properties: {
          id: { type: "string", format: "uuid" },
          name: { type: "string" },
          company_id: { type: "string", format: "uuid" },
          contact_id: {
            type: "string",
            format: "uuid",
            description: "Contato do mesma empresa da oportunidade.",
          },
          technology: nullableString("Tecnologia."),
          value: nullableString(
            'Valor em decimal canônico (ex.: `"1234.56"`), não negativo.',
          ),
          currency: {
            type: "string",
            enum: currencies,
            description: "Moeda do valor.",
          },
          service_type: nullableString("Tipo de serviço."),
          resources: nullableString("Recursos."),
          budget: nullableString(
            'Budget em decimal canônico (ex.: `"1234.56"`), não negativo.',
          ),
          budget_currency: {
            anyOf: [{ type: "string", enum: currencies }, { type: "null" }],
            description: "Moeda do budget.",
          },
          notes: nullableString("Observações."),
          customer_need: nullableString("Necessidade da empresa."),
          offered_solution: nullableString("Solução oferecida."),
          project_hours: nullableString(
            "Horas de projeto em decimal canônico, não negativo.",
          ),
          opened_at: {
            type: "string",
            format: "date",
            description:
              "Data civil de abertura (`YYYY-MM-DD`), sem hora nem fuso.",
          },
          expected_close_at: {
            type: ["string", "null"],
            format: "date",
            description: "Data civil prevista de fechamento (`YYYY-MM-DD`).",
          },
          status: { type: "string", enum: statuses },
          loss_reason: {
            anyOf: [{ type: "string", enum: lossReasons }, { type: "null" }],
            description:
              "Obrigatório somente quando o status é `Perdida`; nulo nos demais.",
          },
          created_at: {
            type: "string",
            format: "date-time",
            description: "Instante de criação em ISO-8601 UTC.",
          },
          updated_at: {
            type: "string",
            format: "date-time",
            description: "Instante da última atualização em ISO-8601 UTC.",
          },
          company_name: nullableString(
            "Nome da empresa; presente nas respostas de consulta/listagem.",
          ),
          contact_name: nullableString("Nome do contato."),
          contact_email: nullableString("E-mail do contato."),
          contact_phone: nullableString("Telefone do contato."),
        },
      },
      OpportunityCreate: {
        type: "object",
        required: ["name", "company_id", "contact_id"],
        properties: {
          name: { type: "string" },
          company_id: { type: "string", format: "uuid" },
          contact_id: { type: "string", format: "uuid" },
          technology: nullableString("Tecnologia."),
          value: decimalInput(
            "Valor não negativo; aceita string decimal ou número.",
          ),
          currency: {
            type: "string",
            enum: currencies,
            default: "BRL",
          },
          service_type: nullableString("Tipo de serviço."),
          resources: nullableString("Recursos."),
          budget: decimalInput(
            "Budget não negativo; aceita string decimal ou número.",
          ),
          budget_currency: {
            anyOf: [{ type: "string", enum: currencies }, { type: "null" }],
          },
          notes: nullableString("Observações."),
          customer_need: nullableString("Necessidade da empresa."),
          offered_solution: nullableString("Solução oferecida."),
          project_hours: decimalInput(
            "Horas de projeto não negativas; aceita string decimal ou número.",
          ),
          opened_at: {
            type: "string",
            format: "date",
            description:
              "Data civil de abertura (`YYYY-MM-DD`); padrão é a data atual.",
          },
          expected_close_at: {
            type: ["string", "null"],
            format: "date",
          },
          status: {
            type: "string",
            enum: statuses,
            default: "Em andamento",
          },
          loss_reason: {
            anyOf: [{ type: "string", enum: lossReasons }, { type: "null" }],
            description: "Obrigatório apenas quando `status` é `Perdida`.",
          },
        },
      },
      OpportunityUpdate: {
        type: "object",
        description:
          "Atualização completa da oportunidade. Status e moeda são obrigatórios nesta rota.",
        required: ["name", "company_id", "contact_id", "status", "currency"],
        properties: {
          name: { type: "string" },
          company_id: { type: "string", format: "uuid" },
          contact_id: { type: "string", format: "uuid" },
          technology: nullableString("Tecnologia."),
          value: decimalInput(
            "Valor não negativo; aceita string decimal ou número.",
          ),
          currency: { type: "string", enum: currencies },
          service_type: nullableString("Tipo de serviço."),
          resources: nullableString("Recursos."),
          budget: decimalInput(
            "Budget não negativo; aceita string decimal ou número.",
          ),
          budget_currency: {
            anyOf: [{ type: "string", enum: currencies }, { type: "null" }],
          },
          notes: nullableString("Observações."),
          customer_need: nullableString("Necessidade da empresa."),
          offered_solution: nullableString("Solução oferecida."),
          project_hours: decimalInput(
            "Horas de projeto não negativas; aceita string decimal ou número.",
          ),
          opened_at: {
            type: "string",
            format: "date",
            description: "Data civil de abertura (`YYYY-MM-DD`).",
          },
          expected_close_at: {
            type: ["string", "null"],
            format: "date",
          },
          status: { type: "string", enum: statuses },
          loss_reason: {
            anyOf: [{ type: "string", enum: lossReasons }, { type: "null" }],
            description: "Obrigatório apenas quando `status` é `Perdida`.",
          },
        },
      },
      OpportunityStatusUpdate: {
        type: "object",
        required: ["status"],
        properties: {
          status: { type: "string", enum: statuses },
          loss_reason: {
            anyOf: [{ type: "string", enum: lossReasons }, { type: "null" }],
            description:
              "Obrigatório quando `status` é `Perdida` e proibido nos demais.",
          },
        },
      },
      Task: {
        type: "object",
        description:
          "Tarefa de acompanhamento vinculada a um contexto de empresa, contato, oportunidade ou lead.",
        required: [
          "id",
          "contact_type",
          "subject",
          "scheduled_at",
          "status",
          "context",
        ],
        properties: {
          id: { type: "string", format: "uuid" },
          contact_type: { type: "string", enum: taskStoredContactTypes },
          subject: {
            type: "string",
            description: "Assunto, até 200 caracteres.",
          },
          description: nullableString("Descrição, até 5000 caracteres."),
          responsible: { ...nullableString("Responsável em texto livre."), maxLength: 200 },
          scheduled_at: {
            type: "string",
            format: "date-time",
            description:
              "Instante agendado em ISO-8601; persistido em UTC e exibido em `America/Sao_Paulo`.",
          },
          duration_minutes: {
            type: ["integer", "null"],
            minimum: 1,
            description:
              "Duração estimada da atividade em minutos; opcional e nunca negativa.",
          },
          status: { type: "string", enum: taskStatuses },
          status_changed_at: {
            type: ["string", "null"],
            format: "date-time",
            description: "Instante UTC da transição ao status atual; nulo para tarefas antigas sem data de transição conhecida.",
          },
          display_status: {
            type: "string",
            enum: taskDisplayStatuses,
            description:
              "Status exibido: `Atrasada` quando uma tarefa `Agendada` já venceu. Nunca é persistido.",
          },
          context: ref("TaskContext"),
          context_name: nullableString(
            "Nome do contexto da tarefa (empresa, contato, oportunidade ou lead).",
          ),
          related_contact_id: {
            type: ["string", "null"],
            format: "uuid",
            description:
              "Contato relacionado opcional; presente apenas em contexto de empresa.",
          },
          company_id: {
            type: ["string", "null"],
            format: "uuid",
            description:
              "Identificador legado da empresa; presente quando disponível.",
          },
          contact_id: {
            type: ["string", "null"],
            format: "uuid",
            description:
              "Identificador legado do contato relacionado; presente quando disponível.",
          },
          company_name: nullableString(
            "Nome da empresa; presente nas respostas de listagem.",
          ),
          contact_name: nullableString(
            "Nome do contato; presente na listagem.",
          ),
          contact_description: nullableString("Descrição do contato vinculado, quando disponível."),
          created_at: {
            type: "string",
            format: "date-time",
            description:
              "Instante de criação em ISO-8601 UTC; presente na criação.",
          },
          updated_at: {
            type: "string",
            format: "date-time",
            description:
              "Instante da última atualização em ISO-8601 UTC; presente na criação.",
          },
        },
      },
      TaskContext: {
        oneOf: [
          {
            type: "object",
            required: ["type", "id"],
            properties: {
              type: { type: "string", enum: ["company"] },
              id: { type: "string", format: "uuid" },
            },
            additionalProperties: false,
          },
          {
            type: "object",
            required: ["type", "id"],
            properties: {
              type: { type: "string", enum: ["contact"] },
              id: { type: "string", format: "uuid" },
            },
            additionalProperties: false,
          },
          {
            type: "object",
            required: ["type", "id"],
            properties: {
              type: { type: "string", enum: ["opportunity"] },
              id: { type: "string", format: "uuid" },
            },
            additionalProperties: false,
          },
          {
            type: "object",
            required: ["type", "id"],
            properties: {
              type: { type: "string", enum: ["lead"] },
              id: { type: "string", format: "uuid" },
            },
            additionalProperties: false,
          },
        ],
        description: "Contexto discriminado da tarefa.",
      },
      TaskCreate: {
        type: "object",
        required: ["contact_type", "subject", "scheduled_at"],
        oneOf: [
          {
            required: ["context"],
            not: {
              anyOf: [
                { required: ["company_id"] },
                { required: ["contact_id"] },
              ],
            },
          },
          {
            required: ["company_id"],
            not: { required: ["context"] },
          },
        ],
        allOf: [
          {
            if: {
              required: ["context"],
              properties: {
                context: {
                  properties: { type: { const: "company" } },
                },
              },
            },
            then: {},
            else: {
              properties: {
                related_contact_id: { type: "string", format: "uuid" },
              },
              not: { required: ["related_contact_id"] },
            },
          },
        ],
        properties: {
          contact_type: { type: "string", enum: taskContactTypes },
          subject: {
            type: "string",
            description: "Assunto, até 200 caracteres.",
          },
          description: nullableString("Descrição, até 5000 caracteres."),
          responsible: { ...nullableString("Responsável em texto livre."), maxLength: 200 },
          scheduled_at: {
            type: "string",
            format: "date-time",
            description: "Instante agendado em ISO-8601.",
          },
          duration_minutes: {
            type: ["integer", "null"],
            minimum: 1,
            description:
              "Duração estimada da atividade em minutos; opcional e maior que zero.",
          },
          context: ref("TaskContext"),
          company_id: {
            type: "string",
            format: "uuid",
            description:
              "Identificador da empresa, usado apenas no payload legado junto com `contact_id`.",
          },
          contact_id: {
            type: "string",
            format: "uuid",
            description:
              "Identificador opcional do contato no payload legado junto com `company_id`.",
          },
          related_contact_id: {
            type: "string",
            format: "uuid",
            description:
              "Identificador opcional de contato relacionado; permitido apenas com contexto explícito de empresa.",
          },
        },
      },
      TaskUpdate: {
        type: "object",
        description:
          "Substituição dos campos editáveis de uma tarefa existente. O contexto não faz parte da edição.",
        required: ["contact_type", "subject", "scheduled_at"],
        properties: {
          contact_type: { type: "string", enum: taskContactTypes },
          subject: {
            type: "string",
            description: "Assunto, até 200 caracteres.",
          },
          description: nullableString(
            "Descrição, até 5000 caracteres; omitida limpa o valor atual.",
          ),
          responsible: { ...nullableString("Responsável em texto livre; omitido limpa o valor atual."), maxLength: 200 },
          scheduled_at: {
            type: "string",
            format: "date-time",
            description: "Instante agendado em ISO-8601.",
          },
          duration_minutes: {
            type: ["integer", "null"],
            minimum: 1,
            description:
              "Duração estimada da atividade em minutos; omitida limpa o valor atual.",
          },
        },
      },
      TaskStatusUpdate: {
        type: "object",
        required: ["status"],
        properties: {
          status: { type: "string", enum: taskStatusPatchStatuses },
        },
      },
      Event: {
        type: "object",
        description: "Evento do histórico de relacionamento.",
        required: [
          "id",
          "company_id",
          "event_type",
          "title",
          "occurred_at",
          "is_origin",
          "is_active",
          "created_at",
          "updated_at",
        ],
        properties: {
          id: { type: "string", format: "uuid" },
          company_id: { type: "string", format: "uuid" },
          opportunity_id: {
            type: ["string", "null"],
            format: "uuid",
            description:
              "Oportunidade do mesma empresa; obrigatória para eventos de origem.",
          },
          contact_id: {
            type: ["string", "null"],
            format: "uuid",
            description: "Contato do mesma empresa.",
          },
          event_type: { type: "string", enum: eventTypes },
          title: { type: "string", description: "Título, até 200 caracteres." },
          details: nullableString("Detalhes, até 5000 caracteres."),
          occurred_at: {
            type: "string",
            format: "date",
            description:
              "Data civil do evento (`YYYY-MM-DD`), sem hora nem fuso; não pode ser futura.",
          },
          is_origin: {
            type: "boolean",
            description:
              "Evento de origem da oportunidade; não pode ser excluído.",
          },
          is_active: { type: "boolean" },
          company_name: nullableString(
            "Nome da empresa; presente nas respostas de consulta/listagem.",
          ),
          opportunity_name: nullableString("Nome da oportunidade."),
          contact_name: nullableString("Nome do contato."),
          created_at: {
            type: "string",
            format: "date-time",
            description: "Instante de criação em ISO-8601 UTC.",
          },
          updated_at: {
            type: "string",
            format: "date-time",
            description: "Instante da última atualização em ISO-8601 UTC.",
          },
        },
      },
      EventCreate: {
        type: "object",
        required: ["company_id", "title"],
        properties: {
          company_id: { type: "string", format: "uuid" },
          opportunity_id: {
            type: ["string", "null"],
            format: "uuid",
          },
          contact_id: {
            type: ["string", "null"],
            format: "uuid",
          },
          event_type: {
            type: "string",
            enum: eventTypes,
            default: "nota",
          },
          title: { type: "string", description: "Título, até 200 caracteres." },
          details: nullableString("Detalhes, até 5000 caracteres."),
          occurred_at: {
            type: "string",
            format: "date",
            description:
              "Data civil (`YYYY-MM-DD`); padrão é a data atual em `America/Sao_Paulo`.",
          },
        },
      },
      EventUpdate: {
        type: "object",
        description:
          "Campos editáveis do evento. `company_id` e `is_origin` só podem ser enviados com o valor atual.",
        properties: {
          company_id: {
            type: "string",
            format: "uuid",
            description: "Não pode ser alterado.",
          },
          is_origin: {
            type: "boolean",
            description: "Não pode ser alterado.",
          },
          opportunity_id: {
            type: ["string", "null"],
            format: "uuid",
            description:
              "Não pode ser alterado em eventos de origem; nos demais, precisa pertencer à empresa.",
          },
          contact_id: {
            type: ["string", "null"],
            format: "uuid",
            description: "Precisa pertencer à empresa.",
          },
          event_type: { type: "string", enum: eventTypes },
          title: { type: "string", description: "Título, até 200 caracteres." },
          details: nullableString("Detalhes, até 5000 caracteres."),
          occurred_at: {
            type: "string",
            format: "date",
            description: "Data civil (`YYYY-MM-DD`), não futura.",
          },
        },
      },
      Settings: {
        type: "object",
        required: ["userName"],
        properties: {
          userName: nullableString(
            "Nome do usuário exibido na saudação; `null` quando não configurado.",
          ),
        },
      },
      SettingsUpdate: {
        type: "object",
        required: ["userName"],
        properties: {
          userName: {
            type: "string",
            maxLength: 80,
            description:
              "Nome do usuário; espaços repetidos são normalizados e o limite é 80 caracteres.",
          },
        },
      },
      CepAddress: {
        type: "object",
        description: "Endereço normalizado retornado pela consulta de CEP.",
        required: ["postal_code", "street", "city", "state"],
        properties: {
          postal_code: { type: "string", description: "CEP formatado." },
          street: { type: "string", description: "Logradouro." },
          city: { type: "string", description: "Cidade." },
          state: { type: "string", description: "UF." },
        },
      },
      SiteLookupRequest: {
        type: "object",
        required: ["website"],
        properties: {
          website: {
            type: "string",
            description: "Endereço http(s) público do site da empresa.",
          },
        },
      },
      CompanyProfileField: {
        type: "object",
        required: ["value", "source", "confidence"],
        properties: {
          value: { type: "string" },
          source: {
            type: "string",
            enum: ["json-ld", "opengraph", "microdata", "links", "text"],
          },
          confidence: { type: "string", enum: ["high", "medium", "low"] },
        },
      },
      CompanyProfile: {
        type: "object",
        description: "Dados cadastrais extraídos do site informado.",
        required: ["source_url", "fields", "missing"],
        properties: {
          source_url: {
            type: "string",
            format: "uri",
            description: "URL final acessada após redirecionamentos.",
          },
          fields: {
            type: "object",
            description:
              "Campos encontrados, indexados pelo nome do campo da empresa.",
            propertyNames: { enum: COMPANY_PROFILE_FIELDS },
            additionalProperties: ref("CompanyProfileField"),
          },
          missing: {
            type: "array",
            description: "Campos conhecidos que não foram encontrados.",
            items: { type: "string", enum: COMPANY_PROFILE_FIELDS },
          },
        },
      },
      LogoUploadResponse: {
        type: "object",
        required: ["logo_path"],
        properties: {
          logo_path: {
            type: "string",
            description: "Caminho público para leitura do logo salvo.",
          },
          source_url: {
            type: "string",
            format: "uri",
            description:
              "URL de origem da imagem; presente apenas em `/api/logo/from-site`.",
          },
        },
      },
    },
  },
};
