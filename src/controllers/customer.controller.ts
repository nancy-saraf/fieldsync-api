import type { Request, RequestHandler } from "express";
import type {
  CreateCustomerInput,
  UpdateCustomerInput,
} from "../models/customer.model";
import type { AuthenticatedRequest } from "../middleware/branch.middleware";
import {
  createCustomer as createCustomerRecord,
  deleteCustomer as deleteCustomerRecord,
  getCustomerById as findCustomerById,
  getCustomers as listCustomers,
  updateCustomer as updateCustomerRecord,
} from "../services/customer.service";
import { AppError } from "../services/app-error";

/**
 * Gets the branch context populated by the branch guard.
 *
 * @param req - Incoming Express request.
 * @returns Current branch ID.
 * @throws {AppError} When no branch context is available.
 */
function requireBranchId(req: Request): string {
  const branchId = (
    req as Partial<AuthenticatedRequest>
  ).currentBranchId?.trim();
  if (!branchId) throw new AppError("Branch context is required.", 400);
  return branchId;
}

/**
 * Reads a single customer ID from the Express route parameters.
 *
 * @param req - Incoming Express request.
 * @returns Customer ID from the route.
 * @throws {AppError} When the route parameter is missing or malformed.
 */
function requireCustomerId(req: Request): string {
  const customerId = req.params.id;
  if (typeof customerId !== "string" || !customerId.trim()) {
    throw new AppError("Customer ID is required.", 400);
  }
  return customerId;
}

/**
 * Parses a positive integer query value with a fallback.
 *
 * @param value - Query value provided by Express.
 * @param fallback - Default when the value is missing or invalid.
 * @returns Positive integer suitable for pagination.
 */
function parsePageValue(value: unknown, fallback: number): number {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/** Creates a customer in the current branch. */
export const createCustomer: RequestHandler = async (req, res) => {
  const customer = await createCustomerRecord(
    requireBranchId(req),
    res.locals.validatedBody as CreateCustomerInput,
  );
  res.status(201).json(customer);
};

/** Lists customers in the current branch with pagination metadata. */
export const getCustomers: RequestHandler = async (req, res) => {
  const branchId = requireBranchId(req);
  const page = parsePageValue(req.query.page, 1);
  const pageSize = Math.min(
    parsePageValue(req.query.pageSize ?? req.query.limit, 10),
    100,
  );
  const customers = await listCustomers(branchId, page, pageSize);
  res.status(200).json(customers);
};

/** Returns one customer and its addresses from the current branch. */
export const getCustomerById: RequestHandler = async (req, res) => {
  const customer = await findCustomerById(
    requireCustomerId(req),
    requireBranchId(req),
  );
  res.status(200).json(customer);
};

/** Updates a customer's editable fields and returns no content. */
export const updateCustomer: RequestHandler = async (req, res) => {
  await updateCustomerRecord(
    requireCustomerId(req),
    requireBranchId(req),
    res.locals.validatedBody as UpdateCustomerInput,
  );
  res.status(204).end();
};

/** Deletes a customer only from the current branch. */
export const deleteCustomer: RequestHandler = async (req, res) => {
  await deleteCustomerRecord(requireCustomerId(req), requireBranchId(req));
  res.status(204).end();
};
