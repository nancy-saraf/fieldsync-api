import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockedPool } = vi.hoisted(() => ({
  mockedPool: {
    execute: vi.fn(),
    getConnection: vi.fn(),
  },
}));

vi.mock("../config/db", () => ({ pool: mockedPool }));

import { pool } from "../config/db";
import paymentRoutes from "../routes/payment.routes";

const app = express();
app.use(express.json());
app.use("/api/payments", paymentRoutes);

const branchId = "b1111111-1111-4111-a111-111111111111";
const input = {
  customerId: "44444444-4444-4444-a444-444444444444",
  serviceId: "66666666-6666-4666-a666-666666666666",
  amount: 49.99,
  provider: "test-provider",
  providerTransactionId: "txn-test-001",
  idempotencyKey: "callback-test-001",
};

describe("POST /api/payments/callback", () => {
  const payments = new Map<string, Record<string, unknown>>();
  const service = {
    id: input.serviceId,
    customerId: input.customerId,
    branchId,
    status: "PendingInstallation",
    installationSatisfied: false,
    overrideApproved: false,
  };

  beforeEach(() => {
    payments.clear();
    vi.mocked(pool.execute).mockReset();
    vi.mocked(pool.getConnection).mockReset();

    vi.mocked(pool.execute).mockImplementation(
      (async (_sql: string, values: unknown[] = []) => {
        const payment = payments.get(String(values[0]));
        return [
          payment ? [{ ...payment, serviceStatus: service.status }] : [],
          [],
        ] as never;
      }) as never,
    );

    const connection = {
      beginTransaction: vi.fn().mockResolvedValue(undefined),
      commit: vi.fn().mockResolvedValue(undefined),
      rollback: vi.fn().mockResolvedValue(undefined),
      release: vi.fn(),
      execute: vi.fn(
        async (sql: string, values: unknown[] = []): Promise<unknown> => {
          if (sql.includes("GET_LOCK")) return [[{ acquired: 1 }], []];
          if (sql.includes("RELEASE_LOCK")) return [[{ released: 1 }], []];

          if (sql.includes("FROM payments") && sql.includes("FOR UPDATE")) {
            const payment = payments.get(String(values[0]));
            return [payment ? [payment] : [], []];
          }

          if (sql.includes("FROM services")) {
            return [[service], []];
          }

          if (sql.includes("INSERT INTO payments")) {
            const [
              id,
              customerId,
              paymentBranchId,
              serviceId,
              amount,
              provider,
              providerTransactionId,
              idempotencyKey,
            ] = values;
            const now = new Date().toISOString();
            const payment = {
              id,
              customerId,
              branchId: paymentBranchId,
              serviceId,
              amount,
              status: "Completed",
              provider,
              providerTransactionId,
              idempotencyKey,
              processedAt: now,
              createdAt: now,
              updatedAt: now,
            };
            payments.set(String(idempotencyKey), payment);
            return [{ affectedRows: 1 }, []];
          }

          if (sql.includes("WHERE id = ? AND branchId = ?")) {
            const payment = [...payments.values()].find(
              (row) => row.id === values[0] && row.branchId === values[1],
            );
            return [payment ? [payment] : [], []];
          }

          return [{ affectedRows: 1 }, []];
        },
      ),
    };

    vi.mocked(pool.getConnection).mockResolvedValue(connection as never);
  });

  it("processes a callback once and resolves an exact duplicate idempotently", async () => {
    const firstResponse = await request(app)
      .post("/api/payments/callback")
      .set("X-Branch-Id", branchId)
      .send(input);

    expect(firstResponse.status).toBe(200);
    expect(firstResponse.body.status).toBe("processed");
    expect(payments.size).toBe(1);

    const duplicateResponse = await request(app)
      .post("/api/payments/callback")
      .set("X-Branch-Id", branchId)
      .send(input);

    expect(duplicateResponse.status).toBe(200);
    expect(duplicateResponse.body.status).toBe("duplicate_resolved");
    expect(duplicateResponse.body.payment.id).toBe(
      firstResponse.body.payment.id,
    );
    expect(payments.size).toBe(1);
    expect(pool.getConnection).toHaveBeenCalledTimes(1);
  });
});
