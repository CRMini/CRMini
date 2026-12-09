import { redirect } from "next/navigation";

export default async function EditClientRedirectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/empresas/${id}/editar`);
}
