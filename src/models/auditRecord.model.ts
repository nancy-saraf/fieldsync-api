/** Immutable record of an actor's business action. */
export interface AuditRecord {
  id: string;
  branchId: string;
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  details?: string;
  ipAddress?: string;
  createdAt: string;
}
