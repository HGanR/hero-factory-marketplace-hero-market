import { applyCityCommand, emptyCatalog, ORIGINAL_CITY, validateCatalog, CityInputError, type CityCatalog, type CityCommand } from './city-catalog';

const MAX_BYTES = 512_000;
export const CITY_LOCAL_KEY = 'troo-city-v2:private-planning:v1';
type DraftStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function readLocalCatalog(storage: DraftStorage, assetKeys: ReadonlySet<string>): CityCatalog {
  const raw = storage.getItem(CITY_LOCAL_KEY);
  if (raw === null) return emptyCatalog();
  return decodeLocalCatalog(raw, assetKeys);
}

function decodeLocalCatalog(raw: string, assetKeys: ReadonlySet<string>): CityCatalog {
  if (raw.length > MAX_BYTES) throw new CityInputError('Local city file is too large.');
  const catalog = validateCatalog(JSON.parse(raw), assetKeys);
  if (catalog.activeId !== ORIGINAL_CITY || catalog.cities.some(city => city.published !== null)) {
    throw new CityInputError('Local drafts cannot include published or active cities.');
  }
  return catalog;
}

/** Browser-only planning. Never writes to the server, legacy world, or public view. */
export function saveLocalCommand(storage: DraftStorage, assetKeys: ReadonlySet<string>,
  expectedRevision: number, command: CityCommand, newId: () => string): CityCatalog {
  if (command.action !== 'create' && command.action !== 'save') {
    throw new CityInputError('Local drafts cannot publish or activate a city.');
  }
  const next = applyCityCommand(readLocalCatalog(storage, assetKeys), expectedRevision, command, assetKeys, {
    newId, previewActivation: false
  });
  const raw = JSON.stringify(next);
  if (raw.length > MAX_BYTES) throw new CityInputError('Local city file is too large.');
  storage.setItem(CITY_LOCAL_KEY, raw);
  if (storage.getItem(CITY_LOCAL_KEY) !== raw) throw new Error('Local save could not be confirmed. Reload before editing.');
  return next;
}

/** Recover a portable backup only into a new, empty browser catalog. */
export function importLocalCatalog(storage: DraftStorage, assetKeys: ReadonlySet<string>, raw: string): CityCatalog {
  if (readLocalCatalog(storage, assetKeys).revision !== 0) {
    throw new CityInputError('Import requires an empty browser catalog. Existing drafts were preserved.');
  }
  const next = decodeLocalCatalog(raw, assetKeys);
  const serialized = JSON.stringify(next);
  storage.setItem(CITY_LOCAL_KEY, serialized);
  if (storage.getItem(CITY_LOCAL_KEY) !== serialized) throw new Error('Local import could not be confirmed.');
  return next;
}
