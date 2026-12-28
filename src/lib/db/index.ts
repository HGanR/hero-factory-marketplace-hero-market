// src/lib/db/index.ts
import { drizzle } from "drizzle-orm/mysql2";
import * as schema from "./schema";
import mysql from "mysql2/promise";
import { mysql2ConnectionOptionsFromUrl } from "@/lib/db/mysql2-connection-options";

import {
  createVerifiedApplicationConnection
} from "./verified-application-connection";

import {
  generalValidationRequested
} from "./skipper-validation-connection-guard";

import {
  createValidationDrizzle
} from "./skipper-validation-drizzle";


// For serverless environments (Vercel), we need to create a new connection for each request
// Connection pooling doesn't work well in serverless functions
let cachedConnection: mysql.Connection | null = null;

const getConnection = async () => {

  // Raw shared connections are unavailable in isolated validation.
  // Application SQL must use the verified adapter.
  if (generalValidationRequested()) {
    throw new Error(
      "Unmanaged validation database connection prohibited."
    );
  }

  // Check if DATABASE_URL is set
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL is not set in environment variables");
    throw new Error("DATABASE_URL environment variable is not set. Please add it in Vercel Dashboard → Settings → Environment Variables");
  }
  
  // In serverless, reuse connection if it exists and is still valid
  if (cachedConnection) {
    try {
      // Test if connection is still alive
      await cachedConnection.ping();
      return cachedConnection;
    } catch {
      // Connection is dead, create a new one
      cachedConnection = null;
    }
  }
  
  try {
    const options = mysql2ConnectionOptionsFromUrl(process.env.DATABASE_URL);
    const connection = typeof options === "string"
      ? await mysql.createConnection(options)
      : await mysql.createConnection(options);
    cachedConnection = connection;
    return connection;
  } catch (error) {
    console.error("Database connection error:", error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    
    // Provide specific error messages
    if (errorMessage.includes("Access denied")) {
      throw new Error("Database authentication failed. Check your DATABASE_URL password in Vercel Dashboard.");
    } else if (errorMessage.includes("ECONNREFUSED") || errorMessage.includes("ENOTFOUND")) {
      throw new Error("Cannot reach database server. Check your DATABASE_URL host in Vercel Dashboard.");
    } else {
      throw new Error(`Database connection failed: ${errorMessage}. Verify DATABASE_URL is set correctly in Vercel Dashboard → Settings → Environment Variables.`);
    }
  }
};

export { getConnection };

export const getDb = async () => {
  if (generalValidationRequested()) {
    return createValidationDrizzle();
  }

  const conn = await getConnection();
  return drizzle(conn);
};

// Explicit schema-aware access without changing the shared getDb contract.
export const getSchemaDb = async () => {
  if (generalValidationRequested()) {
    return createValidationDrizzle({
      schema,
      mode: "default"
    });
  }

  const conn = await getConnection();
  return drizzle(conn, { schema, mode: "default" });
};

export { withDbTimeout } from "@/lib/db/db-timeout";



// Dedicated connection for atomic operations; never share a transaction with another request.
function createIsolatedDrizzle(conn: mysql.Connection) {
  return drizzle(conn);
}

export async function withIsolatedDb<T>(run: (db: ReturnType<typeof createIsolatedDrizzle>) => Promise<T>): Promise<T> {
  if (generalValidationRequested()) {
    const db = createValidationDrizzle();

    let active = true;
    let invoked = false;
    let pending: Promise<unknown> | undefined;

    const transaction: typeof db.transaction =
      (callback, config) => {
        if (!active || invoked) {
          throw new Error(
            "General validation isolated transaction unavailable."
          );
        }

        invoked = true;

        const operation = db.transaction(
          async tx => {
            if (!active) {
              throw new Error(
                "General validation isolated transaction unavailable."
              );
            }

            const result = await callback(tx);

            if (!active) {
              throw new Error(
                "General validation isolated transaction unavailable."
              );
            }

            return result;
          },
          config
        );

        pending = operation;
        // Observe immediately; the enclosing callback may fail before
        // awaiting its transaction. The original promise still rejects.
        void operation.catch(() => {});

        return operation;
      };

    const isolated = Object.freeze({
      transaction
    }) as unknown as ReturnType<typeof createIsolatedDrizzle>;

    try {
      const result = await run(isolated);

      if (!invoked || !pending) {
        throw new Error(
          "General validation isolated transaction required."
        );
      }

      await pending;

      return result;
    } catch (error) {
      active = false;

      // Do not abandon an in-flight transaction on outer callback failure.
      // Revocation prevents its callback from completing successfully;
      // the bounded pool lifecycle handles rollback or outcome review.
      if (pending) {
        try {
          await pending;
        } catch (transactionError) {
          if (transactionError instanceof Error &&
              /outcome requires review\.$/.test(transactionError.message)) {
            throw transactionError;
          }
        }
      }

      throw error;
    } finally {
      active = false;
    }
  }

  if (!process.env.DATABASE_URL) throw new Error("Database unavailable");
  const conn = await createVerifiedApplicationConnection(
    process.env.DATABASE_URL
  );
  try { return await run(createIsolatedDrizzle(conn)); } finally { await conn.end(); }
}
