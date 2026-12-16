import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// No `define` here: nothing from the server environment may reach the browser
// bundle. Only VITE_* variables are exposed, through import.meta.env.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 3000,
  },
  build: {
    outDir: 'dist',
    rollupOptions: {
      output: {
        // Long-lived vendor chunks. Heavy libraries (recharts, jspdf, excel,
        // qr-code-styling) are only reached through lazy routes / dynamic import().
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/node_modules\/(react|react-dom|scheduler|react-router|react-router-dom)\//.test(id)) return 'react';
          if (id.includes('node_modules/@supabase/')) return 'supabase';
          return undefined;
        },
      },
    },
  },
});
