import "dotenv/config";
import mysql from "mysql2/promise";

const port = Number(process.env.DB_PORT ?? 3306);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("DB_PORT must be an integer between 1 and 65535.");
}

export const pool = mysql.createPool({
  host: process.env.DB_HOST ?? "127.0.0.1",
  port,
  user: process.env.DB_USER ?? "root",
  password: process.env.DB_PASSWORD ?? "root",
  database: process.env.DB_NAME ?? "fieldsync_db",
  waitForConnections: true,
  connectionLimit: 15,
  queueLimit: 0,
  dateStrings: true,
});

/**
 * Checks database connectivity once when the pool module is loaded.
 */
async function testConnection(): Promise<void> {
  let connection: Awaited<ReturnType<typeof pool.getConnection>> | undefined;

  try {
    connection = await pool.getConnection();
    console.log(
      "Connected to MySQL Workbench database (fieldsync_db) successfully!",
    );
  } catch (error: unknown) {
    console.error(
      "Failed to connect to MySQL Workbench database (fieldsync_db):",
      error,
    );
  } finally {
    connection?.release();
  }
}

void testConnection();

export default pool;
