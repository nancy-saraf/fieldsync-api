/** Inventory item consumed or installed during an installation job. */
export interface JobMaterial {
  id: string;
  jobId: string;
  itemType: "Device" | "Cable" | "Connector" | "Hardware";
  itemName: string;
  serialNumber?: string;
  quantity: number;
  createdAt: string;
}
