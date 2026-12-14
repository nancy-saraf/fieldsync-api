/** Payment transaction associated with a customer service. */
export interface Payment {
  id: string;
  customerId: string;
  branchId: string;
  serviceId: string;
  amount: number;
  status: "unActive" | "Completed" | "Failed";
  provider: string;
  providerTransactionId?: string;
  idempotencyKey: string;
  processedAt?: string;
  createdAt: string;
  updatedAt: string;
}

/** Fields supplied by a payment provider callback. */
export interface PaymentCallbackInput {
  customerId: string;
  serviceId: string;
  amount: number;
  provider: string;
  providerTransactionId: string;
  idempotencyKey: string;
}

/** Initial payment lifecycle default. */
export const PAYMENT_DEFAULTS: Pick<Payment, "status"> = {
  status: "unActive",
};
