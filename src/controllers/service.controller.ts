import type { Request, RequestHandler } from "express";
import type { AuthenticatedRequest } from "../middleware/branch.middleware";
import type {
  CreateServiceInput,
  ServiceOverrideInput,
} from "../models/service.model";
import {
  approveServiceOverride,
  createService as createServiceRecord,
  getServiceById as findServiceById,
} from "../services/service.service";
import { AppError } from "../services/app-error";

/**
 * Reads the current branch and user identity established by middleware.
 *
 * @param req - Incoming Express request.
 * @returns Current branch, user, and role.
 * @throws {AppError} When branch or user context is missing.
 */
function requireRequestContext(req: Request): {
  branchId: string;
  userId: string;
  role: string;
} {
  const auth = req as Partial<AuthenticatedRequest>;
  const branchId = auth.currentBranchId?.trim();
  const userId = auth.currentUserId?.trim();
  const role = auth.currentUserRole?.trim();

  if (!branchId || !userId || !role) {
    throw new AppError("Branch and user context are required.", 400);
  }

  return { branchId, userId, role };
}

/**
 * Reads a single service ID from the Express route parameters.
 *
 * @param req - Incoming Express request.
 * @returns Service ID from the route.
 * @throws {AppError} When the parameter is missing or malformed.
 */
function requireServiceId(req: Request): string {
  const serviceId = req.params.id;
  if (typeof serviceId !== "string" || !serviceId.trim()) {
    throw new AppError("Service ID is required.", 400);
  }
  return serviceId;
}

/** Creates a subscription with an immutable purchase-time plan snapshot. */
export const createService: RequestHandler = async (req, res) => {
  const context = requireRequestContext(req);
  const service = await createServiceRecord(
    context.branchId,
    context.userId,
    res.locals.validatedBody as CreateServiceInput,
    req.ip || null,
  );
  res.status(201).json(service);
};

/** Returns a subscription within the current branch. */
export const getServiceById: RequestHandler = async (req, res) => {
  const { branchId } = requireRequestContext(req);
  const service = await findServiceById(requireServiceId(req), branchId);
  res.status(200).json(service);
};

/** Approves a supervisor override and activates the service. */
export const overrideService: RequestHandler = async (req, res) => {
  const context = requireRequestContext(req);
  const service = await approveServiceOverride(
    requireServiceId(req),
    context.branchId,
    context.userId,
    context.role,
    (res.locals.validatedBody as ServiceOverrideInput).reason,
    req.ip || null,
  );
  res.status(200).json(service);
};
