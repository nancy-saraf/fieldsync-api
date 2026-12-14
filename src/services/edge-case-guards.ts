import { AppError } from "./app-error";

/** Safe message used when an entity exists outside the request branch. */
export const BRANCH_ACCESS_DENIED_MESSAGE =
  "Access denied: Resource does not belong to your branch scope.";

/**
 * Ensures a resource belongs to the branch making the request.
 *
 * @param resourceBranchId - Branch recorded on the resource.
 * @param requestBranchId - Branch established for the current request.
 * @throws {AppError} With 403 when the resource belongs to another branch.
 */
export function assertBranchOwnership(
  resourceBranchId: string,
  requestBranchId: string,
): void {
  if (resourceBranchId !== requestBranchId) {
    throw new AppError(
      BRANCH_ACCESS_DENIED_MESSAGE,
      403,
      BRANCH_ACCESS_DENIED_MESSAGE,
    );
  }
}

/**
 * Detects a stale or no-longer-completable installation job.
 *
 * @param status - Current database job status.
 * @param currentVersion - Version read from the database.
 * @param expectedVersion - Version sent by the offline client.
 * @returns True when the client state conflicts with the database state.
 */
export function hasInstallationConflict(
  status: string,
  currentVersion: number,
  expectedVersion: number,
): boolean {
  return (
    (status !== "Assigned" && status !== "InProgress") ||
    currentVersion !== expectedVersion
  );
}

/**
 * Indicates whether a stored payment should be returned as an idempotent replay.
 *
 * @param existingPayment - Stored payment found by its idempotency key.
 * @returns True when processing must stop and return the stored payment.
 */
export function shouldReplayPayment<T>(
  existingPayment: T | undefined,
): existingPayment is T {
  return existingPayment !== undefined;
}
