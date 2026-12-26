import path from 'node:path';
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@krikbuzz/shared-types': path.resolve(__dirname, 'packages/shared-types/src/index.ts'),
      '@krikbuzz/ai-provider': path.resolve(__dirname, 'packages/ai-provider/src/index.ts'),
      '@krikbuzz/api-contracts': path.resolve(__dirname, 'packages/api-contracts/src/index.ts'),
      '@krikbuzz/validation': path.resolve(__dirname, 'packages/validation/src/index.ts'),
      '@krikbuzz/cricket-engine': path.resolve(__dirname, 'packages/cricket-engine/src/index.ts'),
    },
  },
  test: {
    globals: true,
    root: './',
    include: ['tests/integration/**/*.spec.ts'],
    environment: 'node',
    testTimeout: 30000,
    hookTimeout: 30000,
    fileParallelism: false,
    pool: 'threads',
    poolOptions: {
      threads: {
        singleThread: true,
      },
    },
  },
  plugins: [
    swc.vite({
      module: { type: 'es6' },
      jsc: {
        parser: {
          syntax: 'typescript',
          decorators: true,
        },
        transform: {
          legacyDecorator: true,
          decoratorMetadata: true,
        },
      },
    }),
  ],
});
