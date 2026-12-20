import { build as buildServer } from 'esbuild';
import { build as buildFrontend } from 'vite';

await buildFrontend();
await buildServer({
  entryPoints: ['server.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  outfile: 'dist-server/server.js',
});
