import TasksView from "@/components/tasks-view";

export default async function EditTaskPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <TasksView mode="edit" taskId={id} />;
}
