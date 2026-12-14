# FieldSync API

## Overview

FieldSync is a Node.js and Express API for branch-scoped customer records, field installation jobs, and service payments. It uses MySQL through `mysql2/promise` and keeps HTTP handling separate from database and business logic.

## Architecture and Key Rules

- `src/controllers` validates HTTP context, delegates work, and selects response codes. Controllers do not contain SQL.
- `src/services` owns business rules, prepared SQL statements, transactions, and audit writes.
- `src/routes/api.router.ts` combines route groups; `src/index.ts` configures and starts Express.
- Customer, service, installation, and payment routes require `X-Branch-Id` and `X-User-Id` context. Entity reads and mutations verify branch ownership. The current branch middleware is a development context injector; production authentication must verify that the requested branch belongs to the authenticated user.
- Installation completion uses `offlineSyncId` for retries and performs job, material, service, and audit changes transactionally.
- Payment callbacks use `idempotencyKey` and a MySQL advisory lock to serialize concurrent callbacks before transactional writes.
- Services retain purchase-time `purchasedPrice`, `purchasedPlanName`, `purchasedPlanCode`, and benefits snapshots. Do not recalculate existing customer pricing from a later plan price; this preserves grandfathered pricing.
- Errors use `{ "success": false, "error": "...", "details": ... }`. Unexpected database errors are logged server-side and return a generic 500 response.

## Prerequisites

- Node.js 20 or newer
- MySQL 8.x
- MySQL Workbench (optional, for local database setup)

## Local Setup

1. Install dependencies:

   ```sh
   npm install
   ```

2. Apply the schema and development seed from MySQL Workbench or the CLI, in order:

   ```sh
   mysql -u root -p < src/config/migrations/001_init_schema.sql
   mysql -u root -p fieldsync_db < src/config/migrations/002_seed_data.sql
   ```

   The seed includes demo identities with placeholder password hashes; replace them before using authentication in a shared environment.

3. Copy `.env.example` to `.env` and set the local MySQL credentials. The example uses the development `root`/`root` credentials; do not use them outside a local environment. `.env` is ignored by Git.

4. Start the API:

   ```sh
   npm run dev
   ```

   The default port is `7123`. The server logs its URL and `GET /health` URL at startup.

5. In Workbench, connect to `127.0.0.1:3306`, select `fieldsync_db`, and verify the tables required by the API exist: `branches`, `users`, `customers`, `addresses`, `plans`, `services`, `installationJobs`, `jobMaterials`, `payments`, and `auditRecords`.

Build and run the validation tests with:

```sh
npm run build
npm test
```

## API Catalog

Protected customer and installation routes require `X-Branch-Id`. Error responses use the standard error envelope described above.

For seeded IDs and sequential Swagger requests, see the [API test data guide](docs/api-test-data.md).

| Method | Endpoint | Purpose | Example body |
| --- | --- | --- | --- |
| `GET` | `/health` | Liveness check | None |
| `GET` | `/api/customers?page=1&pageSize=10` | List branch customers and addresses | None |
| `POST` | `/api/customers` | Create customer and optional primary address | `{"customerNumber":"C-1001","name":"Northwind","contactEmail":"ops@example.com","phone":"555-0100","address":{"addressLine1":"10 Main St","city":"Seattle","region":"WA","postalCode":"98101","country":"US"}}` |
| `GET` | `/api/customers/:id` | Get a branch customer | None |
| `UPDATE` | `/api/customers/:id` | Update customer contact details | `{"name":"Northwind Ltd","contactEmail":"ops@example.com","phone":"555-0101"}` |
| `DELETE` | `/api/customers/:id` | Delete a branch customer | None |
| `POST` | `/api/services` | Create subscription with plan snapshot | `{"customerId":"customer-uuid","addressId":"address-uuid","planId":"plan-uuid"}` |
| `GET` | `/api/services/:id` | Get a branch subscription | None |
| `POST` | `/api/services/:id/override` | Supervisor-approved activation override | `{"reason":"Approved after evidence review"}` |
| `GET` | `/api/installation-jobs?page=1&pageSize=10&status=Assigned` | List jobs assigned to the current engineer | None |
| `POST` | `/api/installation-jobs/:jobId/complete-sync` | Sync offline job completion | `{"evidencePhotoUrl":"https://files.example.com/job.jpg","engineerNotes":"Installed and tested","offlineSyncId":"f47ac10b-58cc-4372-a567-0e02b2c3d479","completedAt":"2026-12-12T10:30:00.000Z","version":1,"materials":[{"itemType":"Device","itemName":"Router","serialNumber":"SN-100","quantity":1}]}` |
| `POST` | `/api/payments/callback` | Record a provider payment callback | `{"customerId":"customer-uuid","serviceId":"service-uuid","amount":49.99,"provider":"example-provider","providerTransactionId":"txn-100","idempotencyKey":"callback-100"}` |

## Request and Response Reference

All stateful routes require `X-Branch-Id` and `X-User-Id`. The current development middleware supplies fallback user values; production must replace this with verified identity and branch membership. Pagination uses one-based `page` (default `1`) and `pageSize` (default `10`, maximum `100`). The legacy `limit` query parameter remains accepted by customer and installation list handlers.

### Customers

`POST /api/customers` requires non-empty `customerNumber`, `name`, and valid `contactEmail`. `phone` is optional. If `address` is present, `addressLine1`, `city`, `region`, `postalCode`, and two-character `country` are required. Customer numbers are unique per branch.

```json
{
   "customerNumber": "N-1001",
   "name": "North Demo Customer",
   "contactEmail": "north.customer@example.test",
   "phone": "555-0101",
   "address": {
      "addressLine1": "100 North Demo Ave",
      "city": "Seattle",
      "region": "WA",
      "postalCode": "98101",
      "country": "US"
   }
}
```

Success is `201 Created` with a `Customer` object, including its primary address. Duplicate customer number returns `409 Conflict`.

`GET /api/customers?page=1&pageSize=10` returns `200 OK`:

```json
{
   "data": [{
      "id": "44444444-4444-4444-8444-444444444441",
      "branchId": "11111111-1111-4111-8111-111111111111",
      "customerNumber": "N-1001",
      "name": "North Demo Customer",
      "contactEmail": "north.customer@example.test",
      "status": "Active",
      "createdAt": "2026-12-12T10:00:00.000Z",
      "updatedAt": "2026-12-12T10:00:00.000Z",
      "addresses": []
   }],
   "pagination": { "page": 1, "pageSize": 10, "total": 1, "totalPages": 1 }
}
```

`GET /api/customers/:id` returns `200 OK`; unknown IDs return `404 Not Found`; IDs belonging to another branch return `403 Forbidden`. `PATCH /api/customers/:id` updates customer details, requires `name` and valid `contactEmail`, accepts nullable `phone`, and returns `204 No Content`. `DELETE /api/customers/:id` returns `204 No Content` when deleted.

### Services

`POST /api/services` accepts only branch-owned `customerId`, `addressId`, and active `planId`; price fields are not accepted from clients. The service copies current plan price, name, code, and benefits into an immutable purchase snapshot and responds `201 Created`.

```json
{
   "customerId": "44444444-4444-4444-8444-444444444441",
   "addressId": "55555555-5555-4555-8555-555555555551",
   "planId": "33333333-3333-4333-8333-333333333331"
}
```

`GET /api/services/:id` returns `200 OK` or `404 Not Found`; another branch's service returns `403 Forbidden`. `POST /api/services/:id/override` accepts `{ "reason": "..." }`; only `Admin` and `OfficeStaff` may approve it. Approval returns `200 OK`, records the supervisor and reason, and activates the service.

### Installations

`GET /api/installation-jobs?page=1&pageSize=10&status=Assigned` returns `200 OK` with `jobs` and `pagination`; results are scoped by branch and engineer. Valid status filters are `unActive`, `Assigned`, `InProgress`, `Completed`, and `Cancelled`.

`POST /api/installation-jobs/:jobId/complete-sync` requires a UUID `offlineSyncId`, ISO-compatible `completedAt`, positive integer `version`, string evidence URL/notes, and an array of materials with valid item type, non-empty name, and positive integer quantity.

```json
{
   "evidencePhotoUrl": "https://files.example.test/jobs/evidence-01.jpg",
   "engineerNotes": "Installed and tested.",
   "offlineSyncId": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
   "completedAt": "2026-12-12T10:30:00.000Z",
   "version": 1,
   "materials": [
      { "itemType": "Device", "itemName": "Router", "serialNumber": "ROUTER-001", "quantity": 1 }
   ]
}
```

New completion returns `201 Created` with `{ "job": ..., "serviceActivated": false, "idempotent": false }`. Repeating the same sync ID returns `200 OK` with the original job and `idempotent: true`. A cancelled/completed job, disallowed status, or stale version returns `409 Conflict`, leaves the job unchanged, and writes an `OFFLINE_CONFLICT` audit record. Cross-branch job IDs return `403 Forbidden`.

### Payments

`POST /api/payments/callback` requires positive numeric `amount` plus non-empty customer/service IDs, provider, provider transaction ID, and idempotency key. A new callback returns `200 OK` with:

```json
{
   "status": "processed",
   "payment": { "id": "payment-uuid", "status": "Completed", "amount": 49.99 },
   "paymentStatus": "Completed",
   "serviceId": "service-uuid",
   "serviceStatus": "Active"
}
```

A duplicate key returns the stored payment with `"status": "duplicate_resolved"` and does not repeat service updates or audit writes. Payment processing is transactional and uses the unique database index on `payments.idempotencyKey` plus a per-key MySQL advisory lock.

### Error Responses and Status Codes

Validation and domain errors use this shape; unexpected errors return only the generic message:

```json
{
   "success": false,
   "error": "Access denied: Resource does not belong to your branch scope.",
   "details": "Access denied: Resource does not belong to your branch scope."
}
```

`200` successful reads, updates with a body, idempotent replays, and callbacks; `201` new customer/service/job completion; `204` customer update/delete; `400` invalid input or missing branch context; `403` cross-branch access or insufficient override role; `404` unknown resources; `409` duplicate customer number or installation conflict; `500` unexpected server/database failure. Payment advisory lock timeout returns `503`.

## Production Notes

Before production, replace development header-based user context with authenticated identity and branch membership checks. Restrict CORS to trusted origins, authenticate payment-provider callbacks (for example with signed webhook verification), provision least-privilege database credentials, and add/verify database constraints and migrations. In particular, keep `payments.idempotencyKey` unique in the database as a final safeguard for writers that do not use this API's advisory lock.

Rotate development credentials before sharing environments and avoid logging secrets or full callback payloads.

## 🚀 Deployment & Orchestration Setup

This project is fully containerized and configured for multi-environment production deployment.

### 1. Local Orchestration (Docker Compose)
To launch the complete stack locally (Database, Redis, API, and Frontend):
```bash
docker compose up --build -d