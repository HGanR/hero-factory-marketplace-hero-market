/** Until dedicated City V2 storage is provisioned, this branch runs browser-only planning.
 * Never authorize city catalog SQL on the application's shared DATABASE_URL. */
export function cityBrowserDraftMode(env: { VERCEL_ENV?: string; VERCEL_GIT_COMMIT_REF?: string } = process.env) {
  return env.VERCEL_ENV === 'preview' && ['feat/troo-city-v2-world-foundation-20261230','fix/troo-verse-airport-interaction-20261230','fix/troo-verse-architectural-lighting-20261230'].includes(env.VERCEL_GIT_COMMIT_REF??'');
}

/** Standalone world is public on a future production release. No landing-page
 * toggle, and preview eligibility remains restricted to the reviewed branch. */
export function verseWorldAvailable(env: { VERCEL_ENV?: string; VERCEL_GIT_COMMIT_REF?: string } = process.env){
 return env.VERCEL_ENV==='production'||cityBrowserDraftMode(env);
}
