import { oxogConfig } from './eslint.base.mjs';

export default [
  // Browser globals: src/utils/browser.ts uses requestAnimationFrame, requestIdleCallback and document.
  ...oxogConfig({ browser: true }),
  {
    // Repo policy kept from the 1.x config: explicit return types on the public surface,
    // no non-null assertions and no stray console output in library code.
    files: ['src/**/*.ts'],
    rules: {
      '@typescript-eslint/explicit-function-return-type': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      'no-console': ['warn', { allow: ['warn', 'error'] }],
    },
  },
];
