import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// During development (npm run dev) every /api request is forwarded to the
// Node + MySQL server (npm run server, default port 3000). The browser talks
// only to http://localhost:5173, so session cookies work without CORS issues.
const API_TARGET = process.env.VITE_API_TARGET || 'http://localhost:3000';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: API_TARGET,
        changeOrigin: false
      }
    }
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom', 'react-router-dom'],
          redux: ['@reduxjs/toolkit', 'react-redux']
        }
      }
    }
  }
});
