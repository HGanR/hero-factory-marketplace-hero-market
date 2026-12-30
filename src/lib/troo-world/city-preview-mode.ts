/** Until dedicated City V2 storage is provisioned, this branch runs browser-only planning.
 * Never authorize city catalog SQL on the application's shared DATABASE_URL. */
export function cityBrowserDraftMode(env: { VERCEL_ENV?: string; VERCEL_GIT_COMMIT_REF?: string } = process.env) {
  return env.VERCEL_ENV === 'preview' && env.VERCEL_GIT_COMMIT_REF === 'feat/troo-city-v2-world-foundation-20261230';
}
