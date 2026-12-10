export class LeadStatusTransitionConflictError extends Error {
  constructor() {
    super("A transição de status do lead não é mais válida.");
    this.name = "LeadStatusTransitionConflictError";
  }
}
