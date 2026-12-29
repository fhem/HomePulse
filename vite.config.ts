import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Extracts default `ARG KEY="value"` metadata from Containerfile for local dev
 * when VITE_APP_* environment variables are not injected by a container build.
 */
function readContainerfileArgs(): Record<string, string> {
  const result: Record<string, string> = {};
  try {
    const filePath = path.resolve(process.cwd(), 'Containerfile');
    if (!fs.existsSync(filePath)) return result;
    const content = fs.readFileSync(filePath, 'utf-8');
    for (const line of content.split(/\r?\n/)) {
      const m = line.match(/^ARG\s+([A-Z0-9_]+)="([^"]*)"/);
      if (m && m[1]) {
        result[m[1]] = m[2];
      }
    }
  } catch {
    // Ignore when Containerfile is not present in the build context
  }
  return result;
}

const cfArgs = readContainerfileArgs();

export default defineConfig({
  plugins: [react()],
  define: {
    'import.meta.env.VITE_APP_VERSION': JSON.stringify(
      process.env.VITE_APP_VERSION || cfArgs.VERSION || ''
    ),
    'import.meta.env.VITE_APP_MAINTAINER': JSON.stringify(
      process.env.VITE_APP_MAINTAINER || cfArgs.MAINTAINER || ''
    ),
    'import.meta.env.VITE_APP_CONTACT': JSON.stringify(
      process.env.VITE_APP_CONTACT || cfArgs.CONTACT || ''
    ),
    'import.meta.env.VITE_APP_URL': JSON.stringify(
      process.env.VITE_APP_URL || cfArgs.PROJECT_URL || ''
    ),
    'import.meta.env.VITE_APP_SOURCE': JSON.stringify(
      process.env.VITE_APP_SOURCE || cfArgs.SOURCE_URL || ''
    ),
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/fhem': {
        target: process.env.VITE_FHEM_PROXY_TARGET || 'http://localhost:8083',
        changeOrigin: true,
        secure: process.env.VITE_FHEM_PROXY_SECURE !== 'false',
      },
      '/ws': {
        target: process.env.VITE_MQTT_PROXY_TARGET || 'ws://localhost:9001',
        ws: true,
        changeOrigin: true,
      },
    },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom'],
          mqtt: ['mqtt'],
          icons: ['lucide-react'],
        },
      },
    },
  },
});
