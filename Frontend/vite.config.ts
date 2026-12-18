import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const upstream = 'http://backend:8000';

  return {
    plugins: [react()],
    server: {
      port: 8000,
      strictPort: true,
      proxy: {
        // Forward API requests through the local backend during development.
        '/api/authenticate': {
          target:upstream,
          changeOrigin: true,
          secure: false,
        },
        '/api/quotas': {
          target:upstream,
          changeOrigin: true,
          secure: false,
        },
        '/api/reservations': {
          target:upstream,
          changeOrigin: true,
          secure: false,
        },
        '/api/serving-round-quotas': {
          target:upstream,
          changeOrigin: true,
          secure: false,
        },
        '/api': {
          target: upstream,
          changeOrigin: true,
          secure: false,
        },
      },
    },
  };
});
