import type { RequestHandler } from "express";
import type {
  CreateCustomerInput,
  UpdateCustomerInput,
} from "../models/customer.model";
import type { CompleteJobSyncInput } from "../models/installationJob.model";
import type { PaymentCallbackInput } from "../models/payment.model";
import type {
  CreateServiceInput,
  ServiceOverrideInput,
} from "../models/service.model";

/** Type guard used to validate an incoming request body. */
export type BodyValidator<T> = (value: unknown) => value is T;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MATERIAL_TYPES = ["Device", "Cable", "Connector", "Hardware"] as const;
const ADDRESS_TYPES = ["Installation", "Billing", "Both"] as const;

/** Checks whether a value is a non-array object. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Checks whether a string contains a non-whitespace character. */
export function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/** Checks a basic email address format without performing mailbox verification. */
function isEmail(value: unknown): value is string {
  return (
    isNonEmptyString(value) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
  );
}

/** Checks whether a value is a UUID in a supported RFC version. */
function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

/** Validates the optional address accepted by customer creation. */
function isCreateAddressInput(
  value: unknown,
): value is NonNullable<CreateCustomerInput["address"]> {
  if (!isRecord(value)) return false;

  const requiredFields = [
    "street",
    "city",
    "state",
    "postalCode",
    "addressType",
  ];
  return (
    requiredFields.every((field) => isNonEmptyString(value[field])) &&
    ADDRESS_TYPES.includes(value.addressType as (typeof ADDRESS_TYPES)[number])
  );
}

/** Validates a customer creation payload. */
export function isCreateCustomerInput(
  value: unknown,
): value is CreateCustomerInput {
  if (!isRecord(value)) return false;

  return (
    isNonEmptyString(value.customerNumber) &&
    isNonEmptyString(value.name) &&
    isEmail(value.contactEmail) &&
    (value.phone === undefined ||
      value.phone === null ||
      typeof value.phone === "string") &&
    (value.address === undefined ||
      value.address === null ||
      isCreateAddressInput(value.address))
  );
}

/** Validates mutable customer fields accepted by the update endpoint. */
export function isUpdateCustomerInput(
  value: unknown,
): value is UpdateCustomerInput {
  if (!isRecord(value)) return false;

  return (
    isNonEmptyString(value.name) &&
    isEmail(value.contactEmail) &&
    (value.phone === undefined ||
      value.phone === null ||
      typeof value.phone === "string")
  );
}

/** Validates the fields expected from a payment provider callback. */
export function isPaymentCallbackInput(
  value: unknown,
): value is PaymentCallbackInput {
  if (!isRecord(value)) return false;

  return (
    isNonEmptyString(value.customerId) &&
    isNonEmptyString(value.serviceId) &&
    typeof value.amount === "number" &&
    Number.isFinite(value.amount) &&
    value.amount > 0 &&
    isNonEmptyString(value.provider) &&
    isNonEmptyString(value.providerTransactionId) &&
    isNonEmptyString(value.idempotencyKey)
  );
}

/** Validates the customer, address, and plan references for a new service. */
export function isCreateServiceInput(
  value: unknown,
): value is CreateServiceInput {
  if (!isRecord(value)) return false;

  return (
    isNonEmptyString(value.customerId) &&
    isNonEmptyString(value.addressId) &&
    isNonEmptyString(value.planId)
  );
}

/** Validates the supervisor's required explanation for a service override. */
export function isServiceOverrideInput(
  value: unknown,
): value is ServiceOverrideInput {
  return isRecord(value) && isNonEmptyString(value.reason);
}

/** Validates one material entry in an installation completion payload. */
function isInstallationMaterialInput(
  value: unknown,
): value is CompleteJobSyncInput["materials"][number] {
  if (!isRecord(value)) return false;

  return (
    MATERIAL_TYPES.includes(
      value.itemType as (typeof MATERIAL_TYPES)[number],
    ) &&
    isNonEmptyString(value.itemName) &&
    (value.serialNumber === undefined ||
      value.serialNumber === null ||
      typeof value.serialNumber === "string") &&
    typeof value.quantity === "number" &&
    Number.isInteger(value.quantity) &&
    value.quantity > 0
  );
}

/** Validates an offline installation completion payload. */
export function isCompleteJobSyncInput(
  value: unknown,
): value is CompleteJobSyncInput {
  if (!isRecord(value)) return false;

  return (
    isNonEmptyString(value.evidencePhotoUrl) &&
    typeof value.engineerNotes === "string" &&
    typeof value.offlineSyncId === "string" &&
    UUID_PATTERN.test(value.offlineSyncId) &&
    typeof value.completedAt === "string" &&
    !Number.isNaN(Date.parse(value.completedAt)) &&
    typeof value.version === "number" &&
    Number.isInteger(value.version) &&
    value.version > 0 &&
    Array.isArray(value.materials) &&
    value.materials.every(isInstallationMaterialInput)
  );
}

/**
 * Rejects invalid request bodies and exposes valid bodies to controllers.
 *
 * @param validator - Type guard for the request body.
 * @param message - Safe validation message returned to the caller.
 * @returns Express middleware that validates and stores the body in res.locals.
 */
export function validateBody<T>(
  validator: BodyValidator<T>,
  message: string,
): RequestHandler {
  return (req, res, next) => {
    if (!validator(req.body)) {
      res.status(400).json({ success: false, error: message });
      return;
    }

    res.locals.validatedBody = req.body;
    next();
  };
}
