import { defineConfig } from 'vite';

// Vendor chunks change far less often than app code, so they stay cached across deploys.
const VENDOR_CHUNKS = [
  ['vendor-firebase', /node_modules[\/](@firebase|firebase)[\/]/],
  ['vendor-react', /node_modules[\/](react|react-dom|react-router|react-router-dom|scheduler)[\/]/]
];

export default defineConfig({
  server: { host: true },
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
