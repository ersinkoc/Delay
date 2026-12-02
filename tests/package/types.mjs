// Runs against the installed package archive (see scripts/check-package.mjs).
// Type-checks real usage of both resolutions with `moduleResolution: NodeNext`:
// the default export must be callable from ESM and CommonJS (1.0.3 shipped one
// CommonJS-flavoured .d.ts, so `import delay from` was not callable in ESM).
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

// The scratch project has no TypeScript; use the repo's. `npm run` sets npm_package_json.
if (!process.env.npm_package_json) {
  throw new Error('Run this through `npm run test:package` (npm_package_json is not set).');
}
const root = dirname(process.env.npm_package_json);

writeFileSync(
  'usage.mts',
  `import delay, { DelayError, type DelayOptions } from '@oxog/delay';\n` +
    `const options: DelayOptions = { unref: true };\n` +
    `export const p: Promise<void> = delay(1, options).then(() => delay.seconds(0));\n` +
    `export const isError = (e: unknown): boolean => e instanceof DelayError;\n` +
    `export const search = delay.debounce((query: string): number => query.length, 10);\n`
);
writeFileSync(
  'usage.cts',
  `import lib = require('@oxog/delay');\n` +
    `export const p: Promise<void> = lib.default(1).then(() => lib.delay.for('1ms'));\n`
);
execFileSync(
  process.execPath,
  [
    join(root, 'node_modules/typescript/bin/tsc'),
    '--noEmit',
    '--strict',
    '--module',
    'NodeNext',
    '--moduleResolution',
    'NodeNext',
    '--types',
    'node',
    '--typeRoots',
    join(root, 'node_modules/@types'),
    'usage.mts',
    'usage.cts',
  ],
  { stdio: 'inherit' }
);
console.log('Type usage ok');
