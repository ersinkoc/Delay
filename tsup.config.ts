import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  clean: true,
  // The package also runs in browsers; keep the syntax level of the 1.x builds.
  target: 'es2020',
  // Class expressions would otherwise be named _DelayError etc. (DelayError.name).
  keepNames: true,
  platform: 'neutral',
  sourcemap: false,
  splitting: false,
  treeshake: false,
});
