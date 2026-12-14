/** Contacts without an explicit opt-in must never be treated as contactable. */
export function contactPreferences(input: Record<string, unknown>) {
  return {
    owner_name: typeof input.owner_name === "string" ? input.owner_name.trim() || null : null,
    do_not_send: input.do_not_send === false || input.do_not_send === 0 ? 0 : 1,
    address_mode: input.address_mode === "headquarters" ? "headquarters" : "own",
  };
}

export function contactAddress(row: Record<string, any>): Record<string, any> {
  if (row.address_mode !== "headquarters") return row;
  const address = ["street", "street_number", "complement", "neighborhood", "city", "state", "postal_code", "country"];
  return {
    ...row,
    ...Object.fromEntries(address.map((field) => [`own_${field}`, row[field] ?? null])),
    ...Object.fromEntries(address.map((field) => [field, row[`headquarters_${field}`] ?? null])),
  };
}
