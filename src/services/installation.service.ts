import type { ResultSetHeader, RowDataPacket } from "mysql2";
import type { PoolConnection } from "mysql2/promise";
import type {
  CompleteJobSyncInput,
  InstallationJob,
} from "../models/installationJob.model";
import { pool } from "../config/db";
import { createAuditRecord } from "./audit.service";
import { AppError } from "./app-error";
import {
  assertBranchOwnership,
  hasInstallationConflict,
} from "./edge-case-guards";

/** Database representation of an installation job. */
interface InstallationJobRow extends RowDataPacket {
  id: string;
  serviceId: string;
  customerId: string;
  branchId: string;
  addressId: string;
  assignedEngineerId: string | null;
  status: InstallationJob["status"];
  scheduledDate: string;
  completedAt: string | null;
  evidencePhotoUrl: string | null;
  engineerNotes: string | null;
  offlineSyncId: string | null;
  syncedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** Installation job plus the current linked-service status. */
interface JobWithServiceStatusRow extends InstallationJobRow {
  serviceStatus: string | null;
}

/** Linked service state needed to decide whether installation activates it. */
interface ServiceRow extends RowDataPacket {
  status: string;
  paymentSatisfied: boolean | number | string;
  overrideApproved: boolean | number | string;
}

/** Linked service status returned during idempotent retries. */
interface ServiceStatusRow extends RowDataPacket {
  status: string;
}

/** Paginated count returned by MySQL. */
interface CountRow extends RowDataPacket {
  total: number | string;
}

/** Branch value returned when a job ID is outside the current branch. */
interface JobBranchRow extends RowDataPacket {
  branchId: string;
}

/** Data returned after completing or replaying a sync request. */
export interface CompleteJobSyncResult {
  job: InstallationJob;
  serviceActivated: boolean;
  idempotent: boolean;
}

const JOB_COLUMNS = `id, serviceId, customerId, branchId, addressId,
  assignedEngineerId, status, scheduledDate, completedAt, evidencePhotoUrl,
  engineerNotes, offlineSyncId, syncedAt, version, createdAt, updatedAt`;

const JOB_WITH_SERVICE_STATUS_COLUMNS = "j.*, s.status AS serviceStatus";

const JOB_BY_SYNC_ID_QUERY = `
  SELECT ${JOB_WITH_SERVICE_STATUS_COLUMNS}
  FROM installationJobs j
  LEFT JOIN services s ON s.id = j.serviceId AND s.branchId = j.branchId
  WHERE j.offlineSyncId = ? AND j.branchId = ?
  LIMIT 1`;

const JOB_BY_ID_QUERY = `
  SELECT ${JOB_WITH_SERVICE_STATUS_COLUMNS}
  FROM installationJobs j
  LEFT JOIN services s ON s.id = j.serviceId AND s.branchId = j.branchId
  WHERE j.id = ? AND j.branchId = ?
  LIMIT 1`;

/**
 * Maps a database job row to the public installation job model.
 *
 * @param row - Database row containing nullable optional job fields.
 * @returns Public job representation.
 */
function mapJob(row: InstallationJobRow): InstallationJob {
  return {
    id: row.id,
    serviceId: row.serviceId,
    customerId: row.customerId,
    branchId: row.branchId,
    addressId: row.addressId,
    assignedEngineerId: row.assignedEngineerId ?? undefined,
    status: row.status,
    scheduledDate: row.scheduledDate,
    completedAt: row.completedAt ?? undefined,
    evidencePhotoUrl: row.evidencePhotoUrl ?? undefined,
    engineerNotes: row.engineerNotes ?? undefined,
    offlineSyncId: row.offlineSyncId ?? undefined,
    syncedAt: row.syncedAt ?? undefined,
    version: Number(row.version),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Normalizes MySQL boolean values returned as booleans, numbers, or strings.
 *
 * @param value - Value returned by mysql2 for a boolean column.
 * @returns True when the stored value is enabled.
 */
function isDatabaseTrue(value: boolean | number | string): boolean {
  return value === true || value === 1 || value === "1";
}

/**
 * Lists an engineer's installation jobs within a single branch.
 *
 * @param branchId - Branch that owns the jobs.
 * @param engineerId - Engineer whose assignments are listed.
 * @param page - One-based page number.
 * @param pageSize - Maximum records per page.
 * @param status - Optional job status filter.
 * @returns Jobs and pagination metadata.
 */
export async function getAssignedJobs(
  branchId: string,
  engineerId: string,
  page: number,
  pageSize: number,
  status?: InstallationJob["status"],
): Promise<{
  jobs: InstallationJob[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}> {
  const offset = (page - 1) * pageSize;
  const statusFilter = status ? " AND status = ?" : "";
  const listParameters = status
    ? [branchId, engineerId, status, pageSize, offset]
    : [branchId, engineerId, pageSize, offset];
  const countParameters = status
    ? [branchId, engineerId, status]
    : [branchId, engineerId];
  const [jobs] = await pool.execute<InstallationJobRow[]>(
    `SELECT ${JOB_COLUMNS}
     FROM installationJobs
     WHERE branchId = ? AND assignedEngineerId = ?${statusFilter}
     ORDER BY scheduledDate ASC, createdAt DESC
     LIMIT ? OFFSET ?`,
    listParameters,
  );
  const [countRows] = await pool.execute<CountRow[]>(
    `SELECT COUNT(*) AS total
     FROM installationJobs
     WHERE branchId = ? AND assignedEngineerId = ?${statusFilter}`,
    countParameters,
  );
  const total = Number(countRows[0]?.total ?? 0);

  return {
    jobs: jobs.map(mapJob),
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
}

/**
 * Completes an installation job reported by an offline field engineer.
 * Handles sync idempotency, materials tracking, auditing, and service activation.
 *
 * @param jobId - Unique ID of the installation job.
 * @param branchId - Isolated branch ID of the acting user.
 * @param engineerId - Authenticated engineer submitting the sync.
 * @param syncData - Validated payload submitted by the engineer's device.
 * @param ipAddress - Request IP address recorded for auditing.
 * @returns Updated job and whether its service is active.
 * @throws {AppError} If the job is missing or its current status conflicts.
 */
export async function completeJobSync(
  jobId: string,
  branchId: string,
  engineerId: string,
  syncData: CompleteJobSyncInput,
  ipAddress: string | null,
): Promise<CompleteJobSyncResult> {
  const [existingJobs] = await pool.execute<JobWithServiceStatusRow[]>(
    JOB_BY_SYNC_ID_QUERY,
    [syncData.offlineSyncId, branchId],
  );

  if (existingJobs[0]) {
    return {
      job: mapJob(existingJobs[0]),
      serviceActivated: existingJobs[0].serviceStatus === "Active",
      idempotent: true,
    };
  }

  const { v4: uuidv4 } = await import("uuid");
  const connection = await pool.getConnection();
  let transactionStarted = false;

  try {
    await connection.beginTransaction();
    transactionStarted = true;

    const [duplicateJobs] = await connection.execute<InstallationJobRow[]>(
      `SELECT ${JOB_COLUMNS}
       FROM installationJobs
       WHERE offlineSyncId = ? AND branchId = ?
       LIMIT 1 FOR UPDATE`,
      [syncData.offlineSyncId, branchId],
    );

    if (duplicateJobs[0]) {
      const [serviceRows] = await connection.execute<ServiceStatusRow[]>(
        "SELECT status FROM services WHERE id = ? AND branchId = ? LIMIT 1",
        [duplicateJobs[0].serviceId, branchId],
      );
      await connection.commit();
      transactionStarted = false;

      return {
        job: mapJob(duplicateJobs[0]),
        serviceActivated: serviceRows[0]?.status === "Active",
        idempotent: true,
      };
    }

    const [jobRows] = await connection.execute<InstallationJobRow[]>(
      `SELECT ${JOB_COLUMNS}
       FROM installationJobs
       WHERE id = ? AND branchId = ?
       LIMIT 1 FOR UPDATE`,
      [jobId, branchId],
    );
    const job = jobRows[0];

    if (!job) {
      const [jobBranchRows] = await connection.execute<JobBranchRow[]>(
        "SELECT branchId FROM installationJobs WHERE id = ? LIMIT 1",
        [jobId],
      );

      if (jobBranchRows[0]) {
        assertBranchOwnership(jobBranchRows[0].branchId, branchId);
      }
      throw new AppError("Installation job not found.", 404);
    }

    if (hasInstallationConflict(job.status, job.version, syncData.version)) {
      const conflictDetails = {
        reason: "Job status or version changed while the engineer was offline.",
        currentStatus: job.status,
        currentVersion: job.version,
        expectedVersion: syncData.version,
        statusConflict:
          job.status !== "Assigned" && job.status !== "InProgress",
        versionConflict: job.version !== syncData.version,
        attemptedOfflineSyncId: syncData.offlineSyncId,
        attemptedCompletedAt: syncData.completedAt,
        attemptedEvidencePhotoUrl: syncData.evidencePhotoUrl,
        attemptedEngineerNotes: syncData.engineerNotes,
        attemptedMaterials: syncData.materials,
        engineerId,
      };

      await createAuditRecord(connection, {
        id: uuidv4(),
        branchId,
        actorId: engineerId,
        action: "OFFLINE_CONFLICT",
        entityType: "InstallationJob",
        entityId: job.id,
        details: conflictDetails,
        ipAddress,
      });
      await connection.commit();
      transactionStarted = false;

      throw new AppError(
        "Offline completion conflicts with the current job status.",
        409,
        conflictDetails,
      );
    }

    const [serviceRows] = await connection.execute<ServiceRow[]>(
      `SELECT status, paymentSatisfied, overrideApproved
       FROM services
       WHERE id = ? AND branchId = ?
       LIMIT 1 FOR UPDATE`,
      [job.serviceId, branchId],
    );
    const service = serviceRows[0];

    if (!service) {
      throw new Error(
        "Installation job references a missing service in its branch.",
      );
    }

    const serviceActivated =
      service.status === "Active" ||
      isDatabaseTrue(service.paymentSatisfied) ||
      isDatabaseTrue(service.overrideApproved);

    const [completionUpdate] = await connection.execute<ResultSetHeader>(
      `UPDATE installationJobs
       SET status = 'Completed', completedAt = ?, evidencePhotoUrl = ?,
           engineerNotes = ?, offlineSyncId = ?, syncedAt = NOW(),
           updatedAt = NOW(), version = version + 1
       WHERE id = ? AND branchId = ? AND version = ?
         AND status IN ('Assigned', 'InProgress')`,
      [
        syncData.completedAt,
        syncData.evidencePhotoUrl,
        syncData.engineerNotes,
        syncData.offlineSyncId,
        job.id,
        branchId,
        syncData.version,
      ],
    );

    if (completionUpdate.affectedRows !== 1) {
      const conflictDetails = {
        reason: "Job status or version changed during completion.",
        currentStatus: job.status,
        currentVersion: job.version,
        expectedVersion: syncData.version,
      };
      await createAuditRecord(connection, {
        id: uuidv4(),
        branchId,
        actorId: engineerId,
        action: "OFFLINE_CONFLICT",
        entityType: "InstallationJob",
        entityId: job.id,
        details: conflictDetails,
        ipAddress,
      });
      await connection.commit();
      transactionStarted = false;
      throw new AppError(
        "Offline completion conflicts with the current job status or version.",
        409,
        conflictDetails,
      );
    }

    await insertJobMaterials(
      connection,
      job.id,
      branchId,
      syncData.materials,
      uuidv4,
    );
    await updateLinkedService(
      connection,
      job.serviceId,
      branchId,
      syncData.completedAt,
    );
    await createAuditRecord(connection, {
      id: uuidv4(),
      branchId,
      actorId: engineerId,
      action: "INSTALLATION_COMPLETED",
      entityType: "InstallationJob",
      entityId: job.id,
      details: {
        offlineSyncId: syncData.offlineSyncId,
        completedAt: syncData.completedAt,
        materialCount: syncData.materials.length,
        serviceActivated,
      },
      ipAddress,
    });

    const [updatedJobs] = await connection.execute<JobWithServiceStatusRow[]>(
      JOB_BY_ID_QUERY,
      [job.id, branchId],
    );
    const updatedJob = updatedJobs[0];

    if (!updatedJob) {
      throw new Error("Completed installation job could not be reloaded.");
    }

    await connection.commit();
    transactionStarted = false;

    return { job: mapJob(updatedJob), serviceActivated, idempotent: false };
  } catch (error) {
    if (transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error(
          "Failed to roll back installation transaction:",
          rollbackError,
        );
      }
    }
    throw error;
  } finally {
    connection.release();
  }
}

/**
 * Inserts validated materials only when the owning job belongs to the branch.
 *
 * @param connection - Active transaction connection.
 * @param jobId - Installation job receiving the materials.
 * @param branchId - Branch that must own the job.
 * @param materials - Validated material entries.
 * @param createId - UUID factory used for material primary keys.
 */
async function insertJobMaterials(
  connection: PoolConnection,
  jobId: string,
  branchId: string,
  materials: CompleteJobSyncInput["materials"],
  createId: () => string,
): Promise<void> {
  for (const material of materials) {
    await connection.execute<ResultSetHeader>(
      `INSERT INTO jobMaterials
        (id, jobId, itemType, itemName, serialNumber, quantity, createdAt)
       SELECT ?, installationJobs.id, ?, ?, ?, ?, NOW()
       FROM installationJobs
       WHERE installationJobs.id = ? AND installationJobs.branchId = ?`,
      [
        createId(),
        material.itemType,
        material.itemName.trim(),
        material.serialNumber?.trim() || null,
        material.quantity,
        jobId,
        branchId,
      ],
    );
  }
}

/**
 * Marks installation as satisfied and activates eligible services.
 *
 * @param connection - Active transaction connection.
 * @param serviceId - Linked service primary key.
 * @param branchId - Branch that must own the service.
 * @param completedAt - Completion timestamp used when activating the service.
 */
async function updateLinkedService(
  connection: PoolConnection,
  serviceId: string,
  branchId: string,
  completedAt: string,
): Promise<void> {
  await connection.execute<ResultSetHeader>(
    `UPDATE services
     SET installationSatisfied = TRUE,
         status = CASE
           WHEN paymentSatisfied = TRUE OR overrideApproved = TRUE THEN 'Active'
           ELSE status
         END,
         activatedAt = CASE
           WHEN paymentSatisfied = TRUE OR overrideApproved = TRUE
             THEN COALESCE(activatedAt, ?)
           ELSE activatedAt
         END,
         updatedAt = NOW(), version = version + 1
     WHERE id = ? AND branchId = ?`,
    [completedAt, serviceId, branchId],
  );
}
