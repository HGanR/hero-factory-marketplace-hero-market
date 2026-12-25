import "server-only";

import {
  mysqlTable,
  varchar,
  int,
  mysqlEnum,
  timestamp,
  uniqueIndex,
  index,
} from "drizzle-orm/mysql-core";

/**
 * Isolated validation registry.
 *
 * This definition must only be used with a verified
 * skipper_validation database connection.
 *
 * Never expose principal registration or modification
 * through the ordinary workforce runtime.
 */
export const skipperWorkforcePrincipals =
  mysqlTable(
    "skipper_workforce_principals",
    {
      principalId: varchar("principalId", {
        length: 36,
      }).primaryKey(),

      adminUserId: int("adminUserId")
        .notNull(),

      environment: mysqlEnum(
        "environment",
        ["skipper_validation"]
      ).notNull(),

      status: mysqlEnum(
        "status",
        ["active", "suspended", "revoked"]
      )
        .notNull()
        .default("suspended"),

      revision: int("revision", {
        unsigned: true,
      })
        .notNull()
        .default(1),

      createdAt: timestamp("createdAt")
        .notNull()
        .defaultNow(),

      updatedAt: timestamp("updatedAt")
        .notNull()
        .defaultNow()
        .onUpdateNow(),
    },
    table => [
      uniqueIndex(
        "skipper_wf_principal_account_unique"
      ).on(
        table.environment,
        table.adminUserId
      ),

      index(
        "skipper_wf_principal_status_idx"
      ).on(table.status),
    ]
  );

export type WorkforcePrincipalRow =
  typeof skipperWorkforcePrincipals.$inferSelect;
