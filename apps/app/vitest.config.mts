import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// App-layer unit tests run in Node: react-native is stubbed (only Platform is used by the
// modules under test) and local storage is mocked per test file.
export default defineConfig({
  resolve: {
    alias: { 'react-native': fileURLToPath(new URL('./test/stubs/react-native.ts', import.meta.url)) },
  },
  test: { include: ['test/**/*.test.ts'], environment: 'node' },
});
