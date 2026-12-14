CREATE DATABASE IF NOT EXISTS fieldsync_db;
USE fieldsync_db;

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS branches (
  id CHAR(36) NOT NULL,
  name VARCHAR(100) NOT NULL,
  code VARCHAR(20) NOT NULL,
  region VARCHAR(100) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'unActive',
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_branches_code (code)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(36) NOT NULL,
  branchId CHAR(36) NOT NULL,
  email VARCHAR(254) NOT NULL,
  passwordHash VARCHAR(255) NOT NULL,
  fullName VARCHAR(160) NOT NULL,
  role VARCHAR(30) NOT NULL,
  isActive BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(20) NOT NULL DEFAULT 'unActive',
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email),
  UNIQUE KEY uq_users_id_branch (id, branchId),
  KEY idx_users_branch_status (branchId, status),
  CONSTRAINT fk_users_branch
    FOREIGN KEY (branchId) REFERENCES branches (id)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS plans (
  id CHAR(36) NOT NULL,
  branchId CHAR(36) NOT NULL,
  code VARCHAR(40) NOT NULL,
  name VARCHAR(120) NOT NULL,
  baseMonthlyPrice DECIMAL(10, 2) NOT NULL,
  setupFee DECIMAL(10, 2) NOT NULL DEFAULT 0,
  benefitsSummary TEXT NULL,
  isActive BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(20) NOT NULL DEFAULT 'unActive',
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_plans_id_branch (id, branchId),
  UNIQUE KEY uq_plans_branch_code (branchId, code),
  KEY idx_plans_branch_status (branchId, status),
  CONSTRAINT chk_plans_monthly_price CHECK (baseMonthlyPrice >= 0),
  CONSTRAINT chk_plans_setup_fee CHECK (setupFee >= 0),
  CONSTRAINT fk_plans_branch
    FOREIGN KEY (branchId) REFERENCES branches (id)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS customers (
  id CHAR(36) NOT NULL,
  branchId CHAR(36) NOT NULL,
  customerNumber VARCHAR(50) NOT NULL,
  name VARCHAR(160) NOT NULL,
  contactEmail VARCHAR(254) NOT NULL,
  phone VARCHAR(40) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'unActive',
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_customers_id_branch (id, branchId),
  UNIQUE KEY uq_customers_branch_number (branchId, customerNumber),
  KEY idx_customers_branch (branchId, id),
  CONSTRAINT fk_customers_branch
    FOREIGN KEY (branchId) REFERENCES branches (id)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS addresses (
  id CHAR(36) NOT NULL,
  customerId CHAR(36) NOT NULL,
  street VARCHAR(200) NOT NULL,
  city VARCHAR(100) NOT NULL,
  state VARCHAR(100) NOT NULL,
  postalCode VARCHAR(24) NOT NULL,
  addressType VARCHAR(20) NOT NULL,
  isPrimary BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(20) NOT NULL DEFAULT 'unActive',
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_addresses_id_customer (id, customerId),
  KEY idx_addresses_customer (customerId),
  CONSTRAINT fk_addresses_customer
    FOREIGN KEY (customerId) REFERENCES customers (id)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS services (
  id CHAR(36) NOT NULL,
  customerId CHAR(36) NOT NULL,
  branchId CHAR(36) NOT NULL,
  addressId CHAR(36) NOT NULL,
  planId CHAR(36) NOT NULL,
  purchasedPrice DECIMAL(10, 2) NOT NULL,
  purchasedPlanName VARCHAR(120) NOT NULL,
  purchasedPlanCode VARCHAR(40) NOT NULL,
  purchasedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  purchasedBenefitsSummary TEXT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'unActive',
  installationSatisfied BOOLEAN NOT NULL DEFAULT FALSE,
  paymentSatisfied BOOLEAN NOT NULL DEFAULT FALSE,
  overrideApproved BOOLEAN NOT NULL DEFAULT FALSE,
  overrideByUserId VARCHAR(36) NULL,
  overrideReason TEXT NULL,
  overrideApprovedAt DATETIME NULL,
  activatedAt DATETIME NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_services_id_customer_branch (id, customerId, branchId),
  KEY idx_services_branch_status (branchId, status),
  KEY idx_services_customer_branch (customerId, branchId),
  CONSTRAINT chk_services_purchased_price CHECK (purchasedPrice >= 0),
  CONSTRAINT fk_services_customer_branch
    FOREIGN KEY (customerId, branchId) REFERENCES customers (id, branchId)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_services_address_customer_branch
    FOREIGN KEY (addressId, customerId)
    REFERENCES addresses (id, customerId)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_services_plan_branch
    FOREIGN KEY (planId, branchId) REFERENCES plans (id, branchId)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_services_override_user_branch
    FOREIGN KEY (overrideByUserId, branchId) REFERENCES users (id, branchId)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS installationJobs (
  id CHAR(36) NOT NULL,
  serviceId CHAR(36) NOT NULL,
  customerId CHAR(36) NOT NULL,
  branchId CHAR(36) NOT NULL,
  addressId CHAR(36) NOT NULL,
  assignedEngineerId VARCHAR(36) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'unActive',
  scheduledDate DATETIME NOT NULL,
  completedAt DATETIME NULL,
  evidencePhotoUrl TEXT NULL,
  engineerNotes TEXT NULL,
  offlineSyncId CHAR(36) NULL,
  syncedAt DATETIME NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY idx_jobs_sync (offlineSyncId),
  KEY idx_jobs_branch_engineer_schedule (branchId, assignedEngineerId, scheduledDate),
  UNIQUE KEY uq_jobs_service_branch (serviceId, branchId),
  CONSTRAINT fk_jobs_service_customer_branch
    FOREIGN KEY (serviceId, customerId, branchId)
    REFERENCES services (id, customerId, branchId)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_jobs_address_customer_branch
    FOREIGN KEY (addressId, customerId)
    REFERENCES addresses (id, customerId)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_jobs_assigned_engineer_branch
    FOREIGN KEY (assignedEngineerId, branchId) REFERENCES users (id, branchId)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS jobMaterials (
  id CHAR(36) NOT NULL,
  jobId CHAR(36) NOT NULL,
  itemType VARCHAR(30) NOT NULL,
  itemName VARCHAR(160) NOT NULL,
  serialNumber VARCHAR(120) NULL,
  quantity INT UNSIGNED NOT NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_job_materials_job (jobId),
  CONSTRAINT chk_job_materials_quantity CHECK (quantity > 0),
  CONSTRAINT fk_job_materials_job
    FOREIGN KEY (jobId) REFERENCES installationJobs (id)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS payments (
  id CHAR(36) NOT NULL,
  customerId CHAR(36) NOT NULL,
  branchId CHAR(36) NOT NULL,
  serviceId CHAR(36) NOT NULL,
  amount DECIMAL(10, 2) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'unActive',
  provider VARCHAR(80) NOT NULL,
  providerTransactionId VARCHAR(180) NULL,
  idempotencyKey VARCHAR(180) NOT NULL,
  processedAt DATETIME NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY idx_payments_idempotency (idempotencyKey),
  KEY idx_payments_branch_customer (branchId, customerId),
  KEY idx_payments_service_branch (serviceId, branchId),
  CONSTRAINT chk_payments_amount CHECK (amount > 0),
  CONSTRAINT fk_payments_service_customer_branch
    FOREIGN KEY (serviceId, customerId, branchId)
    REFERENCES services (id, customerId, branchId)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS auditRecords (
  id CHAR(36) NOT NULL,
  branchId CHAR(36) NOT NULL,
  actorId VARCHAR(100) NOT NULL,
  action VARCHAR(80) NOT NULL,
  entityType VARCHAR(80) NOT NULL,
  entityId VARCHAR(100) NOT NULL,
  details TEXT NULL,
  ipAddress VARCHAR(45) NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_audit_entity (entityType, entityId),
  KEY idx_audit_branch_created (branchId, createdAt),
  CONSTRAINT fk_audit_records_branch
    FOREIGN KEY (branchId) REFERENCES branches (id)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB;

INSERT INTO branches (id, name, code, region, status, createdAt, updatedAt)
VALUES
  ('b1111111-1111-4111-a111-111111111111', 'North Hub', 'BR-NORTH', 'Region North', 'Active', NOW(), NOW()),
  ('b2222222-2222-4222-a222-222222222222', 'South Center', 'BR-SOUTH', 'Region South', 'Active', NOW(), NOW())
ON DUPLICATE KEY UPDATE name = VALUES(name), region = VALUES(region), status = VALUES(status);

INSERT INTO users
  (id, branchId, email, passwordHash, fullName, role, isActive, status, createdAt, updatedAt)
VALUES
  ('11111111-1111-4111-a111-111111111111', 'b1111111-1111-4111-a111-111111111111', 'sarah.office@fieldsync.com', '$2b$10$X8H.hYg3K...', 'Sarah Connor', 'OfficeStaff', TRUE, 'Active', NOW(), NOW()),
  ('22222222-2222-4222-a222-222222222222', 'b1111111-1111-4111-a111-111111111111', 'dan.engineer@fieldsync.com', '$2b$10$X8H.hYg3K...', 'Dan Smith', 'FieldEngineer', TRUE, 'Active', NOW(), NOW()),
  ('33333333-3333-4333-a333-333333333333', 'b2222222-2222-4222-a222-222222222222', 'maria.lopez@fieldsync.com', '$2b$10$X8H.hYg3K...', 'Maria Lopez', 'OfficeStaff', TRUE, 'Active', NOW(), NOW())
ON DUPLICATE KEY UPDATE email = VALUES(email), fullName = VALUES(fullName), role = VALUES(role), status = VALUES(status);

INSERT INTO customers
  (id, branchId, customerNumber, name, contactEmail, phone, status, createdAt, updatedAt)
VALUES
  ('44444444-4444-4444-a444-444444444444', 'b1111111-1111-4111-a111-111111111111', 'CUST-2026-0001', 'Acme Corporation', 'billing@acme.com', '+1-555-019-2834', 'Active', NOW(), NOW()),
  ('55555555-5555-4555-a555-555555555555', 'b1111111-1111-4111-a111-111111111111', 'CUST-2026-0002', 'Jane Doe', 'jane.doe@gmail.com', '+1-555-014-9988', 'unActive', NOW(), NOW()),
  ('66666666-6666-4666-a666-666666666666', 'b2222222-2222-4222-a222-222222222222', 'CUST-2026-0003', 'John Miller', 'john.miller@outlook.com', '+1-555-012-7722', 'unActive', NOW(), NOW())
ON DUPLICATE KEY UPDATE name = VALUES(name), contactEmail = VALUES(contactEmail), phone = VALUES(phone), status = VALUES(status);
