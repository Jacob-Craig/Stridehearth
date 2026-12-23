import type { Plugin } from 'vite';

/** What {@link compiledAppModules} needs of the build's module graph. */
export interface ModuleGraph {
  getModuleIds(): Iterable<string>;
  getModuleInfo(id: string): { importedIds: readonly string[] } | null;
}

const COMPILER_RUNTIME = /[\\/]react[\\/]compiler-runtime/;

/**
 * The app's own modules (those under `srcDir`) that the React Compiler compiled: it makes each import
 * `react/compiler-runtime`. The bundle's text cannot tell, because react-dom itself contains the runtime's
 * `react.memo_cache_sentinel` marker, and a dependency may ship precompiled.
 */
export function compiledAppModules(graph: ModuleGraph, srcDir: string): string[] {
  return [...graph.getModuleIds()].filter(
    (id) =>
      id.startsWith(srcDir) &&
      graph.getModuleInfo(id)?.importedIds.some((imported) => COMPILER_RUNTIME.test(imported)),
  );
}

/**
 * Fails the production build when the React Compiler compiled none of the app, as when the babel wiring in
 * vite.config.ts silently does nothing (plugin order, preset rename, plugin API change).
 */
export function requireReactCompiler(): Plugin {
  let srcDir = '';
  return {
    name: 'stridehearth:require-react-compiler',
    apply: 'build',
    configResolved(config) {
      srcDir = `${config.root}/src/`;
    },
    generateBundle() {
      if (compiledAppModules(this, srcDir).length === 0) {
        this.error(
          `The React Compiler compiled no module under ${srcDir}. Check the babel preset in vite.config.ts.`,
        );
      }
    },
  };
}
