import "server-only";

import {
  drizzle,
  MySql2Transaction,
  MySql2Session
} from "drizzle-orm/mysql2";

import {
  MySqlDialect
} from "drizzle-orm/mysql-core";

import {
  createTableRelationsHelpers,
  extractTablesRelationalConfig,
  sql
} from "drizzle-orm";

import type {
  ExtractTablesWithRelations,
  RelationalSchemaConfig
} from "drizzle-orm";

import type {
  MySql2Client,
  MySql2Database,
  MySql2DrizzleConfig
} from "drizzle-orm/mysql2";

import {
  getValidationPoolManager
} from "./skipper-validation-pool-manager";

import {
  createValidationDrizzleQueryBridge
} from "./skipper-validation-drizzle-query-bridge";

import {
  createValidationDrizzleSession
} from "./skipper-validation-drizzle-session";

export function createValidationDrizzle<
  TSchema extends Record<string, unknown> =
    Record<string, never>
>(
  config: MySql2DrizzleConfig<TSchema> = {}
) {
  const manager = getValidationPoolManager();

  const bridge =
    createValidationDrizzleQueryBridge(manager);

  const db = drizzle<TSchema, MySql2Client>(
    bridge as unknown as MySql2Client,
    config
  );

  const transaction:
    MySql2Database<TSchema>["transaction"] =
    async (run, transactionConfig) => {
      return manager.withConnection(
        async connection => {
          const control =
            createValidationDrizzleSession(connection);

          const application =
            createValidationDrizzleSession(connection);

          try {
            const scoped = drizzle<TSchema, MySql2Client>(
              control.client as unknown as MySql2Client,
              config
            );

            const dialect = new MySqlDialect({
              casing: config.casing
            });

            let relationalSchema:
              RelationalSchemaConfig<
                ExtractTablesWithRelations<TSchema>
              > | undefined;

            if (config.schema) {
              const extracted =
                extractTablesRelationalConfig(
                  config.schema,
                  createTableRelationsHelpers
                );

              relationalSchema = {
                fullSchema: config.schema,
                schema: extracted.tables as
                  ExtractTablesWithRelations<TSchema>,
                tableNamesMap: extracted.tableNamesMap
              };
            }

            const mode = config.mode ?? "default";

            const applicationSession =
              new MySql2Session<
                TSchema,
                ExtractTablesWithRelations<TSchema>
              >(
                application.client as unknown as MySql2Client,
                dialect,
                relationalSchema,
                { mode }
              );

            const applicationTransaction =
              new MySql2Transaction<
                TSchema,
                ExtractTablesWithRelations<TSchema>
              >(
                dialect,
                applicationSession as unknown as
                  ConstructorParameters<typeof MySql2Transaction>[1],
                relationalSchema,
                0,
                mode
              );

            const review = () =>
              new Error(
                "General validation transaction outcome requires review."
              );

            // Validate transaction configuration before issuing SQL.
            const isolation = transactionConfig?.isolationLevel;
            const access = transactionConfig?.accessMode;
            const snapshot =
              transactionConfig?.withConsistentSnapshot;

            const allowedIsolation = [
              "read uncommitted",
              "read committed",
              "repeatable read",
              "serializable"
            ];

            if (
              isolation !== undefined &&
              !allowedIsolation.includes(isolation)
            ) {
              throw new Error(
                "General validation transaction configuration rejected."
              );
            }

            if (
              access !== undefined &&
              access !== "read only" &&
              access !== "read write"
            ) {
              throw new Error(
                "General validation transaction configuration rejected."
              );
            }

            if (
              snapshot !== undefined &&
              typeof snapshot !== "boolean"
            ) {
              throw new Error(
                "General validation transaction configuration rejected."
              );
            }

            if (isolation) {
              await scoped.execute(
                sql.raw(
                  "set transaction isolation level " + isolation
                )
              );
            }

            const characteristics: string[] = [];

            if (snapshot) {
              characteristics.push(
                "with consistent snapshot"
              );
            }

            if (access) {
              characteristics.push(access);
            }

            if (characteristics.length) {
              await scoped.execute(
                sql.raw(
                  "start transaction " +
                  characteristics.join(", ")
                )
              );
            } else {
              await scoped.execute(sql`begin`);
            }

            let result: Awaited<
              ReturnType<typeof run>
            >;

            try {
              result = await run(applicationTransaction);

            } catch (error) {
              // Revoke before rollback. If SQL remains in flight, close
              // fails and the lifecycle discards the physical session.
              application.close();

              // Rollback uses the existing verified lease.
              // It cannot open another connection.
              try {
                await connection.rollback();
              } catch {
                throw review();
              }

              throw error;
            }

            // Revoke application access before commit. Unfinished SQL
            // prevents commit and causes the lifecycle to discard.
            application.close();

            try {
              await scoped.execute(sql`commit`);
            } catch {
              // Commit may have succeeded remotely.
              // Never issue a compensating rollback or retry.
              throw review();
            }

            return result;

          } finally {
            try {
              application.close();
            } finally {
              control.close();
            }
          }
        }
      );
    };

  Object.defineProperty(db, "transaction", {
    value: transaction,
    writable: false,
    configurable: false
  });

  return db;
}
