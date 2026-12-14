import type { ResultSetHeader, RowDataPacket } from "mysql2";
import type { PoolConnection } from "mysql2/promise";
import type {
  CreateServiceInput,
  Plan,
  Service,
} from "../models/service.model";
import { pool } from "../config/db";
import { createAuditRecord } from "./audit.service";
import { AppError } from "./app-error";
import { assertBranchOwnership } from "./edge-case-guards";

/** Database service row returned by subscription queries. */
interface ServiceRow extends RowDataPacket {
  id: string;
  customerId: string;
  branchId: string;
  addressId: string;
  planId: string;
  purchasedPrice: number | string;
  purchasedPlanName: string;
  purchasedPlanCode: string;
  purchasedAt: string;
  purchasedBenefitsSummary: string | null;
  status: Service["status"];
  installationSatisfied: boolean | number | string;
  paymentSatisfied: boolean | number | string;
  overrideApproved: boolean | number | string;
  overrideByUserId: string | null;
  overrideReason: string | null;
  overrideApprovedAt: string | null;
  activatedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** Active plan data copied into a new service's immutable price snapshot. */
interface PlanRow extends RowDataPacket, Plan {}

/** Branch ownership row returned while validating referenced records. */
interface BranchRow extends RowDataPacket {
  branchId: string;
}

/** Address ownership row used during service creation. */
interface AddressRow extends RowDataPacket {
  id: string;
  customerId: string;
  branchId: string;
}

const SERVICE_COLUMNS = `id, customerId, branchId, addressId, planId,
  purchasedPrice, purchasedPlanName, purchasedPlanCode,
  purchasedAt, purchasedBenefitsSummary, status, installationSatisfied, paymentSatisfied,
  overrideApproved, overrideByUserId, overrideReason, overrideApprovedAt,
  activatedAt, version, createdAt, updatedAt`;

/**
 * Maps mysql2 values to the public service model.
 *
 * @param row - Database service row.
 * @returns Service with normalized numeric and nullable fields.
 */
function mapService(row: ServiceRow): Service {
  return {
    id: row.id,
    customerId: row.customerId,
    branchId: row.branchId,
    addressId: row.addressId,
    planId: row.planId,
    purchasedPrice: Number(row.purchasedPrice),
    purchasedPlanName: row.purchasedPlanName,
    purchasedPlanCode: row.purchasedPlanCode,
    purchasedAt: row.purchasedAt,
    purchasedBenefitsSummary: row.purchasedBenefitsSummary ?? undefined,
    status: row.status,
    installationSatisfied:
      row.installationSatisfied === true ||
      row.installationSatisfied === 1 ||
      row.installationSatisfied === "1",
    paymentSatisfied:
      row.paymentSatisfied === true ||
      row.paymentSatisfied === 1 ||
      row.paymentSatisfied === "1",
    overrideApproved:
      row.overrideApproved === true ||
      row.overrideApproved === 1 ||
      row.overrideApproved === "1",
    overrideByUserId: row.overrideByUserId ?? undefined,
    overrideReason: row.overrideReason ?? undefined,
    overrideApprovedAt: row.overrideApprovedAt ?? undefined,
    activatedAt: row.activatedAt ?? undefined,
    version: Number(row.version),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Ensures a customer exists in the requested branch.
 *
 * @param connection - Active transaction connection.
 * @param customerId - Customer primary key.
 * @param branchId - Branch selected by the request context.
 * @throws {AppError} With 403 for another branch or 404 for an unknown ID.
 */
async function lockCustomer(
  connection: PoolConnection,
  customerId: string,
  branchId: string,
): Promise<void> {
  const [rows] = await connection.execute<BranchRow[]>(
    "SELECT branchId FROM customers WHERE id = ? LIMIT 1 FOR UPDATE",
    [customerId],
  );
  if (!rows[0]) throw new AppError("Customer not found.", 404);
  assertBranchOwnership(rows[0].branchId, branchId);
}

/**
 * Creates a service using the current plan values as a grandfathered snapshot.
 *
 * @param branchId - Branch that owns the service, customer, address, and plan.
 * @param actorId - User creating the subscription.
 * @param input - Customer, address, and active plan references.
 * @param ipAddress - Request IP address recorded for auditing.
 * @returns The newly created service snapshot.
 */
export async function createService(
  branchId: string,
  actorId: string,
  input: CreateServiceInput,
  ipAddress: string | null,
): Promise<Service> {
  const connection = await pool.getConnection();
  let transactionStarted = false;

  try {
    const { v4: uuidv4 } = await import("uuid");
    await connection.beginTransaction();
    transactionStarted = true;

    await lockCustomer(connection, input.customerId, branchId);

    const [addresses] = await connection.execute<AddressRow[]>(
      `SELECT a.id, a.customerId, c.branchId
       FROM addresses a
       INNER JOIN customers c ON c.id = a.customerId
       WHERE a.id = ? LIMIT 1 FOR UPDATE`,
      [input.addressId],
    );
    const address = addresses[0];
    if (!address) throw new AppError("Address not found.", 404);
    assertBranchOwnership(address.branchId, branchId);
    if (address.customerId !== input.customerId) {
      throw new AppError("Address does not belong to this customer.", 400);
    }

    const [plans] = await connection.execute<PlanRow[]>(
      `SELECT id, branchId, code, name, baseMonthlyPrice, setupFee,
            benefitsSummary, isActive, status, createdAt, updatedAt
       FROM plans
       WHERE id = ? LIMIT 1 FOR UPDATE`,
      [input.planId],
    );
    const plan = plans[0];
    if (!plan) throw new AppError("Plan not found.", 404);
    assertBranchOwnership(plan.branchId, branchId);
    if (!plan.isActive || plan.status !== "Active") {
      throw new AppError("Only active plans can be purchased.", 400);
    }

    const serviceId = uuidv4();
    await connection.execute<ResultSetHeader>(
      `INSERT INTO services
        (id, customerId, branchId, addressId, planId, purchasedPrice,
         purchasedPlanName, purchasedPlanCode, purchasedBenefitsSummary,
         status, installationSatisfied, paymentSatisfied, overrideApproved,
         purchasedAt, version, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PendingInstallation',
               FALSE, FALSE, FALSE, NOW(), 1, NOW(), NOW())`,
      [
        serviceId,
        input.customerId,
        branchId,
        input.addressId,
        plan.id,
        plan.baseMonthlyPrice,
        plan.name,
        plan.code,
        plan.benefitsSummary ?? null,
      ],
    );

    await createAuditRecord(connection, {
      id: uuidv4(),
      branchId,
      actorId,
      action: "SERVICE_CREATED",
      entityType: "Service",
      entityId: serviceId,
      details: {
        customerId: input.customerId,
        planId: plan.id,
        purchasedPrice: plan.baseMonthlyPrice,
        purchasedPlanCode: plan.code,
      },
      ipAddress,
    });

    const [services] = await connection.execute<ServiceRow[]>(
      `SELECT ${SERVICE_COLUMNS} FROM services
       WHERE id = ? AND branchId = ? LIMIT 1`,
      [serviceId, branchId],
    );
    if (!services[0]) throw new Error("Created service could not be reloaded.");

    await connection.commit();
    transactionStarted = false;
    return mapService(services[0]);
  } catch (error) {
    if (transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("Failed to roll back service creation:", rollbackError);
      }
    }
    throw error;
  } finally {
    connection.release();
  }
}

/**
 * Gets a service only when it belongs to the requested branch.
 *
 * @param serviceId - Service primary key.
 * @param branchId - Branch selected by the request context.
 * @returns Service with its purchase-time plan snapshot.
 * @throws {AppError} With 403 for another branch or 404 for an unknown ID.
 */
export async function getServiceById(
  serviceId: string,
  branchId: string,
): Promise<Service> {
  const [ownershipRows] = await pool.execute<BranchRow[]>(
    "SELECT branchId FROM services WHERE id = ? LIMIT 1",
    [serviceId],
  );
  if (!ownershipRows[0]) throw new AppError("Service not found.", 404);
  assertBranchOwnership(ownershipRows[0].branchId, branchId);

  const [rows] = await pool.execute<ServiceRow[]>(
    `SELECT ${SERVICE_COLUMNS} FROM services
     WHERE id = ? AND branchId = ? LIMIT 1`,
    [serviceId, branchId],
  );
  if (!rows[0]) throw new AppError("Service not found.", 404);
  return mapService(rows[0]);
}

/**
 * Approves a supervisor override and activates the service.
 *
 * @param serviceId - Service primary key.
 * @param branchId - Branch selected by the request context.
 * @param supervisorId - Authenticated supervisor approving the override.
 * @param role - Authenticated role of the approving user.
 * @param reason - Required reason recorded for audit review.
 * @param ipAddress - Request IP address recorded for auditing.
 * @returns The updated active service.
 * @throws {AppError} When role, branch ownership, or service lookup fails.
 */
export async function approveServiceOverride(
  serviceId: string,
  branchId: string,
  supervisorId: string,
  role: string,
  reason: string,
  ipAddress: string | null,
): Promise<Service> {
  if (role !== "Admin" && role !== "OfficeStaff") {
    throw new AppError("Supervisor approval is required.", 403);
  }

  const connection = await pool.getConnection();
  let transactionStarted = false;

  try {
    const { v4: uuidv4 } = await import("uuid");
    await connection.beginTransaction();
    transactionStarted = true;

    const [ownershipRows] = await connection.execute<BranchRow[]>(
      "SELECT branchId FROM services WHERE id = ? LIMIT 1 FOR UPDATE",
      [serviceId],
    );
    if (!ownershipRows[0]) throw new AppError("Service not found.", 404);
    assertBranchOwnership(ownershipRows[0].branchId, branchId);

    await connection.execute<ResultSetHeader>(
      `UPDATE services
       SET overrideApproved = TRUE, overrideByUserId = ?, overrideReason = ?,
           overrideApprovedAt = NOW(), status = 'Active',
           activatedAt = COALESCE(activatedAt, NOW()),
           updatedAt = NOW(), version = version + 1
       WHERE id = ? AND branchId = ?`,
      [supervisorId, reason.trim(), serviceId, branchId],
    );

    await createAuditRecord(connection, {
      id: uuidv4(),
      branchId,
      actorId: supervisorId,
      action: "SERVICE_OVERRIDE_APPROVED",
      entityType: "Service",
      entityId: serviceId,
      details: { reason: reason.trim() },
      ipAddress,
    });

    const [services] = await connection.execute<ServiceRow[]>(
      `SELECT ${SERVICE_COLUMNS} FROM services
       WHERE id = ? AND branchId = ? LIMIT 1`,
      [serviceId, branchId],
    );
    if (!services[0])
      throw new Error("Overridden service could not be reloaded.");

    await connection.commit();
    transactionStarted = false;
    return mapService(services[0]);
  } catch (error) {
    if (transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("Failed to roll back service override:", rollbackError);
      }
    }
    throw error;
  } finally {
    connection.release();
  }
}
