USE fieldsync_db;

INSERT INTO branches (id, name, code, region, status, createdAt, updatedAt)
VALUES
  ('branch_01HJK', 'North Regional Hub', 'BR-NORTH', 'Region North', 'Active', NOW(), NOW()),
  ('branch_02SOU', 'South Operations Center', 'BR-SOUTH', 'Region South', 'Active', NOW(), NOW())
ON DUPLICATE KEY UPDATE name = VALUES(name), region = VALUES(region), status = VALUES(status);

INSERT INTO users
  (id, branchId, email, passwordHash, fullName, role, isActive, status, createdAt, updatedAt)
VALUES
  ('user_admin_01', 'branch_01HJK', 'admin@fieldsync.com', '$2b$10$X8H.hYg3K...', 'System Administrator', 'Admin', TRUE, 'Active', NOW(), NOW()),
  ('user_staff_01', 'branch_01HJK', 'sarah.office@fieldsync.com', '$2b$10$X8H.hYg3K...', 'Sarah Connor', 'OfficeStaff', TRUE, 'Active', NOW(), NOW()),
  ('user_eng_01', 'branch_01HJK', 'dan.engineer@fieldsync.com', '$2b$10$X8H.hYg3K...', 'Dan Smith (Field Eng)', 'FieldEngineer', TRUE, 'Active', NOW(), NOW()),
  ('user_eng_02', 'branch_01HJK', 'alex.jones@fieldsync.com', '$2b$10$X8H.hYg3K...', 'Alex Jones', 'FieldEngineer', TRUE, 'Active', NOW(), NOW()),
  ('user_staff_02', 'branch_02SOU', 'maria.lopez@fieldsync.com', '$2b$10$X8H.hYg3K...', 'Maria Lopez', 'OfficeStaff', TRUE, 'Active', NOW(), NOW()),
  ('user_eng_03', 'branch_02SOU', 'marcus.field@fieldsync.com', '$2b$10$X8H.hYg3K...', 'Marcus Vance', 'FieldEngineer', TRUE, 'Active', NOW(), NOW())
ON DUPLICATE KEY UPDATE email = VALUES(email), fullName = VALUES(fullName), role = VALUES(role), status = VALUES(status);

INSERT INTO plans
  (id, branchId, name, code, baseMonthlyPrice, setupFee, benefitsSummary, isActive, status, createdAt, updatedAt)
VALUES
  ('plan_fiber_100', 'branch_01HJK', 'Fiber Essential 100M', 'FIBER-100', 49.99, 99.00, '100 Mbps Unlimited, Standard Wi-Fi Router, Next-Business-Day Field Support', TRUE, 'Active', NOW(), NOW()),
  ('plan_fiber_500', 'branch_01HJK', 'Fiber Pro 500M', 'FIBER-500', 79.99, 99.00, '500 Mbps Symmetrical, Wi-Fi 6 Mesh Router, Same-Day Field Priority Support', TRUE, 'Active', NOW(), NOW()),
  ('plan_fiber_1g', 'branch_01HJK', 'Fiber Gig Ultra', 'FIBER-1G', 119.99, 149.00, '1 Gbps Symmetrical, Dual-band Mesh APs, 24/7 Dedicated Support Hotline, Static IP Optional', TRUE, 'Active', NOW(), NOW())
ON DUPLICATE KEY UPDATE name = VALUES(name), baseMonthlyPrice = VALUES(baseMonthlyPrice), setupFee = VALUES(setupFee), isActive = VALUES(isActive), status = VALUES(status);

INSERT INTO customers
  (id, branchId, customerNumber, name, contactEmail, phone, status, createdAt, updatedAt)
VALUES
  ('cust_01HJN', 'branch_01HJK', 'CUST-2026-0001', 'Acme Corporation', 'billing@acme.com', '+1-555-019-2834', 'Active', NOW(), NOW()),
  ('cust_02JDO', 'branch_01HJK', 'CUST-2026-0002', 'Jane Doe', 'jane.doe@gmail.com', '+1-555-014-9988', 'unActive', NOW(), NOW()),
  ('cust_03JMI', 'branch_02SOU', 'CUST-2026-0003', 'John Miller', 'john.miller@outlook.com', '+1-555-012-7722', 'unActive', NOW(), NOW())
ON DUPLICATE KEY UPDATE name = VALUES(name), contactEmail = VALUES(contactEmail), phone = VALUES(phone), status = VALUES(status);

INSERT INTO addresses
  (id, customerId, street, city, state, postalCode, addressType, isPrimary, status, createdAt, updatedAt)
VALUES
  ('addr_acme_install', 'cust_01HJN', '123 Industrial Parkway, Suite A', 'Springfield', 'IL', '62703', 'Installation', TRUE, 'Active', NOW(), NOW()),
  ('addr_acme_billing', 'cust_01HJN', '742 Corporate Headquarters Blvd', 'Chicago', 'IL', '60601', 'Billing', FALSE, 'Active', NOW(), NOW()),
  ('addr_jane_home', 'cust_02JDO', '456 Elm Street', 'Springfield', 'IL', '62704', 'Both', TRUE, 'Active', NOW(), NOW()),
  ('addr_john_home', 'cust_03JMI', '789 Palm Avenue', 'Miami', 'FL', '33101', 'Both', TRUE, 'Active', NOW(), NOW())
ON DUPLICATE KEY UPDATE street = VALUES(street), city = VALUES(city), state = VALUES(state), postalCode = VALUES(postalCode), addressType = VALUES(addressType), isPrimary = VALUES(isPrimary), status = VALUES(status);

INSERT INTO services
  (id, customerId, branchId, addressId, planId, purchasedPrice, purchasedPlanName,
   purchasedPlanCode, purchasedAt, purchasedBenefitsSummary, status,
   installationSatisfied, paymentSatisfied, overrideApproved, activatedAt,
   version, createdAt, updatedAt)
VALUES
  ('serv_acme_01', 'cust_01HJN', 'branch_01HJK', 'addr_acme_install', 'plan_fiber_500', 79.99, 'Fiber Pro 500M', 'FIBER-500', NOW(), '500 Mbps Symmetrical, Wi-Fi 6 Mesh Router, Same-Day Field Priority Support', 'Active', TRUE, TRUE, FALSE, NOW(), 1, NOW(), NOW()),
  ('serv_jane_01', 'cust_02JDO', 'branch_01HJK', 'addr_jane_home', 'plan_fiber_100', 49.99, 'Fiber Essential 100M', 'FIBER-100', NOW(), '100 Mbps Unlimited, Standard Wi-Fi Router, Next-Business-Day Field Support', 'PendingInstallation', FALSE, FALSE, FALSE, NULL, 1, NOW(), NOW()),
  ('serv_john_01', 'cust_03JMI', 'branch_02SOU', 'addr_john_home', 'plan_fiber_100', 49.99, 'Fiber Essential 100M', 'FIBER-100', NOW(), '100 Mbps Unlimited, Standard Wi-Fi Router, Next-Business-Day Field Support', 'PendingInstallation', FALSE, FALSE, FALSE, NULL, 1, NOW(), NOW())
ON DUPLICATE KEY UPDATE purchasedPrice = VALUES(purchasedPrice), status = VALUES(status), installationSatisfied = VALUES(installationSatisfied), paymentSatisfied = VALUES(paymentSatisfied), overrideApproved = VALUES(overrideApproved);

INSERT INTO installationJobs
  (id, serviceId, customerId, branchId, addressId, assignedEngineerId, status,
   scheduledDate, completedAt, evidencePhotoUrl, engineerNotes, offlineSyncId,
   syncedAt, version, createdAt, updatedAt)
VALUES
  ('job_acme_01', 'serv_acme_01', 'cust_01HJN', 'branch_01HJK', 'addr_acme_install', 'user_eng_01', 'Completed', DATE_ADD(NOW(), INTERVAL -2 DAY), DATE_ADD(NOW(), INTERVAL -2 DAY), 'https://cdn.fieldsync.com/evidence/job_acme_01_rack.jpg', 'ONT installed and fiber signal verified at -18dBm. Customer signed off.', 'sync-uuid-acme-112233', DATE_ADD(NOW(), INTERVAL -2 DAY), 2, DATE_ADD(NOW(), INTERVAL -3 DAY), NOW()),
  ('job_jane_01', 'serv_jane_01', 'cust_02JDO', 'branch_01HJK', 'addr_jane_home', 'user_eng_01', 'Assigned', DATE_ADD(NOW(), INTERVAL 1 DAY), NULL, NULL, NULL, NULL, NULL, 1, NOW(), NOW()),
  ('job_john_01', 'serv_john_01', 'cust_03JMI', 'branch_02SOU', 'addr_john_home', NULL, 'Pending', DATE_ADD(NOW(), INTERVAL 2 DAY), NULL, NULL, NULL, NULL, NULL, 1, NOW(), NOW())
ON DUPLICATE KEY UPDATE assignedEngineerId = VALUES(assignedEngineerId), status = VALUES(status), version = VALUES(version);

INSERT INTO jobMaterials
  (id, jobId, itemType, itemName, serialNumber, quantity, createdAt)
VALUES
  ('mat_01', 'job_acme_01', 'Device', 'Nokia ONT GPON Router', 'SN-NOK-99281-A', 1, DATE_ADD(NOW(), INTERVAL -2 DAY)),
  ('mat_02', 'job_acme_01', 'Cable', 'SC/APC Single-Mode Fiber Drop 30m', NULL, 1, DATE_ADD(NOW(), INTERVAL -2 DAY)),
  ('mat_03', 'job_acme_01', 'Connector', 'Fiber Optical Fast Connector', NULL, 2, DATE_ADD(NOW(), INTERVAL -2 DAY))
ON DUPLICATE KEY UPDATE quantity = VALUES(quantity);

INSERT INTO payments
  (id, customerId, branchId, serviceId, amount, status, provider,
   providerTransactionId, idempotencyKey, processedAt, createdAt, updatedAt)
VALUES
  ('pay_acme_01', 'cust_01HJN', 'branch_01HJK', 'serv_acme_01', 178.99, 'Completed', 'Stripe', 'ch_3Mv8x1L23908fB', 'idem_acme_initial_setup_9921', DATE_ADD(NOW(), INTERVAL -3 DAY), DATE_ADD(NOW(), INTERVAL -3 DAY), DATE_ADD(NOW(), INTERVAL -3 DAY))
ON DUPLICATE KEY UPDATE status = VALUES(status), providerTransactionId = VALUES(providerTransactionId);

INSERT INTO auditRecords
  (id, branchId, actorId, action, entityType, entityId, details, ipAddress, createdAt)
VALUES
  ('audit_01', 'branch_01HJK', 'user_staff_01', 'CUSTOMER_REGISTER', 'Customer', 'cust_01HJN', 'Customer Acme Corporation registered with primary installation address addr_acme_install.', '192.168.10.45', DATE_ADD(NOW(), INTERVAL -3 DAY)),
  ('audit_02', 'branch_01HJK', 'user_staff_01', 'PAYMENT_RECEIVED', 'Payment', 'pay_acme_01', 'Payment of $178.99 processed via Stripe webhook. Idempotency validated.', '192.168.10.45', DATE_ADD(NOW(), INTERVAL -3 DAY)),
  ('audit_03', 'branch_01HJK', 'user_eng_01', 'INSTALLATION_COMPLETED', 'InstallationJob', 'job_acme_01', 'Job completed by Dan Smith. Nokia ONT installed, photo uploaded, service activated.', '10.0.12.98', DATE_ADD(NOW(), INTERVAL -2 DAY))
ON DUPLICATE KEY UPDATE details = VALUES(details), ipAddress = VALUES(ipAddress);