const assert = require("node:assert/strict");
const test = require("node:test");

const {
  isCompleteJobSyncInput,
  isCreateCustomerInput,
  isPaymentCallbackInput,
} = require("../dist/middleware/validation.middleware.js");

test("customer creation accepts valid customer and address fields", () => {
  assert.equal(
    isCreateCustomerInput({
      customerNumber: "C-1001",
      name: "Northwind",
      contactEmail: "ops@example.com",
      address: {
        street: "10 Main St",
        city: "Seattle",
        state: "WA",
        postalCode: "98101",
        addressType: "Installation",
      },
    }),
    true,
  );
});

test("customer creation rejects missing required fields", () => {
  assert.equal(isCreateCustomerInput({ name: "Northwind" }), false);
});

test("payment callback requires a positive numeric amount and idempotency key", () => {
  const callback = {
    customerId: "44444444-4444-4444-8444-444444444441",
    serviceId: "66666666-6666-4666-8666-666666666661",
    amount: 49.99,
    provider: "example-provider",
    providerTransactionId: "txn-100",
    idempotencyKey: "callback-100",
  };

  assert.equal(isPaymentCallbackInput(callback), true);
  assert.equal(isPaymentCallbackInput({ ...callback, amount: 0 }), false);
});

test("installation sync validates UUID and material fields", () => {
  const sync = {
    evidencePhotoUrl: "https://files.example.com/job.jpg",
    engineerNotes: "Installed and tested",
    offlineSyncId: "f47ac10b-58cc-4372-a567-0e02b2c3d479",
    completedAt: "2026-12-12T10:30:00.000Z",
    version: 1,
    materials: [
      {
        itemType: "Device",
        itemName: "Router",
        serialNumber: "SN-100",
        quantity: 1,
      },
    ],
  };

  assert.equal(isCompleteJobSyncInput(sync), true);
  assert.equal(
    isCompleteJobSyncInput({
      ...sync,
      materials: [{ ...sync.materials[0], quantity: 0 }],
    }),
    false,
  );
});
