/** A customer service location belonging to one customer and branch. */
export interface Address {
  id: string;
  customerId: string;
  branchId: string;
  street: string;
  city: string;
  state: string;
  postalCode: string;
  addressType: "Installation" | "Billing" | "Both";
  isPrimary: boolean;
  status: "unActive" | "Active";
  createdAt: string;
  updatedAt: string;
}

/** Customer account and its service addresses. */
export interface Customer {
  id: string;
  branchId: string;
  customerNumber: string;
  name: string;
  contactEmail: string;
  phone?: string;
  status: "unActive" | "Active";
  createdAt: string;
  updatedAt: string;
  addresses: Address[];
}

/** Address fields accepted when creating a customer. */
export interface CreateAddressInput {
  street: string;
  city: string;
  state: string;
  postalCode: string;
  addressType: "Installation" | "Billing" | "Both";
}

/** Customer fields accepted when creating a customer. */
export interface CreateCustomerInput {
  customerNumber: string;
  name: string;
  contactEmail: string;
  phone?: string | null;
  address?: CreateAddressInput | null;
}

/** Mutable customer fields accepted by the update endpoint. */
export interface UpdateCustomerInput {
  name: string;
  contactEmail: string;
  phone?: string | null;
}

/** Initial customer lifecycle default. */
export const CUSTOMER_DEFAULTS: Pick<Customer, "status"> = {
  status: "unActive",
};
