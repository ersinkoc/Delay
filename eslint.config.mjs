import { oxogConfig } from './eslint.base.mjs';

export default [
  // Browser globals: src/utils/browser.ts uses requestAnimationFrame, requestIdleCallback and document.
  // '**/*.json': the base's test glob '**/*.test.*' also matches tsconfig.test.json.
  ...oxogConfig({ browser: true, ignores: ['**/*.json'] }),
  {
    // Work around eslint.base.mjs: its plain-JS block replaces languageOptions wholesale,
    // so the type-aware parserOptions.project leaks into .js/.mjs/.cjs files and they fail
    // to parse ("file was not found in any of the provided projects").
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: { parserOptions: { project: false, projectService: false, program: null } },
  },
  {
    // CommonJS files (the packed-archive smoke test) load modules with require().
    files: ['**/*.cjs'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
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
  {
    files: ['**/*.ts'],
    rules: {
      // The library forwards whatever a user callback threw or rejected with, unchanged,
      // so `reject(error)` with a caught `unknown` value is intended.
      '@typescript-eslint/prefer-promise-reject-errors': ['error', { allowThrowingUnknown: true }],
      // Timer handles are declared before the cleanup closures that read them and assigned
      // once afterwards; a `const` at the assignment would put those reads in the TDZ.
      'prefer-const': ['error', { ignoreReadBeforeAssign: true }],
    },
  },
];
