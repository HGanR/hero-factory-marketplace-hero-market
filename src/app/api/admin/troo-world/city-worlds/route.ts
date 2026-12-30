import { NextRequest, NextResponse } from 'next/server';
import { engineRouteActor, requireSameOrigin, EngineAccessError } from '@/lib/security/engine-route-access';
import { CITY_ASSET_KEYS } from '@/lib/troo-world/city-assets';
import { CityInputError, CityConflict, parseCityCommand } from '@/lib/troo-world/city-catalog';
import { canActivateCityPreview, loadCityCatalog, mutateCityCatalog } from '@/lib/troo-world/city-store';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
async function admin(request: NextRequest) {
  if (!(await engineRouteActor(request)).admin) throw new EngineAccessError('Administrator access required.', 403);
}
function failure(error: unknown) {
  if (error instanceof EngineAccessError) return json({ ok: false, error: error.message }, error.status);
  if (error instanceof CityInputError) return json({ ok: false, error: error.message }, 400);
  if (error instanceof CityConflict || (error as { code?: string; cause?: { code?: string } })?.code === 'ER_DUP_ENTRY' || (error as { cause?: { code?: string } })?.cause?.code === 'ER_DUP_ENTRY') return json({ ok: false, error: 'City catalog changed. Reload and try again.' }, 409);
  return json({ ok: false, error: 'City V2 storage unavailable. Verify the isolated catalog schema.' }, 503);
}
export async function GET(request: NextRequest) {
  try {
    await admin(request);
    return json({ ok: true, catalog: await loadCityCatalog(), previewActivation: canActivateCityPreview() });
  } catch (error) { return failure(error); }
}
export async function POST(request: NextRequest) {
  try {
    await admin(request);
    requireSameOrigin(request);
    const reader = request.body?.getReader();
    if (!reader) throw new CityInputError('Missing city command.');
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let size = 0, raw = '';
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 160000) { await reader.cancel(); return json({ ok: false, error: 'City command too large.' }, 413); }
        raw += decoder.decode(value, { stream: true });
      }
      raw += decoder.decode();
    } catch { throw new CityInputError('Invalid city request.'); }
    finally { reader.releaseLock(); }
    let value: unknown;
    try { value = JSON.parse(raw); } catch { throw new CityInputError('Invalid city command.'); }
    const { expectedRevision, command } = parseCityCommand(value, CITY_ASSET_KEYS);
    return json({ ok: true, catalog: await mutateCityCatalog(expectedRevision, command), previewActivation: canActivateCityPreview() });
  } catch (error) { return failure(error); }
}
