/** FieldSync user identity and branch membership. */
export interface User {
  id: string;
  branchId: string;
  email: string;
  passwordHash: string;
  fullName: string;
  role: "Admin" | "OfficeStaff" | "FieldEngineer";
  isActive: boolean;
  status: "unActive" | "Active";
  createdAt: string;
  updatedAt: string;
}

/** Initial user activation defaults. */
export const USER_DEFAULTS: Pick<User, "isActive" | "status"> = {
  isActive: false,
  status: "unActive",
};
