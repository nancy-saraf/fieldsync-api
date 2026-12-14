import type { Request, RequestHandler } from "express";
import type { AuthenticatedRequest } from "../middleware/branch.middleware";
import type { PaymentCallbackInput } from "../models/payment.model";
import { handlePaymentCallback as processPaymentCallback } from "../services/payment.service";
import { AppError } from "../services/app-error";

/** Reads the current branch established by the branch guard. */
function requireBranchId(req: Request): string {
  const branchId = (
    req as Partial<AuthenticatedRequest>
  ).currentBranchId?.trim();
  if (!branchId) throw new AppError("Branch context is required.", 400);
  return branchId;
}

/** Processes a validated payment-provider callback. */
export const handlePaymentCallback: RequestHandler = async (req, res) => {
  const input = res.locals.validatedBody as PaymentCallbackInput;
  const result = await processPaymentCallback(
    input,
    requireBranchId(req),
    req.ip || null,
  );
  res.status(200).json(result);
};
