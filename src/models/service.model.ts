/** Customer service enrollment with purchase-time pricing snapshots. */
export interface Service {
  id: string;
  customerId: string;
  branchId: string;
  addressId: string;
  planId: string;
  purchasedPrice: number;
  purchasedPlanName: string;
  purchasedPlanCode: string;
  purchasedAt: string;
  purchasedBenefitsSummary?: string;
  status:
    | "unActive"
    | "PendingInstallation"
    | "PendingPayment"
    | "Active"
    | "Cancelled";
  installationSatisfied: boolean;
  paymentSatisfied: boolean;
  overrideApproved: boolean;
  overrideByUserId?: string;
  overrideReason?: string;
  overrideApprovedAt?: string;
  activatedAt?: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** Branch-specific service plan used to create purchase-time snapshots. */
export interface Plan {
  id: string;
  branchId: string;
  code: string;
  name: string;
  baseMonthlyPrice: number;
  setupFee: number;
  benefitsSummary?: string;
  isActive: boolean;
  status: "unActive" | "Active" | "Archived";
  createdAt: string;
  updatedAt: string;
}

/** Customer and plan references accepted when creating a service. */
/** Customer and plan references accepted when creating a service. */
export interface CreateServiceInput {
  customerId: string;
  addressId: string;
  planId: string;
}

/** Supervisor explanation required to approve a service override. */
/** Supervisor explanation required to approve a service override. */
export interface ServiceOverrideInput {
  reason: string;
}

/** Initial service activation and satisfaction defaults. */
export const SERVICE_DEFAULTS: Pick<
  Service,
  "status" | "installationSatisfied" | "paymentSatisfied" | "overrideApproved"
> = {
  status: "unActive",
  installationSatisfied: false,
  paymentSatisfied: false,
  overrideApproved: false,
};
