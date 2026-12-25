import {
  mysqlTable,
  varchar,
  int,
  mysqlEnum,
  timestamp,
  index,
  uniqueIndex,
} from "drizzle-orm/mysql-core";

export const skipperWorkforceGovernance = mysqlTable(
  "skipper_workforce_governance",
  {
    agentId: varchar("agentId", { length: 36 })
      .primaryKey(),
    adminUserId: int("adminUserId").notNull(),
    creationApprovalId: varchar(
      "creationApprovalId",
      { length: 36 }
    ).notNull(),
    lifecycleStatus: mysqlEnum("lifecycleStatus", [
      "draft",
      "training",
      "examination",
      "ready",
      "active",
      "suspended",
      "retired",
    ]).notNull().default("draft"),
    revision: int("revision", {
      unsigned: true,
    }).notNull().default(1),
    activationApprovalId: varchar(
      "activationApprovalId",
      { length: 36 }
    ),
    createdAt: timestamp("createdAt")
      .notNull().defaultNow(),
    updatedAt: timestamp("updatedAt")
      .notNull().defaultNow().onUpdateNow(),
  },
  table => [
    uniqueIndex("workforce_creation_approval_unique")
      .on(table.creationApprovalId),
    uniqueIndex("workforce_activation_approval_unique")
      .on(table.activationApprovalId),
    index("workforce_owner_status_idx")
      .on(table.adminUserId, table.lifecycleStatus),
  ]
);

export type WorkforceGovernanceRow =
  typeof skipperWorkforceGovernance.$inferSelect;
