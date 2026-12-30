import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  root: 'client',
  base: './',
  plugins: [react()],
  // старые браузеры телевизоров
  build: { outDir: '../docs', emptyOutDir: true, target: ['chrome63', 'safari13'] },
});
