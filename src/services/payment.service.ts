import { createHash } from "node:crypto";
import type { ResultSetHeader, RowDataPacket } from "mysql2";
import type { PoolConnection } from "mysql2/promise";
import type { Payment, PaymentCallbackInput } from "../models/payment.model";
import { pool } from "../config/db";
import { createAuditRecord } from "./audit.service";
import { AppError } from "./app-error";
import { assertBranchOwnership, shouldReplayPayment } from "./edge-case-guards";

/** Database representation of a payment record. */
interface PaymentRow extends RowDataPacket {
  id: string;
  customerId: string;
  branchId: string;
  serviceId: string;
  amount: number | string;
  status: Payment["status"];
  provider: string;
  providerTransactionId: string | null;
  idempotencyKey: string;
  processedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Payment row joined to the current linked-service status. */
interface ExistingPaymentRow extends PaymentRow {
  serviceStatus: string | null;
}

/** Service state locked while applying a payment callback. */
interface ServiceRow extends RowDataPacket {
  id: string;
  customerId: string;
  branchId: string;
  status: string;
  installationSatisfied: boolean | number | string;
  overrideApproved: boolean | number | string;
}

/** Service status selected for an idempotent retry. */
interface ServiceStatusRow extends RowDataPacket {
  status: string;
}

/** Result of acquiring a MySQL per-key advisory lock. */
interface LockRow extends RowDataPacket {
  acquired: number | null;
}

/** Final payment state returned to the callback controller. */
export interface PaymentCallbackResult {
  status: "processed" | "duplicate_resolved";
  payment: Payment;
  paymentStatus: Payment["status"];
  serviceId: string;
  serviceStatus: string | null;
}

const EXISTING_PAYMENT_QUERY = `
  SELECT p.*, s.status AS serviceStatus
  FROM payments p
  LEFT JOIN services s ON s.id = p.serviceId AND s.branchId = p.branchId
  WHERE p.idempotencyKey = ?
  LIMIT 1`;

/**
 * Maps a database row to the public payment model.
 *
 * @param row - Payment row returned by mysql2.
 * @returns Payment object with numeric amount and omitted nullables.
 */
function mapPayment(row: PaymentRow): Payment {
  return {
    id: row.id,
    customerId: row.customerId,
    branchId: row.branchId,
    serviceId: row.serviceId,
    amount: Number(row.amount),
    status: row.status,
    provider: row.provider,
    providerTransactionId: row.providerTransactionId ?? undefined,
    idempotencyKey: row.idempotencyKey,
    processedAt: row.processedAt ?? undefined,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Normalizes boolean-like values returned by MySQL.
 *
 * @param value - Boolean column value returned by mysql2.
 * @returns True when the database value is enabled.
 */
function isDatabaseTrue(value: boolean | number | string): boolean {
  return value === true || value === 1 || value === "1";
}

/**
 * Creates a bounded MySQL advisory-lock name for an idempotency key.
 *
 * @param idempotencyKey - Provider request idempotency key.
 * @returns A deterministic lock name no longer than MySQL's limit.
 */
function getIdempotencyLockName(idempotencyKey: string): string {
  const digest = createHash("sha256").update(idempotencyKey).digest("hex");
  return `pay:${digest.slice(0, 60)}`;
}

/**
 * Finds a payment by its globally unique idempotency key.
 *
 * @param idempotencyKey - Key supplied by the payment provider.
 * @returns Existing payment and service status, if already recorded.
 */
async function findExistingPayment(
  idempotencyKey: string,
): Promise<ExistingPaymentRow | undefined> {
  const [rows] = await pool.execute<ExistingPaymentRow[]>(
    EXISTING_PAYMENT_QUERY,
    [idempotencyKey],
  );
  return rows[0];
}

/**
 * Reads the current service status for an already-recorded payment.
 *
 * @param connection - Active transaction connection.
 * @param serviceId - Linked service primary key.
 * @param branchId - Branch that owns the service.
 * @returns Current service status or null if no service row exists.
 */
async function getServiceStatus(
  connection: PoolConnection,
  serviceId: string,
  branchId: string,
): Promise<string | null> {
  const [rows] = await connection.execute<ServiceStatusRow[]>(
    "SELECT status FROM services WHERE id = ? AND branchId = ? LIMIT 1",
    [serviceId, branchId],
  );
  return rows[0]?.status ?? null;
}

/**
 * Returns an existing payment in the callback response shape.
 *
 * @param row - Existing database payment row.
 * @returns Callback result preserving the original payment state.
 */
function toCallbackResult(row: ExistingPaymentRow): PaymentCallbackResult {
  return {
    status: "duplicate_resolved",
    payment: mapPayment(row),
    paymentStatus: row.status,
    serviceId: row.serviceId,
    serviceStatus: row.serviceStatus,
  };
}

/**
 * Checks whether a MySQL error indicates a unique-key collision.
 *
 * @param error - Error thrown by mysql2.
 * @returns True for a duplicate-key database error.
 */
function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "ER_DUP_ENTRY"
  );
}

/**
 * Records a completed payment and applies its service activation rules.
 *
 * @param input - Validated payment provider callback.
 * @param ipAddress - Callback request IP for audit history.
 * @returns Payment, payment status, service ID, and resulting service status.
 * @throws {AppError} If the service is missing or the idempotency lock times out.
 */
export async function handlePaymentCallback(
  input: PaymentCallbackInput,
  branchId: string,
  ipAddress: string | null,
): Promise<PaymentCallbackResult> {
  const existingPayment = await findExistingPayment(input.idempotencyKey);
  if (shouldReplayPayment(existingPayment)) {
    assertBranchOwnership(existingPayment.branchId, branchId);
    return toCallbackResult(existingPayment);
  }

  const { v4: uuidv4 } = await import("uuid");
  const connection = await pool.getConnection();
  const lockName = getIdempotencyLockName(input.idempotencyKey);
  let lockAcquired = false;
  let transactionStarted = false;

  try {
    const [lockRows] = await connection.execute<LockRow[]>(
      "SELECT GET_LOCK(?, 10) AS acquired",
      [lockName],
    );

    if (Number(lockRows[0]?.acquired) !== 1) {
      throw new AppError("Payment callback is already being processed.", 503);
    }
    lockAcquired = true;

    await connection.beginTransaction();
    transactionStarted = true;

    const [duplicatePayments] = await connection.execute<PaymentRow[]>(
      `SELECT * FROM payments
       WHERE idempotencyKey = ?
       LIMIT 1 FOR UPDATE`,
      [input.idempotencyKey],
    );

    if (duplicatePayments[0]) {
      const payment = duplicatePayments[0];
      assertBranchOwnership(payment.branchId, branchId);
      const serviceStatus = await getServiceStatus(
        connection,
        payment.serviceId,
        payment.branchId,
      );
      await connection.commit();
      transactionStarted = false;

      return {
        status: "duplicate_resolved",
        payment: mapPayment(payment),
        paymentStatus: payment.status,
        serviceId: payment.serviceId,
        serviceStatus,
      };
    }

    const [services] = await connection.execute<ServiceRow[]>(
      `SELECT id, customerId, branchId, status, installationSatisfied,
              overrideApproved
       FROM services
       WHERE id = ?
       LIMIT 1 FOR UPDATE`,
      [input.serviceId],
    );
    const service = services[0];

    if (!service) {
      throw new AppError("Service not found for this customer.", 404);
    }
    assertBranchOwnership(service.branchId, branchId);
    if (service.customerId !== input.customerId) {
      throw new AppError("Service not found for this customer.", 404);
    }

    const paymentId = uuidv4();
    await connection.execute<ResultSetHeader>(
      `INSERT INTO payments
        (id, customerId, branchId, serviceId, amount, status, provider,
         providerTransactionId, idempotencyKey, processedAt, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, 'Completed', ?, ?, ?, NOW(), NOW(), NOW())`,
      [
        paymentId,
        input.customerId,
        branchId,
        input.serviceId,
        input.amount,
        input.provider,
        input.providerTransactionId,
        input.idempotencyKey,
      ],
    );

    const serviceCanActivate =
      isDatabaseTrue(service.installationSatisfied) ||
      isDatabaseTrue(service.overrideApproved);
    const serviceStatus = serviceCanActivate ? "Active" : service.status;

    await connection.execute<ResultSetHeader>(
      `UPDATE services
       SET paymentSatisfied = TRUE,
           status = CASE
             WHEN installationSatisfied = TRUE OR overrideApproved = TRUE THEN 'Active'
             ELSE status
           END,
           activatedAt = CASE
             WHEN installationSatisfied = TRUE OR overrideApproved = TRUE
               THEN COALESCE(activatedAt, NOW())
             ELSE activatedAt
           END,
           updatedAt = NOW(), version = version + 1
       WHERE id = ? AND customerId = ? AND branchId = ?`,
      [input.serviceId, input.customerId, branchId],
    );

    await createAuditRecord(connection, {
      id: uuidv4(),
      branchId,
      actorId: "payment-provider",
      action: "PAYMENT_RECEIVED",
      entityType: "Payment",
      entityId: paymentId,
      details: {
        customerId: input.customerId,
        serviceId: input.serviceId,
        amount: input.amount,
        provider: input.provider,
        providerTransactionId: input.providerTransactionId,
        idempotencyKey: input.idempotencyKey,
        serviceStatus,
      },
      ipAddress,
    });

    const [payments] = await connection.execute<PaymentRow[]>(
      "SELECT * FROM payments WHERE id = ? AND branchId = ? LIMIT 1",
      [paymentId, branchId],
    );
    const payment = payments[0];

    if (!payment) {
      throw new Error("Inserted payment could not be reloaded.");
    }

    await connection.commit();
    transactionStarted = false;

    return {
      status: "processed",
      payment: mapPayment(payment),
      paymentStatus: payment.status,
      serviceId: payment.serviceId,
      serviceStatus,
    };
  } catch (error) {
    if (transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error(
          "Failed to roll back payment transaction:",
          rollbackError,
        );
      }
    }

    if (isDuplicateKeyError(error)) {
      const racedPayment = await findExistingPayment(input.idempotencyKey);
      if (racedPayment) {
        assertBranchOwnership(racedPayment.branchId, branchId);
        return toCallbackResult(racedPayment);
      }
    }

    throw error;
  } finally {
    if (lockAcquired) {
      try {
        await connection.execute("SELECT RELEASE_LOCK(?)", [lockName]);
      } catch (releaseError) {
        console.error(
          "Failed to release payment idempotency lock:",
          releaseError,
        );
      }
    }
    connection.release();
  }
}
