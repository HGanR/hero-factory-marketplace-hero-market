// Build-only isolation: keep the runtime environment unchanged.
'use strict';
const { spawnSync } = require('node:child_process');
const { existsSync } = require('node:fs');
const { join } = require('node:path');
const root = join(__dirname, '..');

// Do not permit Next.js (or another loader) to repopulate credentials from
// local dotenv files. Vercel injects its configured environment at execution.
for (const file of ['.env', '.env.local', '.env.production', '.env.production.local']) {
  if (existsSync(join(root, file))) {
    console.error('Build database guard: refusing build with local dotenv file: ' + file);
    process.exit(1);
  }
}
const databaseKeys = [
  'DATABASE_URL',
  'QA_DATABASE_URL',
  'SKIPPER_CAMPAIGN_VALIDATION_DATABASE_URL',
  'SKIPPER_WORKFORCE_DATABASE_URL',
];

const env = { ...process.env };

for (const key of databaseKeys) {
  env[key] = '';
}

console.log('Build database guard: all four database connection variables withheld from build subprocess.');
const result = spawnSync('npm', ['run', 'build'], { cwd: root, env, stdio: 'inherit', shell: false });
if (result.error) {
  console.error('Build database guard: unable to start build:', result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 1);
