/** Branch that owns customers, users, and operational records. */
export interface Branch {
  id: string;
  name: string;
  code: string;
  region: string;
  status: "unActive" | "Active" | "Suspended";
  createdAt: string;
  updatedAt: string;
}

/** Initial branch lifecycle defaults. */
export const BRANCH_DEFAULTS: Pick<Branch, "status"> = {
  status: "unActive",
};
