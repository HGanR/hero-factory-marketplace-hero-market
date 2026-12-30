import { mysqlTable, varchar, int, json, timestamp } from 'drizzle-orm/mysql-core';
import type { CityCatalog } from '@/lib/troo-world/city-catalog';
export const cityCatalogs = mysqlTable('troo_city_catalogs', {
  scope: varchar('scope', { length: 80 }).primaryKey(),
  revision: int('revision').notNull(),
  catalog: json('catalog').$type<CityCatalog>().notNull(),
  updatedAt: timestamp('updatedAt').defaultNow().onUpdateNow().notNull()
});
