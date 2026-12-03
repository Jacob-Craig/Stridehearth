// Fails when the production bundle was built without the React Compiler.
// Compiled components cache through react/compiler-runtime, which marks empty cache slots with the
// `react.memo_cache_sentinel` symbol. A build where the babel wiring in vite.config.ts silently did
// nothing (plugin order, preset rename, plugin API change) contains no such marker.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const COMPILER_MARKER = 'react.memo_cache_sentinel';

/** Returns the bundle files under `distDir`/assets that contain the compiler runtime marker. */
export function findCompilerOutput(distDir) {
  const assets = join(distDir, 'assets');
  if (!existsSync(assets)) {
    throw new Error(`No build output at ${assets}. Run "vite build" first.`);
  }
  return readdirSync(assets)
    .filter((name) => name.endsWith('.js'))
    .filter((name) => readFileSync(join(assets, name), 'utf8').includes(COMPILER_MARKER));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const distDir = resolve(process.argv[2] ?? 'dist');
  const hits = findCompilerOutput(distDir);
  if (hits.length === 0) {
    console.error(
      `React Compiler check failed: no "${COMPILER_MARKER}" in ${distDir}/assets/*.js. ` +
        'The production bundle was built without the React Compiler; check the babel preset in vite.config.ts.',
    );
    process.exit(1);
  }
  console.log(`React Compiler check passed: compiler output found in ${hits.join(', ')}.`);
}
