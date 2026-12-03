import { defineConfig } from 'vite';
import { sites } from './scripts/vite/sites-vite-plugin';
import { configureToolEnvironment } from './scripts/tool-environment.mjs';
export default defineConfig(async () => {
  configureToolEnvironment(process.cwd());
  const { cloudflare } = await import('@cloudflare/vite-plugin');
  return {
    plugins: [sites({ mockAuth: true }), cloudflare({
      viteEnvironment: { name: 'server' },
      inspectorPort: false,
      config: {
        name: 'veilfall', main: './server/index.js', compatibility_date: '2026-11-18',
        compatibility_flags: ['nodejs_compat'],
        assets: { binding: 'ASSETS', run_worker_first: ['/api/*'] },
        d1_databases: [{ binding: 'DB', database_name: 'veilfall', database_id: '00000000-0000-4000-8000-000000000000' }],
      },
    })],
    server: { watch: { useFsEvents: false, usePolling: true } },
  };
});
