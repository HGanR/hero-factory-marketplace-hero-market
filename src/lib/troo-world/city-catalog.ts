/** City V2, independent from the original Green Terrain snapshot and presence rooms. */
export const ORIGINAL_CITY = 'green-terrain';
export const MAX_CITIES = 12;
export const MAX_PLACEMENTS = 80;
export const CITY_WORLD_TYPE = 'city-v2' as const;
export type CityPlacement = { id: string; assetKey: string; x: number; z: number; yaw: number; scale: number };
export type CityLayout = { version: 1; avatarMode: 'rigged-human'; placements: CityPlacement[] };
export type City = { id: string; name: string; draft: CityLayout; draftRevision: number; published: null | { revision: number; layout: CityLayout } };
export type CityCatalog = { version: 1; revision: number; activeId: string; cities: City[] };
export type CityCommand =
  | { action: 'create'; name: string }
  | { action: 'save'; id: string; layout: CityLayout }
  | { action: 'publish'; id: string }
  | { action: 'activate'; id: string };
export class CityInputError extends Error {}
export class CityConflict extends Error {}
export const emptyLayout = (): CityLayout => ({ version: 1, avatarMode: 'rigged-human', placements: [] });
export const emptyCatalog = (): CityCatalog => ({ version: 1, revision: 0, activeId: ORIGINAL_CITY, cities: [] });

function fail(message: string): never { throw new CityInputError(message); }
function record(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('Invalid city data.');
  const r = value as Record<string, unknown>;
  if (Object.keys(r).length !== keys.length || keys.some(key => !Object.hasOwn(r, key))) fail('Invalid city fields.');
  return r;
}
function bound(value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) fail('Invalid placement value.');
  return value;
}
function revision(value: unknown): number {
  const n = bound(value, 0, 2147483646);
  if (!Number.isSafeInteger(n)) fail('Invalid city revision.');
  return n;
}
function id(value: unknown): string {
  if (typeof value !== 'string' || !/^c-[a-f0-9]{32}$/.test(value)) fail('Invalid city identity.');
  return value;
}
function placementId(value: unknown): string {
  if (typeof value !== 'string' || !/^p-[a-f0-9]{32}$/.test(value)) fail('Invalid placement identity.');
  return value;
}
function name(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 80 || /[\x00-\x1f\x7f]/.test(value)) fail('Enter a city name, up to 80 characters.');
  const n = value.trim();
  if (['troo town', 'troo-town', 'green-terrain', 'troo world', 'troo-world'].includes(n.toLowerCase())) fail('Choose a distinct city name.');
  return n;
}
export function validateCityLayout(value: unknown, assetKeys: ReadonlySet<string>): CityLayout {
  const r = record(value, ['version', 'avatarMode', 'placements']);
  if (r.version !== 1 || r.avatarMode !== 'rigged-human' || !Array.isArray(r.placements) || r.placements.length > MAX_PLACEMENTS) fail('Invalid City V2 layout.');
  const placements = r.placements.map(value => {
    const p = record(value, ['id', 'assetKey', 'x', 'z', 'yaw', 'scale']);
    if (typeof p.assetKey !== 'string' || !assetKeys.has(p.assetKey)) fail('Choose an asset from the city library.');
    return { id: placementId(p.id), assetKey: p.assetKey, x: bound(p.x, -150, 150), z: bound(p.z, -150, 150), yaw: bound(p.yaw, -180, 180), scale: bound(p.scale, .05, 10) };
  });
  if (new Set(placements.map(p => p.id)).size !== placements.length) fail('Duplicate placement identity.');
  return { version: 1, avatarMode: 'rigged-human', placements };
}
export function validateCatalog(value: unknown, assetKeys: ReadonlySet<string>): CityCatalog {
  const r = record(value, ['version','revision','activeId','cities']);
  if (r.version !== 1 || !Array.isArray(r.cities) || r.cities.length > MAX_CITIES) fail('Invalid city catalog.');
  const rev = revision(r.revision);
  const cities = r.cities.map(value => {
    const c = record(value, ['id','name','draft','draftRevision','published']);
    const draftRevision = revision(c.draftRevision);
    if (draftRevision < 1 || draftRevision > rev) fail('Invalid draft revision.');
    let published: City['published'] = null;
    if (c.published !== null) {
      const p = record(c.published, ['revision','layout']);
      const n = revision(p.revision);
      if (n < 1 || n > draftRevision) fail('Invalid published revision.');
      published = { revision: n, layout: validateCityLayout(p.layout, assetKeys) };
      if (!published.layout.placements.length) fail('Published city is empty.');
    }
    return { id: id(c.id), name: name(c.name), draft: validateCityLayout(c.draft, assetKeys), draftRevision, published };
  });
  if (new Set(cities.map(c => c.id)).size !== cities.length || new Set(cities.map(c => c.name.toLowerCase())).size !== cities.length) fail('Duplicate city.');
  const activeId = r.activeId === ORIGINAL_CITY ? ORIGINAL_CITY : id(r.activeId);
  if (activeId !== ORIGINAL_CITY && !cities.some(c => c.id === activeId && c.published)) fail('Active city has no published layout.');
  return { version: 1, revision: rev, activeId, cities };
}
export function parseCityCommand(value: unknown, assetKeys: ReadonlySet<string>): { expectedRevision: number; command: CityCommand } {
  const r = record(value, ['expectedRevision','command']);
  if (!r.command || typeof r.command !== 'object' || Array.isArray(r.command)) fail('Invalid city command.');
  const action = (r.command as Record<string, unknown>).action;
  let command: CityCommand;
  if (action === 'create') {
    const c = record(r.command,['action','name']);
    command = { action, name: name(c.name) };
  } else if (action === 'save') {
    const c = record(r.command,['action','id','layout']);
    command = { action, id: id(c.id), layout: validateCityLayout(c.layout, assetKeys) };
  } else if (action === 'publish' || action === 'activate') {
    const c = record(r.command,['action','id']);
    command = { action, id: action === 'activate' && c.id === ORIGINAL_CITY ? ORIGINAL_CITY : id(c.id) };
  } else fail('Unknown city command.');
  return { expectedRevision: revision(r.expectedRevision), command };
}

/** No legacy mutation, no fallback copying; a single revision guards every change. */
export function applyCityCommand(current: CityCatalog, expectedRevision: number, command: CityCommand, assetKeys: ReadonlySet<string>, options: { newId: () => string; previewActivation: boolean }): CityCatalog {
  const next = validateCatalog(current, assetKeys);
  if (expectedRevision !== next.revision) throw new CityConflict('Another editor saved changes. Reload before continuing.');
  const rev = revision(next.revision + 1);
  if (command.action === 'create') {
    if (next.cities.length >= MAX_CITIES) fail('City limit reached.');
    const title = name(command.name);
    if (next.cities.some(c => c.name.toLowerCase() === title.toLowerCase())) fail('City name already exists.');
    const newId = id(options.newId());
    if (next.cities.some(c => c.id === newId)) fail('City identity already exists.');
    next.cities.push({ id: newId, name: title, draft: emptyLayout(), draftRevision: rev, published: null });
  } else if (command.action === 'activate' && command.id === ORIGINAL_CITY) {
    next.activeId = ORIGINAL_CITY;
  } else {
    const city = next.cities.find(c => c.id === command.id);
    if (!city) fail('City not found.');
    if (command.action === 'save') {
      city.draft = validateCityLayout(command.layout, assetKeys);
      city.draftRevision = rev;
    } else if (command.action === 'publish') {
      if (!options.previewActivation) fail('Preview publication is available only in an isolated preview.');
      if (!city.draft.placements.length) fail('Add at least one asset before publishing a preview.');
      // The active revision cannot be replaced implicitly by publishing a draft.
      if (next.activeId === city.id) fail('Switch to the original city before publishing a new revision.');
      city.published = { revision: city.draftRevision, layout: structuredClone(city.draft) };
    } else if (command.action === 'activate') {
      if (!options.previewActivation) fail('Public activation is locked until the playable City V2 runtime is approved.');
      if (!city.published) fail('Publish a saved preview before activating.');
      next.activeId = city.id;
    }
  }
  return validateCatalog({ ...next, revision: rev }, assetKeys);
}
/** Public data is derived only from the selected published snapshot, never a draft. */
export function activeCityView(catalog: CityCatalog) {
  if (catalog.activeId === ORIGINAL_CITY) return { id: ORIGINAL_CITY, name: 'TROO Town', original: true as const };
  const city = catalog.cities.find(c => c.id === catalog.activeId);
  if (!city?.published) throw new CityInputError('Active city is unavailable.');
  return { id: city.id, name: city.name, original: false as const, revision: city.published.revision, layout: structuredClone(city.published.layout) };
}
