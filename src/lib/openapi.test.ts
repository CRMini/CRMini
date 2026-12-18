import { describe, expect, it } from "vitest";
import { eventTypes } from "./event-validation";
import { openApiDocument } from "./openapi";
import {
  TASK_CONTACT_TYPES,
  TASK_DISPLAY_STATUSES,
  TASK_STATUSES,
} from "./task-validation";

type JsonObject = Record<string, unknown>;

type Parameter = {
  name?: string;
  in?: string;
  required?: boolean;
  schema?: JsonObject;
};

type Operation = {
  operationId?: string;
  tags?: string[];
  summary?: string;
  parameters?: Parameter[];
  requestBody?: {
    required?: boolean;
    content?: Record<string, { schema?: Schema }>;
  };
  responses?: Record<string, { content?: Record<string, { schema?: Schema }> }>;
};

type PathItem = {
  parameters?: Parameter[];
  get?: Operation;
  post?: Operation;
  put?: Operation;
  patch?: Operation;
  delete?: Operation;
};

type Schema = {
  required?: string[];
  properties?: Record<string, Schema & { enum?: unknown[]; anyOf?: Schema[] }>;
  type?: string | string[];
  nullable?: unknown;
  anyOf?: Schema[];
  oneOf?: Schema[];
  not?: Schema;
  $ref?: string;
  additionalProperties?: boolean;
};

type Document = {
  openapi: string;
  info: { title: string; version: string; description?: string };
  servers?: Array<{ url: string }>;
  tags: Array<{ name: string; description?: string }>;
  paths: Record<string, PathItem>;
  components: { schemas: Record<string, Schema> };
};

const document = openApiDocument as unknown as Document;
const operations = ["get", "post", "put", "patch", "delete"] as const;

const expectedPaths = [
  "/api/companies",
  "/api/companies/{id}",
  "/api/contacts",
  "/api/contacts/{id}",
  "/api/contacts/import",
  "/api/leads",
  "/api/leads/{id}",
  "/api/leads/{id}/convert",
  "/api/leads/{id}/history",
  "/api/leads/references",
  "/api/opportunities",
  "/api/opportunities/{id}",
  "/api/tasks",
  "/api/tasks/references",
  "/api/tasks/{id}",
  "/api/events",
  "/api/events/{id}",
  "/api/settings",
  "/api/cep",
  "/api/company/from-site",
  "/api/logo",
  "/api/logo/{name}",
  "/api/logo/from-site",
];

function pathOperations(pathItem: PathItem): Array<[string, Operation]> {
  return operations.flatMap((method) => {
    const operation = pathItem[method];
    return operation ? [[method, operation] as [string, Operation]] : [];
  });
}

function collectRefs(value: unknown, refs: string[]): void {
  if (Array.isArray(value)) {
    for (const item of value) collectRefs(item, refs);
    return;
  }
  if (typeof value !== "object" || value === null) return;

  for (const [key, child] of Object.entries(value as JsonObject)) {
    if (key === "$ref" && typeof child === "string") refs.push(child);
    else collectRefs(child, refs);
  }
}

function propertyEnum(schemaName: string, propertyName: string): unknown[] {
  const schema = document.components.schemas[schemaName];
  expect(schema, `schema ${schemaName} ausente`).toBeDefined();
  const property = schema.properties?.[propertyName];
  expect(
    property,
    `propriedade ${schemaName}.${propertyName} ausente`,
  ).toBeDefined();

  if (Array.isArray(property?.enum)) return property.enum;

  const enumBranch = property?.anyOf?.find((branch) =>
    Array.isArray(branch.enum),
  );
  expect(
    enumBranch?.enum,
    `propriedade ${schemaName}.${propertyName} sem enum`,
  ).toBeDefined();
  return enumBranch?.enum ?? [];
}

describe("Documento OpenAPI", () => {
  it("descreve paginação opcional de tarefas sem retirar o array legado", () => {
    const operation = document.paths["/api/tasks"].get!;
    expect(operation.parameters).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "paginated", schema: expect.objectContaining({ enum: ["1", "true"] }) }),
      expect.objectContaining({ name: "page", schema: expect.objectContaining({ default: 1 }) }),
      expect.objectContaining({ name: "pageSize", schema: expect.objectContaining({ enum: [25, 50, 100], default: 25 }) }),
    ]));
    expect(operation.responses?.["200"].content?.["application/json"].schema?.oneOf).toEqual([
      { type: "array", items: { $ref: "#/components/schemas/Task" } },
      expect.objectContaining({
        type: "object", required: ["items", "page", "pageSize", "hasMore"],
        properties: expect.objectContaining({
          items: { type: "array", items: { $ref: "#/components/schemas/Task" } },
        }),
      }),
    ]);
  });
  it("documenta filtros server-side exclusivos da página e vínculos compactos independentes", () => {
    const tasks = document.paths["/api/tasks"].get!;
    expect(tasks.parameters).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "context_type", schema: expect.objectContaining({ enum: ["company", "contact", "opportunity", "lead"] }) }),
      expect.objectContaining({ name: "context_id", schema: expect.objectContaining({ minLength: 1 }) }),
      expect.objectContaining({ name: "contact_type", schema: expect.objectContaining({ enum: expect.arrayContaining(["Tarefa", "telefone"]) }) }),
    ]));
    const references = document.paths["/api/tasks/references"].get!;
    expect(references.operationId).toBe("listTaskContextOptions");
    expect(references.parameters).toEqual([expect.objectContaining({ name: "date" })]);
    expect(references.responses?.["200"].content?.["application/json"].schema).toMatchObject({
      type: "array",
      items: {
        required: ["type", "id", "label"],
        properties: { type: { type: "string" }, id: { type: "string" }, label: { type: "string" } },
      },
    });
  });
  it("documenta página global de contatos e array legado com projeção compacta", () => {
    const operation = document.paths["/api/contacts"].get!;
    expect(operation.parameters).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "q" }),
      expect.objectContaining({ name: "segment" }),
      expect.objectContaining({ name: "include_inactive" }),
      expect.objectContaining({ name: "paginated", schema: expect.objectContaining({ enum: ["1", "true"] }) }),
      expect.objectContaining({ name: "page", schema: expect.objectContaining({ default: 1 }) }),
      expect.objectContaining({ name: "pageSize", schema: expect.objectContaining({ enum: [25, 50, 100] }) }),
    ]));
    expect(operation.responses?.["200"].content?.["application/json"].schema?.oneOf).toEqual([
      { type: "array", items: { $ref: "#/components/schemas/Contact" } },
      expect.objectContaining({
        type: "object",
        required: ["items", "page", "pageSize", "hasMore"],
        properties: expect.objectContaining({
          items: { type: "array", items: { $ref: "#/components/schemas/ContactListItem" } },
        }),
      }),
    ]);
    expect(document.components.schemas.ContactListItem.properties?.lead_id).toBeDefined();
    expect(document.components.schemas.ContactListItem.properties?.company_id).toBeDefined();
    expect(document.components.schemas.ContactListItem.properties?.notes).toBeUndefined();
  });
  it("documenta parâmetros e projeção compacta da página de leads sem substituir o array legado", () => {
    const operation = document.paths["/api/leads"].get!;
    expect(operation.parameters).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "search" }),
      expect.objectContaining({ name: "status" }),
      expect.objectContaining({ name: "paginated", schema: expect.objectContaining({ enum: ["1", "true"] }) }),
      expect.objectContaining({ name: "page", schema: expect.objectContaining({ default: 1 }) }),
      expect.objectContaining({ name: "pageSize", schema: expect.objectContaining({ enum: [25, 50, 100], default: 25 }) }),
    ]));
    const variants = operation.responses?.["200"].content?.["application/json"].schema?.oneOf;
    expect(variants).toEqual([
      { type: "array", items: { $ref: "#/components/schemas/LeadListItem" } },
      expect.objectContaining({
        type: "object",
        required: ["items", "page", "pageSize", "hasMore"],
        properties: expect.objectContaining({
          items: { type: "array", items: { $ref: "#/components/schemas/LeadGridItem" } },
          hasMore: { type: "boolean" },
        }),
      }),
    ]);
    expect(document.components.schemas.LeadGridItem.properties?.contact_email).toBeDefined();
    expect(document.components.schemas.LeadGridItem.properties?.tax_id).toBeUndefined();
    expect(document.components.schemas.LeadGridItem.properties?.next_activity_at).toBeUndefined();
  });
  it("documenta página de oportunidades opt-in e preserva array legado", () => {
    const operation = document.paths["/api/opportunities"].get!;
    expect(operation.parameters).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "paginated" }),
      expect.objectContaining({ name: "page", schema: expect.objectContaining({ default: 1 }) }),
      expect.objectContaining({ name: "pageSize", schema: expect.objectContaining({ enum: [25, 50, 100] }) }),
      expect.objectContaining({ name: "sort", schema: expect.objectContaining({ enum: ["asc", "desc"] }) }),
    ]));
    expect(operation.responses?.["200"].content?.["application/json"].schema?.oneOf)
      .toEqual([
        { type: "array", items: { $ref: "#/components/schemas/Opportunity" } },
        { $ref: "#/components/schemas/OpportunitySummaryPage" },
      ]);
    const summary = document.components.schemas.OpportunitySummary;
    expect(summary.properties?.company_id).toBeDefined();
    expect(summary.properties?.notes).toBeUndefined();
    expect(document.components.schemas.OpportunitySummaryPage.properties?.items?.type).toBe("array");
  });
  it("descreve a paginação opt-in sem substituir o array de empresas", () => {
    const operation = document.paths["/api/companies"].get!;
    expect(operation.parameters).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "paginated" }),
      expect.objectContaining({ name: "page", schema: expect.objectContaining({ default: 1 }) }),
      expect.objectContaining({ name: "pageSize", schema: expect.objectContaining({ enum: [25, 50, 100] }) }),
    ]));
    expect(operation.responses?.["200"].content?.["application/json"].schema?.oneOf)
      .toEqual(expect.arrayContaining([
        { type: "array", items: { $ref: "#/components/schemas/Company" } },
        { $ref: "#/components/schemas/CompanySummaryPage" },
      ]));
    expect(document.components.schemas.CompanySummaryPage.properties?.items?.type).toBe("array");
  });
  it("documenta a projeção de empresas sem contatos completos", () => {
    const operation = document.paths["/api/companies"].get!;
    expect(operation.parameters).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "view", schema: { type: "string", enum: ["list", "references"] } }),
    ]));
    expect(operation.responses?.["200"].content?.["application/json"].schema?.oneOf)
      .toEqual(expect.arrayContaining([
        expect.objectContaining({ items: { $ref: "#/components/schemas/CompanySummary" } }),
      ]));
    expect(operation.responses?.["200"].content?.["application/json"].schema?.oneOf)
      .toEqual(expect.arrayContaining([
        expect.objectContaining({ items: { $ref: "#/components/schemas/CompanyContactOption" } }),
      ]));
    const summary = document.components.schemas.CompanySummary;
    expect(summary.properties?.contact_name).toBeDefined();
    expect(summary.properties?.contacts).toBeUndefined();
    expect(document.components.schemas.CompanyContactOption.properties?.contacts?.type).toBe("array");
  });
  it("declara OpenAPI 3.1 e os metadados do CRMini", () => {
    expect(document.openapi).toBe("3.1.0");
    expect(document.info.title).toBe("CRMini API");
    expect(document.info.version).toBe("0.8.0");
    expect(document.info.description).toMatch(/CRMini/);
    expect(document.servers).toEqual([{ url: "/" }]);
  });

  it("cobre exatamente as 23 rotas documentadas", () => {
    expect(Object.keys(document.paths).sort()).toEqual(
      [...expectedPaths].sort(),
    );
    expect(Object.keys(document.paths)).toHaveLength(23);
  });

  it("usa tags válidas em todas as operações", () => {
    const validTags = new Set(document.tags.map((tag) => tag.name));

    for (const [path, pathItem] of Object.entries(document.paths)) {
      for (const [method, operation] of pathOperations(pathItem)) {
        expect(
          operation.tags?.length,
          `${method.toUpperCase()} ${path} sem tags`,
        ).toBeGreaterThan(0);
        for (const tag of operation.tags ?? []) {
          expect(
            validTags,
            `${method.toUpperCase()} ${path} usa tag ${tag}`,
          ).toContain(tag);
        }
      }
    }
  });

  it("tem operationId único e não vazio em todas as operações", () => {
    const ids: string[] = [];

    for (const [path, pathItem] of Object.entries(document.paths)) {
      for (const [method, operation] of pathOperations(pathItem)) {
        expect(
          operation.operationId,
          `${method.toUpperCase()} ${path} sem operationId`,
        ).toBeTruthy();
        ids.push(operation.operationId as string);
        expect(
          operation.summary,
          `${method.toUpperCase()} ${path} sem summary`,
        ).toBeTruthy();
      }
    }

    expect(new Set(ids).size).toBe(ids.length);
  });

  it("declara ao menos uma resposta 2xx em cada operação", () => {
    for (const [path, pathItem] of Object.entries(document.paths)) {
      for (const [method, operation] of pathOperations(pathItem)) {
        const successCodes = Object.keys(operation.responses ?? {}).filter(
          (status) => status.startsWith("2"),
        );
        expect(
          successCodes.length,
          `${method.toUpperCase()} ${path} sem resposta 2xx`,
        ).toBeGreaterThan(0);
      }
    }
  });

  it("declara todos os parâmetros de path em cada operação", () => {
    for (const [path, pathItem] of Object.entries(document.paths)) {
      const pathParams = [...(path.match(/\{([^}]+)\}/g) ?? [])].map((value) =>
        value.slice(1, -1),
      );
      if (pathParams.length === 0) continue;

      for (const [method, operation] of pathOperations(pathItem)) {
        const declared = [
          ...(pathItem.parameters ?? []),
          ...(operation.parameters ?? []),
        ];
        for (const name of pathParams) {
          const parameter = declared.find(
            (candidate) => candidate.in === "path" && candidate.name === name,
          );
          expect(
            parameter,
            `${method.toUpperCase()} ${path} sem parâmetro ${name}`,
          ).toBeDefined();
          expect(parameter?.required).toBe(true);
        }
      }
    }
  });

  it("resolve todos os $ref para schemas existentes", () => {
    const refs: string[] = [];
    collectRefs(document.paths, refs);
    collectRefs(document.components.schemas, refs);

    expect(refs.length).toBeGreaterThan(0);
    for (const reference of refs) {
      expect(reference.startsWith("#/components/schemas/")).toBe(true);
      const name = reference.slice("#/components/schemas/".length);
      expect(
        document.components.schemas[name],
        `$ref não resolvido: ${reference}`,
      ).toBeDefined();
    }
  });

  it("não usa a palavra-chave nullable e mantém tipos e required válidos", () => {
    const allowedTypes = new Set([
      "string",
      "number",
      "integer",
      "boolean",
      "object",
      "array",
      "null",
    ]);

    function composedPropertyNames(
      value: unknown,
      visitedRefs = new Set<string>(),
    ): Set<string> {
      if (Array.isArray(value)) {
        return new Set(
          value.flatMap((item) => [
            ...composedPropertyNames(item, visitedRefs),
          ]),
        );
      }
      if (typeof value !== "object" || value === null) return new Set();

      const node = value as Record<string, unknown>;
      const properties =
        typeof node.properties === "object" && node.properties !== null
          ? Object.keys(node.properties)
          : [];
      const names = new Set(properties);

      if (typeof node.$ref === "string") {
        const prefix = "#/components/schemas/";
        if (node.$ref.startsWith(prefix) && !visitedRefs.has(node.$ref)) {
          visitedRefs.add(node.$ref);
          const referenced =
            document.components.schemas[node.$ref.slice(prefix.length)];
          for (const name of composedPropertyNames(referenced, visitedRefs)) {
            names.add(name);
          }
        }
      }

      if (Array.isArray(node.allOf)) {
        for (const name of composedPropertyNames(node.allOf, visitedRefs)) {
          names.add(name);
        }
      }
      return names;
    }

    function walk(
      value: unknown,
      path: string,
      inheritedProperties = new Set<string>(),
    ): void {
      if (Array.isArray(value)) {
        value.forEach((item, index) =>
          walk(item, `${path}[${index}]`, inheritedProperties),
        );
        return;
      }
      if (typeof value !== "object" || value === null) return;

      const node = value as Record<string, unknown>;
      expect(
        Object.prototype.hasOwnProperty.call(node, "nullable"),
        `${path} usa a palavra-chave nullable`,
      ).toBe(false);

      // `type` também é nome de propriedade (LeadReferenceInput.type); só é
      // palavra-chave quando o valor é string ou lista de strings.
      if (typeof node.type === "string" || Array.isArray(node.type)) {
        const types = Array.isArray(node.type) ? node.type : [node.type];
        expect(types.length, `${path}.type vazio`).toBeGreaterThan(0);
        for (const type of types) {
          expect(typeof type, `${path}.type deve ser string`).toBe("string");
          expect(
            allowedTypes.has(type as string),
            `${path}.type inválido: ${String(type)}`,
          ).toBe(true);
        }
      }

      if (Array.isArray(node.required)) {
        const properties = new Set([
          ...inheritedProperties,
          ...composedPropertyNames(node),
        ]);
        for (const name of node.required) {
          expect(
            properties.has(String(name)),
            `${path}.required contém ${String(name)} sem propriedade declarada na composição`,
          ).toBe(true);
        }
      }

      for (const [key, child] of Object.entries(node)) {
        if (["allOf", "anyOf", "oneOf", "not"].includes(key)) {
          walk(
            child,
            `${path}.${key}`,
            new Set([...inheritedProperties, ...composedPropertyNames(node)]),
          );
        } else {
          walk(child, `${path}.${key}`);
        }
      }
    }

    walk(document, "document");
  });

  it("usa os enums de domínio reais nas oportunidades", () => {
    expect(propertyEnum("Opportunity", "status")).toEqual([
      "Em andamento",
      "Desenvolvimento",
      "Proposta",
      "Aceite da proposta",
      "Ganha",
      "Perdida",
    ]);
    expect(propertyEnum("Opportunity", "loss_reason")).toEqual([
      "Preço",
      "Prazo",
      "Tecnologia",
      "Solução",
    ]);
    expect(propertyEnum("Opportunity", "currency")).toEqual([
      "BRL",
      "USD",
      "EUR",
      "PES",
    ]);
    expect(propertyEnum("Opportunity", "budget_currency")).toEqual([
      "BRL",
      "USD",
      "EUR",
      "PES",
    ]);
  });

  it("usa os enums reais de tarefas", () => {
    expect(propertyEnum("Task", "contact_type")).toEqual([
      ...TASK_CONTACT_TYPES,
      "email",
      "telefone",
      "compromisso",
    ]);
    expect(propertyEnum("Task", "status")).toEqual([...TASK_STATUSES]);
    expect(propertyEnum("Task", "display_status")).toEqual([
      ...TASK_DISPLAY_STATUSES,
    ]);
    expect(propertyEnum("TaskCreate", "contact_type")).toEqual([
      ...TASK_CONTACT_TYPES,
    ]);
    expect(propertyEnum("TaskUpdate", "contact_type")).toEqual([
      ...TASK_CONTACT_TYPES,
    ]);
    expect(propertyEnum("TaskStatusUpdate", "status")).toEqual([
      "Concluída",
      "Cancelada",
    ]);
    expect(
      document.paths["/api/tasks"].get?.parameters?.find(
        (parameter) => parameter.name === "status",
      )?.schema?.enum,
    ).toEqual([...TASK_DISPLAY_STATUSES]);
  });

  it("documenta a duração e o estado derivado nas respostas de tarefa", () => {
    const task = document.components.schemas.Task;
    expect(task.properties?.duration_minutes?.type).toEqual([
      "integer",
      "null",
    ]);
    expect(task.properties?.duration_minutes?.minimum).toBe(1);
    expect(task.properties?.display_status?.enum).toEqual([
      ...TASK_DISPLAY_STATUSES,
    ]);
    expect(task.properties?.related_contact_id?.type).toEqual([
      "string",
      "null",
    ]);
    expect(task.properties?.context_name?.type).toEqual(["string", "null"]);

    const create = document.components.schemas.TaskCreate;
    expect(task.properties?.contact_description?.type).toEqual(["string", "null"]);
    for (const schema of [task, create, document.components.schemas.TaskUpdate]) {
      expect(schema.properties?.responsible?.maxLength).toBe(200);
      expect(schema.required).not.toContain("responsible");
    }
    expect(create.properties?.duration_minutes?.minimum).toBe(1);
    expect(create.required).not.toContain("duration_minutes");
  });

  it("documenta a consulta, a substituição e o status de uma tarefa", () => {
    const item = document.paths["/api/tasks/{id}"];

    expect(item.get?.operationId).toBe("getTask");
    expect(item.get?.responses?.["200"]?.content?.["application/json"]?.schema).toEqual(
      { $ref: "#/components/schemas/Task" },
    );
    expect(item.get?.responses?.["404"]).toBeDefined();

    expect(item.put?.operationId).toBe("replaceTask");
    expect(
      item.put?.requestBody?.content?.["application/json"]?.schema,
    ).toEqual({ $ref: "#/components/schemas/TaskUpdate" });
    expect(item.put?.responses?.["200"]?.content?.["application/json"]?.schema).toEqual(
      { $ref: "#/components/schemas/Task" },
    );
    expect(item.put?.responses?.["404"]).toBeDefined();
    expect(item.put?.responses?.["409"]).toBeDefined();

    expect(item.patch?.responses?.["200"]?.content?.["application/json"]?.schema).toEqual(
      { $ref: "#/components/schemas/Task" },
    );
    expect(item.patch?.responses?.["409"]).toBeDefined();
  });

  it("documenta os contextos e o contrato HTTP de criação de tarefa", () => {
    const contextBranches = document.components.schemas.TaskContext.oneOf ?? [];
    expect(
      contextBranches.map((branch) => branch.properties?.type?.enum),
    ).toEqual([["company"], ["contact"], ["opportunity"], ["lead"]]);
    expect(
      contextBranches.map((branch) => branch.required),
    ).toEqual(Array(4).fill(["type", "id"]));
    expect(
      contextBranches.every(
        (branch) =>
          Object.keys(branch.properties ?? {}).sort().join(",") === "id,type",
      ),
    ).toBe(true);

    const createSchema = document.components.schemas.TaskCreate;
    expect(createSchema.required).toEqual([
      "contact_type",
      "subject",
      "scheduled_at",
    ]);
    expect(createSchema.properties?.context?.$ref).toBe(
      "#/components/schemas/TaskContext",
    );
    expect(createSchema.oneOf).toHaveLength(2);
    expect(createSchema.oneOf?.[0]?.required).toEqual(["context"]);
    expect(createSchema.oneOf?.[0]?.not?.anyOf).toEqual([
      { required: ["company_id"] },
      { required: ["contact_id"] },
    ]);
    expect(createSchema.oneOf?.[1]?.required).toEqual(["company_id"]);
    expect(createSchema.oneOf?.[1]?.not?.required).toEqual(["context"]);
    expect(createSchema.properties?.related_contact_id?.type).toBe("string");
    expect(
      document.components.schemas.Task.properties?.context_type,
    ).toBeUndefined();
    expect(
      document.components.schemas.Task.properties?.opportunity_id,
    ).toBeUndefined();
    expect(document.components.schemas.Task.properties?.lead_id).toBeUndefined();
    expect(document.components.schemas.Task.required).not.toContain("contact_id");

    const taskOperation = document.paths["/api/tasks"].post;
    expect(taskOperation?.responses?.["400"]?.description).toContain(
      "registro do contexto",
    );
    expect(
      taskOperation?.requestBody?.content?.["application/json"]?.schema,
    ).toEqual({ $ref: "#/components/schemas/TaskCreate" });
    expect(
      taskOperation?.responses?.["201"]?.content?.["application/json"]?.schema,
    ).toEqual({ $ref: "#/components/schemas/Task" });
    expect(document.components.schemas.Task.required).toContain("context");
    expect(document.components.schemas.Task.properties?.context?.$ref).toBe(
      "#/components/schemas/TaskContext",
    );
  });

  it("usa os mesmos tipos de evento da validação real", () => {
    expect(propertyEnum("Event", "event_type")).toEqual([...eventTypes]);
    expect(propertyEnum("EventCreate", "event_type")).toEqual([...eventTypes]);
    expect(propertyEnum("EventUpdate", "event_type")).toEqual([...eventTypes]);
  });

  it("declara os schemas exigidos pela documentação", () => {
    expect(Object.keys(document.components.schemas)).toEqual(
      expect.arrayContaining([
        "ErrorResponse",
        "Company",
        "Contact",
        "Opportunity",
        "Task",
        "Event",
        "Settings",
        "CepAddress",
        "ContactImportRequest",
        "ContactImportResponse",
        "CompanyProfile",
        "LogoUploadResponse",
      ]),
    );
  });
});
