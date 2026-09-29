import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';

/* public/legacy/flowblocks.html is the frozen original editor: the parity oracle for tests/core
 * and the stylesheet source for scripts/build-editor-css.mjs. It must stay in the repo, but it
 * must not be deployed — served from the app's origin it would sit next to the Firebase session
 * with its own (never fully audited) innerHTML sinks. Only the landing page is served from there. */
const NOT_DEPLOYED = ['legacy/flowblocks.html'];
function excludeFromBuild(files) {
  let outDir = 'dist';
  return {
    name: 'flowblocks-exclude-from-build',
    apply: 'build',
    configResolved(config) { outDir = path.resolve(config.root, config.build.outDir); },
    closeBundle() { for (const f of files) fs.rmSync(path.join(outDir, f), { force: true }); }
  };
}

// Vendor chunks change far less often than app code, so they stay cached across deploys.
const VENDOR_CHUNKS = [
  ['vendor-firebase', /node_modules[\/](@firebase|firebase)[\/]/],
  ['vendor-react', /node_modules[\/](react|react-dom|react-router|react-router-dom|scheduler)[\/]/]
];

export default defineConfig({
  server: { host: true },
  plugins: [excludeFromBuild(NOT_DEPLOYED)],
  build: {
    outDir: 'dist',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (/[\/]@?firebase[\/]analytics|[\/]@firebase[\/]installations/.test(id)) return undefined; // lazy, see firebase/config.js
          for (const [name, re] of VENDOR_CHUNKS) if (re.test(id)) return name;
          return undefined;
        }
      }
    }
  }
});
