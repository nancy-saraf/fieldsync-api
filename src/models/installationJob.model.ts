/** Installation job assigned to a field engineer. */
export interface InstallationJob {
  id: string;
  serviceId: string;
  customerId: string;
  branchId: string;
  addressId: string;
  assignedEngineerId?: string;
  status:
    | "unActive"
    | "Pending"
    | "Assigned"
    | "InProgress"
    | "Completed"
    | "Cancelled";
  scheduledDate: string;
  completedAt?: string;
  evidencePhotoUrl?: string;
  engineerNotes?: string;
  offlineSyncId?: string;
  syncedAt?: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** Initial installation job lifecycle default. */
export const INSTALLATION_JOB_DEFAULTS: Pick<InstallationJob, "status"> = {
  status: "unActive",
};

/** Material captured by an engineer while completing a job offline. */
export interface InstallationMaterialInput {
  itemType: "Device" | "Cable" | "Connector" | "Hardware";
  itemName: string;
  serialNumber?: string | null;
  quantity: number;
}

/** Payload submitted when synchronizing a completed installation job. */
export interface CompleteJobSyncInput {
  evidencePhotoUrl: string;
  engineerNotes: string;
  offlineSyncId: string;
  completedAt: string;
  version: number;
  materials: InstallationMaterialInput[];
}
