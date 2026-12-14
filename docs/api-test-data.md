# FieldSync API Test Data

Use this guide with the Swagger UI at [http://localhost:7123/api-docs](http://localhost:7123/api-docs). Run the requests sequentially and copy generated IDs from each response where indicated.

## Prerequisites

Apply `001_init_schema.sql` and `002_seed_data.sql` before testing. The sample IDs below are seeded by `002_seed_data.sql`.

In Swagger's **Authorize** dialog, set:

| Header | North demo value |
| --- | --- |
| `X-Branch-Id` | `b1111111-1111-4111-a111-111111111111` |
| `X-User-Id` | `u3333333-3333-4333-b333-333333333333` |

For the supervisor override test, use `X-User-Id: u1111111-1111-4111-b111-111111111111` and set the operation header `X-User-Role` to `Admin`. These are development headers, not production authentication credentials.

## Seeded Records

| Record | ID |
| --- | --- |
| North branch | `b1111111-1111-4111-a111-111111111111` |
| South branch | `b2222222-2222-4222-a222-222222222222` |
| North engineer Dan | `u3333333-3333-4333-b333-333333333333` |
| North admin | `u1111111-1111-4111-b111-111111111111` |
| Acme Corporation | `c1111111-1111-4111-d111-111111111111` |
| Jane Doe | `c2222222-2222-4222-d222-222222222222` |
| John Miller (South) | `c3333333-3333-4333-d333-333333333333` |
| Acme installation address | `a1111111-1111-4111-e111-111111111111` |
| Jane's address | `a3333333-3333-4333-e333-333333333333` |
| North Fiber 100 plan | `p1111111-1111-4111-c111-111111111111` |
| Jane's assigned job | `j2222222-2222-4222-g222-222222222222` |
| Jane's pending service | `s2222222-2222-4222-f222-222222222222` |

## 1. Customer CRUD

Use `POST /api/customers`:

```json
{
  "customerNumber": "N-SWAGGER-20261213-01",
  "name": "Swagger Test Customer",
  "contactEmail": "swagger-test@example.test",
  "phone": "555-0199",
  "address": {
    "street": "99 Test Street",
    "city": "Seattle",
    "state": "WA",
    "postalCode": "98101",
    "addressType": "Installation"
  }
}
```

Copy the returned customer `id`. Repeat the same create request to verify `409 Conflict`. Then test:

1. `GET /api/customers?page=1&pageSize=10`
2. `GET /api/customers/{customerId}`
3. `UPDATE /api/customers/{customerId}` with:

   ```json
   {
     "name": "Swagger Test Customer Updated",
     "contactEmail": "swagger-test@example.test",
     "phone": "555-0198"
   }
   ```

4. `DELETE /api/customers/{customerId}`. This test customer is not linked to a service, so deletion should return `204 No Content`.

## 2. Service Snapshot and Read

Use `POST /api/services` with Jane's seeded customer/address and the seeded Fiber 100 plan:

```json
{
  "customerId": "c2222222-2222-4222-d222-222222222222",
  "addressId": "a3333333-3333-4333-e333-333333333333",
  "planId": "p1111111-1111-4111-c111-111111111111"
}
```

Copy the response `id` as `SERVICE_ID`. The response should snapshot the plan's current `$49.99` monthly price and plan details. Test `GET /api/services/{SERVICE_ID}`. The seeded Jane subscription is also available as `s2222222-2222-4222-f222-222222222222`.

## 3. Supervisor Override

Create a second service with the same service request body, then call `POST /api/services/{overrideServiceId}/override` with `X-User-Id: u1111111-1111-4111-b111-111111111111` and `X-User-Role: Admin`:

```json
{
  "reason": "Swagger supervisor override test"
}
```

Expected response: `200 OK`, service status `Active`, and `overrideApproved: true`. Switch the headers back to the North engineer before continuing.

## 4. Payment Callback and Idempotency

Use `POST /api/payments/callback` for Jane's seeded `s2222222-2222-4222-f222-222222222222` service:

```json
{
  "customerId": "c2222222-2222-4222-d222-222222222222",
  "serviceId": "s2222222-2222-4222-f222-222222222222",
  "amount": 49.99,
  "provider": "swagger-test",
  "providerTransactionId": "txn-swagger-20261213-01",
  "idempotencyKey": "swagger-payment-20261213-01"
}
```

The first call should return `200 OK` with `status: "processed"`. Repeat the exact request to check that it returns `status: "duplicate_resolved"` without adding another payment or repeating service updates.

## 5. Installation Worklist and Offline Sync

The supplied seed data includes Jane's assigned job `j2222222-2222-4222-g222-222222222222` (version `1`). Authorize as North engineer `u3333333-3333-4333-b333-333333333333`. Use `GET /api/installation-jobs?page=1&pageSize=10&status=Assigned`, then call `POST /api/installation-jobs/j2222222-2222-4222-g222-222222222222/complete-sync`:

```json
{
  "evidencePhotoUrl": "https://example.test/router-install.jpg",
  "engineerNotes": "Installed and tested.",
  "offlineSyncId": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
  "completedAt": "2026-12-13T10:30:00.000Z",
  "version": 1,
  "materials": [
    {
      "itemType": "Device",
      "itemName": "Router",
      "serialNumber": "ROUTER-SWAGGER-01",
      "quantity": 1
    }
  ]
}
```

Use the job's actual current `version` if it is not `1`. A new completion should return `201 Created` with `idempotent: false`. Repeat the same payload and `offlineSyncId`; it should return `200 OK` with `idempotent: true`.

To test the conflict path, submit the completed job again with a **different valid UUID** as `offlineSyncId`, for example `c6c346a8-977e-4e31-bd8a-203dd93711bb`. It should return `409 Conflict`, leave the job unchanged, and create an `OFFLINE_CONFLICT` audit record.

## 6. Branch Isolation

Keep the North demo customer ID and change only `X-Branch-Id` to the South branch:

- `X-Branch-Id`: `b2222222-2222-4222-a222-222222222222`
- `X-User-Id`: `u6666666-6666-4666-b666-666666666666`

Call `GET /api/customers/c1111111-1111-4111-d111-111111111111`. Expected response: `403 Forbidden` with `Access denied: Resource does not belong to your branch scope.`

## Example Responses

IDs and timestamps below are illustrative. Use the values returned by your own requests when chaining the tests.

### Customer Created (`201`)

```json
{
  "id": "generated-customer-uuid",
  "branchId": "b1111111-1111-4111-a111-111111111111",
  "customerNumber": "N-SWAGGER-20261213-01",
  "name": "Swagger Test Customer",
  "contactEmail": "swagger-test@example.test",
  "phone": "555-0199",
  "status": "unActive",
  "createdAt": "2026-12-13T10:00:00.000Z",
  "updatedAt": "2026-12-13T10:00:00.000Z",
  "addresses": [
    {
      "id": "generated-address-uuid",
      "customerId": "generated-customer-uuid",
      "branchId": "b1111111-1111-4111-a111-111111111111",
      "street": "99 Test Street",
      "city": "Seattle",
      "state": "WA",
      "postalCode": "98101",
      "addressType": "Installation",
      "isPrimary": true,
      "status": "unActive",
      "createdAt": "2026-12-13T10:00:00.000Z",
      "updatedAt": "2026-12-13T10:00:00.000Z"
    }
  ]
}
```

### Customer List (`200`)

```json
{
  "data": [
    {
      "id": "c2222222-2222-4222-d222-222222222222",
      "branchId": "b1111111-1111-4111-a111-111111111111",
      "customerNumber": "CUST-2026-0002",
      "name": "Jane Doe",
      "contactEmail": "jane.doe@gmail.com",
      "phone": "+1-555-014-9988",
      "status": "Active",
      "addresses": []
    }
  ],
  "pagination": {
    "page": 1,
    "pageSize": 10,
    "total": 1,
    "totalPages": 1
  }
}
```

### Service Created (`201`)

```json
{
  "id": "generated-service-uuid",
  "customerId": "c2222222-2222-4222-d222-222222222222",
  "branchId": "b1111111-1111-4111-a111-111111111111",
  "addressId": "a3333333-3333-4333-e333-333333333333",
  "planId": "p1111111-1111-4111-c111-111111111111",
  "purchasedPrice": 49.99,
  "purchasedPlanName": "Fiber Essential 100M",
  "purchasedPlanCode": "FIBER-100",
  "purchasedAt": "2026-12-13T10:00:00.000Z",
  "purchasedBenefitsSummary": "100 Mbps Unlimited, Standard Wi-Fi Router, Next-Business-Day Field Support",
  "status": "PendingInstallation",
  "installationSatisfied": false,
  "paymentSatisfied": false,
  "overrideApproved": false,
  "version": 1,
  "createdAt": "2026-12-13T10:00:00.000Z",
  "updatedAt": "2026-12-13T10:00:00.000Z"
}
```

### Payment Callback (`200`)

First request:

```json
{
  "status": "processed",
  "payment": {
    "id": "generated-payment-uuid",
    "customerId": "c2222222-2222-4222-d222-222222222222",
    "branchId": "b1111111-1111-4111-a111-111111111111",
    "serviceId": "s2222222-2222-4222-f222-222222222222",
    "amount": 49.99,
    "status": "Completed",
    "provider": "swagger-test",
    "providerTransactionId": "txn-swagger-20261213-01",
    "idempotencyKey": "swagger-payment-20261213-01"
  },
  "paymentStatus": "Completed",
  "serviceId": "s2222222-2222-4222-f222-222222222222",
  "serviceStatus": "PendingInstallation"
}
```

Repeating the same idempotency key returns the stored record with `"status": "duplicate_resolved"`; it does not create another payment.

### Installation Completion (`201`)

```json
{
  "job": {
    "id": "j2222222-2222-4222-g222-222222222222",
    "serviceId": "s2222222-2222-4222-f222-222222222222",
    "customerId": "c2222222-2222-4222-d222-222222222222",
    "branchId": "b1111111-1111-4111-a111-111111111111",
    "addressId": "a3333333-3333-4333-e333-333333333333",
    "assignedEngineerId": "u3333333-3333-4333-b333-333333333333",
    "status": "Completed",
    "scheduledDate": "2026-12-14T09:00:00.000Z",
    "completedAt": "2026-12-13T10:30:00.000Z",
    "evidencePhotoUrl": "https://example.test/router-install.jpg",
    "engineerNotes": "Installed and tested.",
    "offlineSyncId": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
    "syncedAt": "2026-12-13T10:30:01.000Z",
    "version": 2
  },
  "serviceActivated": true,
  "idempotent": false
}
```

An identical sync replay returns `200 OK` with `idempotent: true`. A new sync ID against a completed job returns `409 Conflict` and includes details such as current status, current version, and expected version.

### Standard Error (`403`)

```json
{
  "success": false,
  "error": "Access denied: Resource does not belong to your branch scope.",
  "details": "Access denied: Resource does not belong to your branch scope."
}
```
