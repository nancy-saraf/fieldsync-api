import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../services/customer.service", () => ({
  createCustomer: vi.fn(),
  deleteCustomer: vi.fn(),
  getCustomerById: vi.fn(),
  getCustomers: vi.fn(),
  updateCustomer: vi.fn(),
}));

import {
  createCustomer,
  getCustomers,
} from "../services/customer.service";
import customerRoutes from "../routes/customer.routes";

const app = express();
app.use(express.json());
app.use("/api/customers", customerRoutes);

const customer = {
  id: "44444444-4444-4444-a444-444444444444",
  branchId: "b1111111-1111-4111-a111-111111111111",
  customerNumber: "CUST-TEST-001",
  name: "Test Customer",
  contactEmail: "customer@example.com",
  status: "Active" as const,
  createdAt: "2026-12-15T00:00:00.000Z",
  updatedAt: "2026-12-15T00:00:00.000Z",
  addresses: [],
};

const payload = {
  customerNumber: "CUST-TEST-001",
  name: "Test Customer",
  contactEmail: "customer@example.com",
  phone: "+1-555-0100",
  address: {
    street: "10 Main Street",
    city: "Springfield",
    state: "IL",
    postalCode: "62701",
    addressType: "Installation",
  },
};

describe("customer routes", () => {
  beforeEach(() => {
    vi.mocked(createCustomer).mockReset();
    vi.mocked(getCustomers).mockReset();
  });

  it("returns paginated branch customers", async () => {
    vi.mocked(getCustomers).mockResolvedValue({
      data: [customer],
      pagination: { page: 1, pageSize: 10, total: 1, totalPages: 1 },
    });

    const response = await request(app)
      .get("/api/customers")
      .set("X-Branch-Id", customer.branchId);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      data: [customer],
      pagination: { page: 1, pageSize: 10, total: 1, totalPages: 1 },
    });
    expect(getCustomers).toHaveBeenCalledWith(customer.branchId, 1, 10);
  });

  it("creates a customer with an address", async () => {
    vi.mocked(createCustomer).mockResolvedValue(customer);

    const response = await request(app)
      .post("/api/customers")
      .set("X-Branch-Id", customer.branchId)
      .send(payload);

    expect(response.status).toBe(201);
    expect(response.body).toEqual(customer);
    expect(createCustomer).toHaveBeenCalledWith(
      customer.branchId,
      expect.objectContaining({
        customerNumber: payload.customerNumber,
        name: payload.name,
        contactEmail: payload.contactEmail,
        address: payload.address,
      }),
    );
  });

  it("rejects requests without X-Branch-Id", async () => {
    const response = await request(app).get("/api/customers");

    expect(response.status).toBe(400);
    expect(getCustomers).not.toHaveBeenCalled();
  });
});
