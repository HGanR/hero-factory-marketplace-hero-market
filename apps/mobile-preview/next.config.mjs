import { fileURLToPath } from 'node:url';
if (process.env.VERCEL_ENV === 'production') {
  throw new Error('This target is for protected Preview deployments only. Do not promote it over the website.');
}
export default {
  outputFileTracingRoot: fileURLToPath(new URL(".", import.meta.url)),
  experimental: { cpus: 2 },
  async redirects() {
    return [{ source: '/mobile.welcome', destination: 'https://troothhurtz.app/welcome-center', permanent: false }, ...['/app/dashboard', '/troo-town', '/wallet-dashboard'].map(source => ({ source, destination: `https://troothhurtz.app${source}`, permanent: false }))];
  }
};
