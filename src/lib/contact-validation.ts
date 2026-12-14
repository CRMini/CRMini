import { validateUserName } from "@/lib/user-name";

const civilDatePattern = /^\d{4}-\d{2}-\d{2}$/;
const addressFields = ["street", "street_number", "complement", "neighborhood", "city", "state", "postal_code", "country"];

export function validateContactInput(body: Record<string, unknown>, creating: boolean): string | null {
  if (typeof body.full_name !== "string" || !body.full_name.trim())
    return "Informe o nome do contato.";
  if (body.full_name.trim().length > 200) return "O nome deve ter até 200 caracteres.";
  if (creating) {
    if ((body.company_id !== undefined && typeof body.company_id !== "string") ||
        (body.lead_id !== undefined && typeof body.lead_id !== "string"))
      return "Vínculo inválido.";
    const company = typeof body.company_id === "string" && !!body.company_id.trim();
    const lead = typeof body.lead_id === "string" && !!body.lead_id.trim();
    if (!company && !lead) return "Selecione uma empresa.";
    if (company && lead) return "Selecione apenas um Lead ou uma Empresa.";
  } else if (body.company_id !== undefined || body.lead_id !== undefined) {
    return "Não é possível alterar o vínculo do contato.";
  }
  if (body.address_mode !== undefined && body.address_mode !== "own" && body.address_mode !== "headquarters")
    return "Modo de endereço inválido.";
  if (body.do_not_send !== undefined && typeof body.do_not_send !== "boolean")
    return "Preferência de envio inválida.";
  if (body.owner_name !== undefined && (body.owner_name !== null && validateUserName(body.owner_name)))
    return "Proprietário inválido (até 80 caracteres).";
  if (body.birthday !== undefined && body.birthday !== null && body.birthday !== "" &&
      (typeof body.birthday !== "string" || !civilDatePattern.test(body.birthday) ||
      Number.isNaN(Date.parse(`${body.birthday}T00:00:00Z`)) ||
      new Date(`${body.birthday}T00:00:00Z`).toISOString().slice(0, 10) !== body.birthday))
    return "Aniversário inválido.";
  for (const field of addressFields) {
    if (body[field] !== undefined && body[field] !== null && typeof body[field] !== "string")
      return "Endereço inválido.";
  }
  return null;
}
