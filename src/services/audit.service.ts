import type { PoolConnection } from "mysql2/promise";
import type { AuditRecord } from "../models/auditRecord.model";

/** Values required to persist an audit event. */
export interface CreateAuditRecordInput extends Omit<
  AuditRecord,
  "createdAt" | "details" | "ipAddress"
> {
  /** Structured event details serialized for the audit table. */
  details?: Record<string, unknown> | string;
  /** Request address, if one is available. */
  ipAddress?: string | null;
}

/**
 * Inserts an audit record using the caller's transaction connection.
 *
 * @param connection - Active transaction connection.
 * @param input - Audit fields and structured details.
 */
export async function createAuditRecord(
  connection: PoolConnection,
  input: CreateAuditRecordInput,
): Promise<void> {
  const details =
    typeof input.details === "string"
      ? input.details
      : JSON.stringify(input.details ?? {});

  await connection.execute(
    `INSERT INTO auditRecords
      (id, branchId, actorId, action, entityType, entityId, details, ipAddress, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
    [
      input.id,
      input.branchId,
      input.actorId,
      input.action,
      input.entityType,
      input.entityId,
      details,
      input.ipAddress ?? null,
    ],
  );
}
