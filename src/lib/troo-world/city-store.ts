import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import { eq, and } from 'drizzle-orm';
import { getDb, withIsolatedDb } from '@/lib/db';
import { cityCatalogs } from '@/lib/db/schema.city-catalog';
import { CITY_ASSET_KEYS } from './city-assets';
import { cityBrowserDraftMode } from './city-preview-mode';
import { applyCityCommand, emptyCatalog, validateCatalog, CityConflict, type CityCommand } from './city-catalog';

/** Preview branches cannot write to another preview or the production city catalog. */
export function cityScope(env = process.env) {
  if (env.VERCEL_ENV === 'production') return 'production';
  if (env.VERCEL_ENV === 'preview') {
    if (!env.VERCEL_GIT_COMMIT_REF) throw new Error('Preview branch identity is required.');
    return 'preview-' + createHash('sha256').update(env.VERCEL_GIT_COMMIT_REF).digest('hex');
  }
  return 'development';
}
export const canActivateCityPreview = () => process.env.VERCEL_ENV === 'preview' && !cityBrowserDraftMode();
function checkedRow(row: typeof cityCatalogs.$inferSelect | undefined) {
  if (!row) return emptyCatalog();
  const catalog = validateCatalog(row.catalog, CITY_ASSET_KEYS);
  if (catalog.revision !== row.revision) throw new Error('City catalog revision mismatch.');
  return catalog;
}
export async function loadCityCatalog() {
  if (cityBrowserDraftMode()) throw new Error('City V2 shared storage is not provisioned.');
  const scope = cityScope();
  const db = await getDb();
  const [row] = await db.select().from(cityCatalogs).where(eq(cityCatalogs.scope, scope)).limit(1);
  return checkedRow(row);
}
export async function mutateCityCatalog(expectedRevision: number, command: CityCommand) {
  if (cityBrowserDraftMode()) throw new Error('City V2 shared storage is not provisioned.');
  const scope = cityScope();
  return withIsolatedDb(db => db.transaction(async tx => {
    const [row] = await tx.select().from(cityCatalogs).where(eq(cityCatalogs.scope, scope)).limit(1).for('update');
    const catalog = applyCityCommand(checkedRow(row), expectedRevision, command, CITY_ASSET_KEYS, {
      newId: () => 'c-' + randomUUID().replaceAll('-', ''),
      previewActivation: canActivateCityPreview(),
    });
    if (!row) {
      await tx.insert(cityCatalogs).values({ scope, revision: catalog.revision, catalog });
    } else {
      const [result] = await tx.update(cityCatalogs).set({ revision: catalog.revision, catalog, updatedAt: new Date() })
        .where(and(eq(cityCatalogs.scope, scope), eq(cityCatalogs.revision, expectedRevision)));
      if (result.affectedRows !== 1) throw new CityConflict('Another editor saved changes. Reload before continuing.');
    }
    return catalog;
  }));
}
