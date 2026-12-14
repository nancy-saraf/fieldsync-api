import type { Request, RequestHandler } from "express";

/** Request fields populated by the branch guard for protected routes. */
export interface AuthenticatedRequest extends Request {
  currentBranchId: string;
  currentUserId: string;
  currentUserRole: string;
}

/**
 * Adds branch and development-user context to a protected request.
 *
 * @remarks Production authentication must verify that the branch header belongs
 * to the authenticated user before trusting this context.
 */
export const branchGuard: RequestHandler = (req, res, next) => {
  const branchId = req.get("x-branch-id")?.trim();

  if (!branchId) {
    res.status(400).json({
      success: false,
      error: "Missing required X-Branch-Id header for branch isolation.",
    });
    return;
  }

  const authenticatedRequest = req as AuthenticatedRequest;
  authenticatedRequest.currentBranchId = branchId;
  authenticatedRequest.currentUserId =
    req.get("x-user-id")?.trim() || "user_dev_01";
  authenticatedRequest.currentUserRole =
    req.get("x-user-role")?.trim() || "FieldEngineer";

  next();
};

/** Backwards-compatible middleware name for the branch guard. */
export const branchMiddleware = branchGuard;
