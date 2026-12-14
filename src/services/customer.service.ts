import type { ResultSetHeader, RowDataPacket } from "mysql2";
import type { PoolConnection } from "mysql2/promise";
import type {
  Address,
  CreateCustomerInput,
  Customer,
  UpdateCustomerInput,
} from "../models/customer.model";
import { pool } from "../config/db";
import { AppError } from "./app-error";
import { assertBranchOwnership } from "./edge-case-guards";

/** Address response shape, including database-managed state fields. */
export type CustomerAddress = Address & {
  isPrimary: boolean;
  status: string;
};

/** Customer response shape with all branch-scoped addresses attached. */
export type CustomerWithAddresses = Omit<Customer, "addresses"> & {
  addresses: CustomerAddress[];
};

/** Joined customer/address row returned by the customer queries. */
interface CustomerJoinRow extends RowDataPacket {
  id: string;
  branchId: string;
  customerNumber: string;
  name: string;
  contactEmail: string;
  phone: string | null;
  status: Customer["status"];
  createdAt: string;
  updatedAt: string;
  addressId: string | null;
  addressCustomerId: string | null;
  addressBranchId: string | null;
  addressStreet: string | null;
  addressCity: string | null;
  addressState: string | null;
  addressPostalCode: string | null;
  addressType: Address["addressType"] | null;
  isPrimary: boolean | number | string | null;
  addressStatus: string | null;
  addressCreatedAt: string | null;
  addressUpdatedAt: string | null;
}

/** Row returned when checking for a duplicate customer number. */
interface CustomerNumberRow extends RowDataPacket {
  id: string;
}

/** Row returned by branch-scoped customer counts. */
interface CountRow extends RowDataPacket {
  total: number | string;
}

/** Row used to distinguish an unchanged customer from a missing one. */
interface CustomerExistsRow extends RowDataPacket {
  id: string;
}

/** Branch identifier used to distinguish 403 from 404 for a customer ID. */
interface CustomerBranchRow extends RowDataPacket {
  branchId: string;
}

const CUSTOMER_ADDRESS_COLUMNS = `
  c.id, c.branchId, c.customerNumber, c.name, c.contactEmail, c.phone,
  c.status, c.createdAt, c.updatedAt, a.id AS addressId,
  a.customerId AS addressCustomerId, c.branchId AS addressBranchId,
  a.street AS addressStreet, a.city AS addressCity, a.state AS addressState,
  a.postalCode AS addressPostalCode, a.addressType, a.isPrimary,
  a.status AS addressStatus,
  a.createdAt AS addressCreatedAt, a.updatedAt AS addressUpdatedAt`;

const CUSTOMER_BY_ID_QUERY = `
  SELECT ${CUSTOMER_ADDRESS_COLUMNS}
  FROM customers c
  LEFT JOIN addresses a ON a.customerId = c.id
  WHERE c.id = ? AND c.branchId = ?`;

const PAGINATED_CUSTOMERS_QUERY = `
  SELECT ${CUSTOMER_ADDRESS_COLUMNS}
  FROM (
    SELECT id, branchId, customerNumber, name, contactEmail, phone, status,
           createdAt, updatedAt
    FROM customers
    WHERE branchId = ?
    ORDER BY createdAt DESC, id
    LIMIT ? OFFSET ?
  ) c
  LEFT JOIN addresses a ON a.customerId = c.id
  ORDER BY c.createdAt DESC, c.id, a.createdAt, a.id`;

/**
 * Checks resource ownership before a branch-scoped customer read or mutation.
 *
 * @param customerId - Customer primary key.
 * @param branchId - Branch from the authenticated request context.
 * @throws {AppError} With 403 for another branch or 404 for an unknown ID.
 */
async function assertCustomerBranch(
  customerId: string,
  branchId: string,
): Promise<void> {
  const [rows] = await pool.execute<CustomerBranchRow[]>(
    "SELECT branchId FROM customers WHERE id = ? LIMIT 1",
    [customerId],
  );

  if (!rows[0]) throw new AppError("Customer not found.", 404);
  assertBranchOwnership(rows[0].branchId, branchId);
}

/**
 * Maps a joined address row while omitting addresses from customers without one.
 *
 * @param row - Customer row with nullable address columns.
 * @returns Address data or undefined when the left join found no address.
 */
function mapAddressRow(row: CustomerJoinRow): CustomerAddress | undefined {
  if (!row.addressId) return undefined;

  return {
    id: row.addressId,
    customerId: row.addressCustomerId!,
    branchId: row.addressBranchId!,
    street: row.addressStreet!,
    city: row.addressCity!,
    state: row.addressState!,
    postalCode: row.addressPostalCode!,
    addressType: row.addressType!,
    isPrimary:
      row.isPrimary === true || row.isPrimary === 1 || row.isPrimary === "1",
    status: row.addressStatus as Address["status"],
    createdAt: row.addressCreatedAt!,
    updatedAt: row.addressUpdatedAt!,
  };
}

/**
 * Groups the rows from a left join into customers with address arrays.
 *
 * @param rows - Joined rows returned by MySQL.
 * @returns One customer per ID, with each address attached once.
 */
function mapCustomerRows(rows: CustomerJoinRow[]): CustomerWithAddresses[] {
  const customers = new Map<string, CustomerWithAddresses>();

  for (const row of rows) {
    let customer = customers.get(row.id);

    if (!customer) {
      customer = {
        id: row.id,
        branchId: row.branchId,
        customerNumber: row.customerNumber,
        name: row.name,
        contactEmail: row.contactEmail,
        phone: row.phone ?? undefined,
        status: row.status,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        addresses: [],
      };
      customers.set(row.id, customer);
    }

    const address = mapAddressRow(row);
    if (address) customer.addresses.push(address);
  }

  return [...customers.values()];
}

/**
 * Creates a branch customer and optional primary address atomically.
 *
 * @param branchId - Branch that owns the customer.
 * @param input - Validated customer and optional address fields.
 * @returns The created customer with its addresses.
 * @throws {AppError} When the customer number already exists in this branch.
 */
export async function createCustomer(
  branchId: string,
  input: CreateCustomerInput,
): Promise<CustomerWithAddresses> {
  let connection: PoolConnection | undefined;
  let transactionStarted = false;

  try {
    const { v4: uuidv4 } = await import("uuid");
    connection = await pool.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;

    const [existingCustomers] = await connection.execute<CustomerNumberRow[]>(
      "SELECT id FROM customers WHERE customerNumber = ? AND branchId = ? LIMIT 1",
      [input.customerNumber.trim(), branchId],
    );

    if (existingCustomers.length > 0) {
      throw new AppError(
        "A customer with this customerNumber already exists.",
        409,
      );
    }

    const customerId = uuidv4();
    await connection.execute<ResultSetHeader>(
      `INSERT INTO customers
        (id, branchId, customerNumber, name, contactEmail, phone, status,
         createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, 'unActive', NOW(), NOW())`,
      [
        customerId,
        branchId,
        input.customerNumber.trim(),
        input.name.trim(),
        input.contactEmail.trim(),
        typeof input.phone === "string" ? input.phone.trim() || null : null,
      ],
    );

    if (input.address) {
      await connection.execute<ResultSetHeader>(
        `INSERT INTO addresses
          (id, customerId, street, city, state, postalCode, addressType,
           isPrimary, status, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, TRUE, 'unActive', NOW(), NOW())`,
        [
          uuidv4(),
          customerId,
          input.address.street.trim(),
          input.address.city.trim(),
          input.address.state.trim(),
          input.address.postalCode.trim(),
          input.address.addressType,
        ],
      );
    }

    const [customerRows] = await connection.execute<CustomerJoinRow[]>(
      CUSTOMER_BY_ID_QUERY,
      [customerId, branchId],
    );
    const customer = mapCustomerRows(customerRows)[0];

    if (!customer) {
      throw new Error("Created customer could not be reloaded.");
    }

    await connection.commit();
    transactionStarted = false;
    return customer;
  } catch (error) {
    if (connection && transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error(
          "Failed to roll back customer transaction:",
          rollbackError,
        );
      }
    }
    throw error;
  } finally {
    connection?.release();
  }
}

/**
 * Returns a paginated customer list with addresses for one branch.
 *
 * @param branchId - Branch whose customers may be listed.
 * @param page - One-based page number.
 * @param limit - Maximum records per page.
 * @returns Customer data and pagination metadata.
 */
export async function getCustomers(
  branchId: string,
  page: number,
  pageSize: number,
): Promise<{
  data: CustomerWithAddresses[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}> {
  const offset = (page - 1) * pageSize;
  const [customerRows] = await pool.execute<CustomerJoinRow[]>(
    PAGINATED_CUSTOMERS_QUERY,
    [branchId, pageSize, offset],
  );
  const [countRows] = await pool.execute<CountRow[]>(
    "SELECT COUNT(*) AS total FROM customers WHERE branchId = ?",
    [branchId],
  );
  const total = Number(countRows[0]?.total ?? 0);

  return {
    data: mapCustomerRows(customerRows),
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
}

/**
 * Finds one customer and its addresses within the requested branch.
 *
 * @param customerId - Customer primary key.
 * @param branchId - Branch that must own the customer.
 * @returns The customer and its addresses.
 * @throws {AppError} When no matching customer exists.
 */
export async function getCustomerById(
  customerId: string,
  branchId: string,
): Promise<CustomerWithAddresses> {
  await assertCustomerBranch(customerId, branchId);
  const [rows] = await pool.execute<CustomerJoinRow[]>(CUSTOMER_BY_ID_QUERY, [
    customerId,
    branchId,
  ]);
  const customer = mapCustomerRows(rows)[0];

  if (!customer) {
    throw new AppError("Customer not found.", 404);
  }

  return customer;
}

/**
 * Updates customer contact fields within the owning branch.
 *
 * @param customerId - Customer primary key.
 * @param branchId - Branch that must own the customer.
 * @param input - Validated mutable customer fields.
 * @throws {AppError} When the customer does not exist in the branch.
 */
export async function updateCustomer(
  customerId: string,
  branchId: string,
  input: UpdateCustomerInput,
): Promise<void> {
  await assertCustomerBranch(customerId, branchId);
  const [result] = await pool.execute<ResultSetHeader>(
    `UPDATE customers
     SET name = ?, contactEmail = ?, phone = ?
     WHERE id = ? AND branchId = ?`,
    [
      input.name.trim(),
      input.contactEmail.trim(),
      typeof input.phone === "string" ? input.phone.trim() || null : null,
      customerId,
      branchId,
    ],
  );

  if (result.affectedRows === 0) {
    const [existingCustomers] = await pool.execute<CustomerExistsRow[]>(
      "SELECT id FROM customers WHERE id = ? AND branchId = ? LIMIT 1",
      [customerId, branchId],
    );

    if (existingCustomers.length === 0) {
      throw new AppError("Customer not found.", 404);
    }
  }
}

/**
 * Deletes a customer only when it belongs to the requested branch.
 *
 * @param customerId - Customer primary key.
 * @param branchId - Branch that must own the customer.
 * @throws {AppError} When the customer does not exist in the branch.
 */
export async function deleteCustomer(
  customerId: string,
  branchId: string,
): Promise<void> {
  await assertCustomerBranch(customerId, branchId);
  const [result] = await pool.execute<ResultSetHeader>(
    "DELETE FROM customers WHERE id = ? AND branchId = ?",
    [customerId, branchId],
  );

  if (result.affectedRows === 0) {
    throw new AppError("Customer not found.", 404);
  }
}
