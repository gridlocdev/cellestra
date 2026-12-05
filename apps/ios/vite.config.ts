import { defineConfig } from 'vite';

// The bridge is a classic script, not a module: it has to put `window.cellestraNative` in place before the web
// client's module script runs.
export default defineConfig({
  build: {
    // The bridge takes a few constants and the scheduler from the UI package. Its modules have no side effects the
    // bridge needs, and the web client runs its own copy, so none of the rest comes along.
    rolldownOptions: { treeshake: { moduleSideEffects: (id: string) => !id.includes('/packages/') } },
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true,
    lib: {
      entry: 'src/main.ts',
      formats: ['iife'],
      name: 'CellestraIosBridge',
      fileName: () => 'cellestra-ios-bridge.js',
    },
  },
});
