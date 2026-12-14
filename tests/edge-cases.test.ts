import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { RowDataPacket } from "mysql2";
import type { InstallationJob } from "../src/models/installationJob.model";
import { AppError } from "../src/services/app-error";
import {
  assertBranchOwnership,
  BRANCH_ACCESS_DENIED_MESSAGE,
  hasInstallationConflict,
  shouldReplayPayment,
} from "../src/services/edge-case-guards";

/** Count row returned by integration-test assertions. */
interface CountRow extends RowDataPacket {
  count: number | string;
}

/** IDs and database pool used to isolate one integration-test fixture. */
interface DatabaseFixture {
  branchId: string;
  otherBranchId: string;
  engineerId: string;
  customerId: string;
  addressId: string;
  planId: string;
  serviceId: string;
  jobId: string;
}

/** Setup values that vary between the integration scenarios. */
interface FixtureOptions {
  jobStatus?: InstallationJob["status"];
  installationSatisfied?: boolean;
}

const runMySqlIntegrationTests =
  process.env.FIELDSYNC_RUN_MYSQL_INTEGRATION === "1";
let testPool: (typeof import("../src/config/db.js"))["pool"] | undefined;

/**
 * Creates isolated branch and service records for an integration scenario.
 *
 * @param options - Optional job and service state for the scenario.
 * @returns Fixture identifiers used by the test and cleanup.
 */
async function createDatabaseFixture(
  options: FixtureOptions = {},
): Promise<DatabaseFixture> {
  const [{ pool }, { v4: uuidv4 }] = await Promise.all([
    import("../src/config/db.js"),
    import("uuid"),
  ]);
  testPool = pool;

  const fixture: DatabaseFixture = {
    branchId: uuidv4(),
    otherBranchId: uuidv4(),
    engineerId: uuidv4(),
    customerId: uuidv4(),
    addressId: uuidv4(),
    planId: uuidv4(),
    serviceId: uuidv4(),
    jobId: uuidv4(),
  };

  try {
    await pool.execute(
      `INSERT INTO branches (id, name, code, region, status)
       VALUES (?, 'Edge Test', ?, 'Test Region', 'Active'),
              (?, 'Other Test', ?, 'Other Region', 'Active')`,
      [
        fixture.branchId,
        `T-${fixture.branchId.slice(0, 8)}`,
        fixture.otherBranchId,
        `O-${fixture.otherBranchId.slice(0, 8)}`,
      ],
    );
    await pool.execute(
      `INSERT INTO users
        (id, branchId, email, passwordHash, fullName, role, isActive, status)
       VALUES (?, ?, ?, 'test-hash', 'Edge Test Engineer', 'FieldEngineer', TRUE, 'Active')`,
      [
        fixture.engineerId,
        fixture.branchId,
        `${fixture.engineerId}@example.test`,
      ],
    );
    await pool.execute(
      `INSERT INTO customers
        (id, branchId, customerNumber, name, contactEmail, status,
         createdAt, updatedAt)
       VALUES (?, ?, ?, 'Edge Test Customer', ?, 'Active', NOW(), NOW())`,
      [
        fixture.customerId,
        fixture.branchId,
        `T-${fixture.customerId.slice(0, 8)}`,
        `${fixture.customerId}@example.test`,
      ],
    );
    await pool.execute(
      `INSERT INTO addresses
        (id, customerId, street, city, state, postalCode, addressType,
         isPrimary, status, createdAt, updatedAt)
       VALUES (?, ?, '1 Test Way', 'Test City', 'TS', '00001', 'Installation',
               TRUE, 'Active', NOW(), NOW())`,
      [fixture.addressId, fixture.customerId],
    );
    await pool.execute(
      `INSERT INTO plans
        (id, branchId, code, name, baseMonthlyPrice, setupFee, benefitsSummary,
         isActive, status, createdAt, updatedAt)
       VALUES (?, ?, ?, 'Edge Test Plan', 49.99, 0, 'Test benefits', TRUE,
               'Active', NOW(), NOW())`,
      [fixture.planId, fixture.branchId, `P-${fixture.planId.slice(0, 8)}`],
    );
    await pool.execute(
      `INSERT INTO services
        (id, customerId, branchId, addressId, planId, purchasedPrice,
         purchasedPlanName, purchasedPlanCode, status, installationSatisfied,
         paymentSatisfied, overrideApproved, version)
       VALUES (?, ?, ?, ?, ?, 49.99, 'Edge Test Plan', 'EDGE-PLAN',
               'PendingInstallation', ?, FALSE, FALSE, 1)`,
      [
        fixture.serviceId,
        fixture.customerId,
        fixture.branchId,
        fixture.addressId,
        fixture.planId,
        options.installationSatisfied ?? false,
      ],
    );
    await pool.execute(
      `INSERT INTO installationJobs
        (id, serviceId, customerId, branchId, addressId, assignedEngineerId,
         status, scheduledDate, version)
       VALUES (?, ?, ?, ?, ?, ?, ?, NOW(), 1)`,
      [
        fixture.jobId,
        fixture.serviceId,
        fixture.customerId,
        fixture.branchId,
        fixture.addressId,
        fixture.engineerId,
        options.jobStatus ?? "Assigned",
      ],
    );

    return fixture;
  } catch (error) {
    await deleteDatabaseFixture(fixture);
    throw error;
  }
}

/**
 * Removes all data created by an integration scenario in foreign-key order.
 *
 * @param fixture - Fixture identifiers to remove.
 */
async function deleteDatabaseFixture(fixture: DatabaseFixture): Promise<void> {
  if (!testPool) return;

  const branchIds = [fixture.branchId, fixture.otherBranchId];
  await testPool.execute(
    "DELETE FROM auditRecords WHERE branchId IN (?, ?)",
    branchIds,
  );
  await testPool.execute(
    "DELETE FROM payments WHERE branchId IN (?, ?)",
    branchIds,
  );
  await testPool.execute(
    "DELETE FROM installationJobs WHERE branchId IN (?, ?)",
    branchIds,
  );
  await testPool.execute(
    "DELETE FROM services WHERE branchId IN (?, ?)",
    branchIds,
  );
  await testPool.execute(
    `DELETE FROM addresses
     WHERE customerId IN (
       SELECT id FROM customers WHERE branchId IN (?, ?)
     )`,
    branchIds,
  );
  await testPool.execute(
    "DELETE FROM customers WHERE branchId IN (?, ?)",
    branchIds,
  );
  await testPool.execute(
    "DELETE FROM plans WHERE branchId IN (?, ?)",
    branchIds,
  );
  await testPool.execute(
    "DELETE FROM users WHERE branchId IN (?, ?)",
    branchIds,
  );
  await testPool.execute("DELETE FROM branches WHERE id IN (?, ?)", branchIds);
}

/**
 * Counts matching rows for one fixture assertion.
 *
 * @param sql - Prepared count query.
 * @param parameters - Bound query parameters.
 * @returns Numeric count.
 */
async function countRows(sql: string, parameters: string[]): Promise<number> {
  if (!testPool)
    throw new Error("Integration database pool is not initialized.");
  const [rows] = await testPool.query<CountRow[]>(sql, parameters);
  return Number(rows[0]?.count ?? 0);
}

/** Verifies that an existing payment is handled as an idempotent replay. */
test("payment idempotency guard recognizes a stored payment", () => {
  assert.equal(shouldReplayPayment({ id: "payment-1" }), true);
  assert.equal(shouldReplayPayment(undefined), false);
});

/** Verifies that status and version changes prevent stale job completion. */
test("installation conflict guard detects cancelled status and stale versions", () => {
  assert.equal(hasInstallationConflict("Cancelled", 4, 4), true);
  assert.equal(hasInstallationConflict("Assigned", 5, 4), true);
  assert.equal(hasInstallationConflict("InProgress", 4, 4), false);
});

/** Verifies that an entity from another branch is rejected with a stable 403. */
test("branch guard reports the required cross-branch denial", () => {
  assert.doesNotThrow(() => assertBranchOwnership("branch-a", "branch-a"));
  assert.throws(
    () => assertBranchOwnership("branch-a", "branch-b"),
    (error: unknown) =>
      error instanceof AppError &&
      error.statusCode === 403 &&
      error.details === BRANCH_ACCESS_DENIED_MESSAGE,
  );
});

test(
  "payment callback duplicate does not repeat service or audit updates",
  { skip: !runMySqlIntegrationTests },
  async () => {
    const fixture = await createDatabaseFixture({
      installationSatisfied: true,
    });
    const { handlePaymentCallback } =
      await import("../src/services/payment.service.js");
    const { v4: uuidv4 } = await import("uuid");
    const idempotencyKey = `payment-${uuidv4()}`;

    try {
      const input = {
        customerId: fixture.customerId,
        serviceId: fixture.serviceId,
        amount: 49.99,
        provider: "edge-test-provider",
        providerTransactionId: `txn-${uuidv4()}`,
        idempotencyKey,
      };
      const first = await handlePaymentCallback(input, fixture.branchId, null);
      const duplicate = await handlePaymentCallback(
        input,
        fixture.branchId,
        null,
      );

      assert.equal(first.status, "processed");
      assert.equal(duplicate.status, "duplicate_resolved");
      assert.equal(
        await countRows(
          "SELECT COUNT(*) AS count FROM payments WHERE idempotencyKey = ?",
          [idempotencyKey],
        ),
        1,
      );
      assert.equal(
        await countRows(
          "SELECT COUNT(*) AS count FROM auditRecords WHERE entityId = ? AND action = 'PAYMENT_RECEIVED'",
          [first.payment.id],
        ),
        1,
      );
    } finally {
      await deleteDatabaseFixture(fixture);
    }
  },
);

test(
  "installation completion replay inserts materials and audits only once",
  { skip: !runMySqlIntegrationTests },
  async () => {
    const fixture = await createDatabaseFixture();
    const { completeJobSync } =
      await import("../src/services/installation.service.js");
    const { v4: uuidv4 } = await import("uuid");

    try {
      const syncData = {
        evidencePhotoUrl: "https://files.example.test/jobs/edge-test.jpg",
        engineerNotes: "Edge test completed.",
        offlineSyncId: uuidv4(),
        completedAt: new Date().toISOString(),
        version: 1,
        materials: [
          { itemType: "Device" as const, itemName: "Test router", quantity: 1 },
        ],
      };
      const first = await completeJobSync(
        fixture.jobId,
        fixture.branchId,
        fixture.engineerId,
        syncData,
        null,
      );
      const duplicate = await completeJobSync(
        fixture.jobId,
        fixture.branchId,
        fixture.engineerId,
        syncData,
        null,
      );

      assert.equal(first.idempotent, false);
      assert.equal(duplicate.idempotent, true);
      assert.equal(
        await countRows(
          "SELECT COUNT(*) AS count FROM jobMaterials WHERE jobId = ?",
          [fixture.jobId],
        ),
        1,
      );
      assert.equal(
        await countRows(
          "SELECT COUNT(*) AS count FROM auditRecords WHERE entityId = ? AND action = 'INSTALLATION_COMPLETED'",
          [fixture.jobId],
        ),
        1,
      );
    } finally {
      await deleteDatabaseFixture(fixture);
    }
  },
);

test(
  "cancelled offline job records a conflict and remains unchanged",
  { skip: !runMySqlIntegrationTests },
  async () => {
    const fixture = await createDatabaseFixture({ jobStatus: "Cancelled" });
    const { completeJobSync } =
      await import("../src/services/installation.service.js");
    const { v4: uuidv4 } = await import("uuid");

    try {
      await assert.rejects(
        completeJobSync(
          fixture.jobId,
          fixture.branchId,
          fixture.engineerId,
          {
            evidencePhotoUrl: "https://files.example.test/jobs/conflict.jpg",
            engineerNotes: "Offline completion after cancellation.",
            offlineSyncId: uuidv4(),
            completedAt: new Date().toISOString(),
            version: 1,
            materials: [],
          },
          null,
        ),
        (error: unknown) =>
          error instanceof AppError && error.statusCode === 409,
      );
      assert.equal(
        await countRows(
          "SELECT COUNT(*) AS count FROM installationJobs WHERE id = ? AND status = 'Cancelled' AND version = 1",
          [fixture.jobId],
        ),
        1,
      );
      assert.equal(
        await countRows(
          "SELECT COUNT(*) AS count FROM auditRecords WHERE entityId = ? AND action = 'OFFLINE_CONFLICT'",
          [fixture.jobId],
        ),
        1,
      );
    } finally {
      await deleteDatabaseFixture(fixture);
    }
  },
);

test(
  "stale offline version records a conflict and leaves the job unchanged",
  { skip: !runMySqlIntegrationTests },
  async () => {
    const fixture = await createDatabaseFixture({ jobStatus: "Assigned" });
    const { completeJobSync } =
      await import("../src/services/installation.service.js");
    const { v4: uuidv4 } = await import("uuid");

    try {
      await assert.rejects(
        completeJobSync(
          fixture.jobId,
          fixture.branchId,
          fixture.engineerId,
          {
            evidencePhotoUrl:
              "https://files.example.test/jobs/stale-version.jpg",
            engineerNotes: "Payload version is stale.",
            offlineSyncId: uuidv4(),
            completedAt: new Date().toISOString(),
            version: 2,
            materials: [],
          },
          null,
        ),
        (error: unknown) =>
          error instanceof AppError && error.statusCode === 409,
      );
      assert.equal(
        await countRows(
          "SELECT COUNT(*) AS count FROM installationJobs WHERE id = ? AND status = 'Assigned' AND version = 1",
          [fixture.jobId],
        ),
        1,
      );
      assert.equal(
        await countRows(
          "SELECT COUNT(*) AS count FROM auditRecords WHERE entityId = ? AND action = 'OFFLINE_CONFLICT'",
          [fixture.jobId],
        ),
        1,
      );
    } finally {
      await deleteDatabaseFixture(fixture);
    }
  },
);

test(
  "customer, service, job, and payment access reject another branch",
  { skip: !runMySqlIntegrationTests },
  async () => {
    const fixture = await createDatabaseFixture();
    const { getCustomerById } =
      await import("../src/services/customer.service.js");
    const { getServiceById } =
      await import("../src/services/service.service.js");
    const { completeJobSync } =
      await import("../src/services/installation.service.js");
    const { handlePaymentCallback } =
      await import("../src/services/payment.service.js");
    const { v4: uuidv4 } = await import("uuid");
    const forbidden = (error: unknown) =>
      error instanceof AppError &&
      error.statusCode === 403 &&
      error.details === BRANCH_ACCESS_DENIED_MESSAGE;

    try {
      await assert.rejects(
        getCustomerById(fixture.customerId, fixture.otherBranchId),
        forbidden,
      );
      await assert.rejects(
        getServiceById(fixture.serviceId, fixture.otherBranchId),
        forbidden,
      );
      await assert.rejects(
        completeJobSync(
          fixture.jobId,
          fixture.otherBranchId,
          fixture.engineerId,
          {
            evidencePhotoUrl: "https://files.example.test/jobs/foreign.jpg",
            engineerNotes: "Cross-branch attempt.",
            offlineSyncId: uuidv4(),
            completedAt: new Date().toISOString(),
            version: 1,
            materials: [],
          },
          null,
        ),
        forbidden,
      );
      await assert.rejects(
        handlePaymentCallback(
          {
            customerId: fixture.customerId,
            serviceId: fixture.serviceId,
            amount: 49.99,
            provider: "edge-test-provider",
            providerTransactionId: `txn-${uuidv4()}`,
            idempotencyKey: `cross-branch-${uuidv4()}`,
          },
          fixture.otherBranchId,
          null,
        ),
        forbidden,
      );
    } finally {
      await deleteDatabaseFixture(fixture);
    }
  },
);

after(async () => {
  if (testPool) await testPool.end();
});
