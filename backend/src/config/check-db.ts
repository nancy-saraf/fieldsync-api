import "dotenv/config";
import mysql from "mysql2/promise";

const MAX_ATTEMPTS = 5;
const RETRY_DELAY_MS = 2_000;

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export async function checkDatabaseConnection(): Promise<void> {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    let connection: Awaited<ReturnType<typeof mysql.createConnection>> | undefined;

    try {
      connection = await mysql.createConnection({
        host: process.env.DB_HOST,
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        database: process.env.DB_NAME,
      });

      console.log("Database connection successful.");
      return;
    } catch (error: unknown) {
      console.error(
        `Database connection attempt ${attempt}/${MAX_ATTEMPTS} failed:`,
        error,
      );

      if (attempt < MAX_ATTEMPTS) {
        await delay(RETRY_DELAY_MS);
      }
    } finally {
      await connection?.end();
    }
  }

  process.exit(1);
}

void checkDatabaseConnection();
