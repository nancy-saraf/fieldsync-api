import type { Request, RequestHandler } from "express";
import type { AuthenticatedRequest } from "../middleware/branch.middleware";
import type {
  CompleteJobSyncInput,
  InstallationJob,
} from "../models/installationJob.model";
import {
  completeJobSync as completeInstallation,
  getAssignedJobs as listAssignedJobs,
} from "../services/installation.service";
import { AppError } from "../services/app-error";

/**
 * Returns the branch and engineer context provided by the branch guard.
 *
 * @param req - Incoming Express request.
 * @returns Current branch and user IDs.
 * @throws {AppError} When authentication context is missing.
 */
function requireRequestContext(req: Request): {
  branchId: string;
  userId: string;
} {
  const auth = req as Partial<AuthenticatedRequest>;
  const branchId = auth.currentBranchId?.trim();
  const userId = auth.currentUserId?.trim();

  if (!branchId || !userId) {
    throw new AppError("Branch and user context are required.", 400);
  }

  return { branchId, userId };
}

/**
 * Parses a positive integer query value with a default.
 *
 * @param value - Query value provided by Express.
 * @param fallback - Default when the value is missing or invalid.
 * @returns Positive integer suitable for pagination.
 */
function parsePageValue(value: unknown, fallback: number): number {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/** Lists paginated installation jobs assigned to the current engineer. */
export const getAssignedJobs: RequestHandler = async (req, res) => {
  const { branchId, userId } = requireRequestContext(req);
  const page = parsePageValue(req.query.page, 1);
  const pageSize = Math.min(
    parsePageValue(req.query.pageSize ?? req.query.limit, 10),
    100,
  );
  const statusQuery = req.query.status;
  const validStatuses: InstallationJob["status"][] = [
    "unActive",
    "Pending",
    "Assigned",
    "InProgress",
    "Completed",
    "Cancelled",
  ];

  if (
    statusQuery !== undefined &&
    (typeof statusQuery !== "string" ||
      !validStatuses.includes(statusQuery as InstallationJob["status"]))
  ) {
    throw new AppError("Invalid installation job status filter.", 400);
  }

  const status = statusQuery as InstallationJob["status"] | undefined;
  const result = await listAssignedJobs(
    branchId,
    userId,
    page,
    pageSize,
    status,
  );
  res.status(200).json(result);
};

/** Submits an offline installation completion for transactional processing. */
export const completeJobSync: RequestHandler = async (req, res) => {
  const { branchId, userId } = requireRequestContext(req);
  const routeJobId = req.params.jobId;
  const jobId = typeof routeJobId === "string" ? routeJobId : undefined;

  if (!jobId) {
    throw new AppError("jobId is required.", 400);
  }

  const result = await completeInstallation(
    jobId,
    branchId,
    userId,
    res.locals.validatedBody as CompleteJobSyncInput,
    req.ip || null,
  );
  res.status(result.idempotent ? 200 : 201).json(result);
};
