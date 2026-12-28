import mysql from "mysql2/promise";
import { mysql2ConnectionOptionsFromUrl } from "@/lib/db/mysql2-connection-options";

import {
  generalValidationRequested
} from "./skipper-validation-connection-guard";


let cachedConnection: mysql.Connection | null = null;

export const getConnection = async () => {

  // Raw shared connections are unavailable in isolated validation.
  // Application SQL must use the verified adapter.
  if (generalValidationRequested()) {
    throw new Error(
      "Unmanaged validation database connection prohibited."
    );
  }

  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL not set");
  }
  if (cachedConnection) {
    try {
      await cachedConnection.ping();
      return cachedConnection;
    } catch {
      cachedConnection = null;
    }
  }
  const conn = await mysql.createConnection(mysql2ConnectionOptionsFromUrl(process.env.DATABASE_URL));
  cachedConnection = conn;
  return conn;
};









