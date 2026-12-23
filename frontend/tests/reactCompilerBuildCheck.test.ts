import { describe, expect, it } from 'vitest';
import { compiledAppModules } from '../scripts/requireReactCompiler';

const RUNTIME = '/app/node_modules/react/compiler-runtime.js';
const JSX = '/app/node_modules/react/jsx-runtime.js';

function graph(modules: Record<string, string[]>) {
  return {
    getModuleIds: () => Object.keys(modules),
    getModuleInfo: (id: string) => ({ importedIds: modules[id] ?? [] }),
  };
}

describe('React Compiler build check', () => {
  it('finds the app modules that import the compiler runtime', () => {
    const modules = graph({ '/app/src/a.tsx': [JSX, RUNTIME], '/app/src/b.ts': [] });
    expect(compiledAppModules(modules, '/app/src/')).toEqual(['/app/src/a.tsx']);
  });

  it('is not satisfied by a dependency that ships precompiled', () => {
    const modules = graph({
      '/app/src/a.tsx': [JSX],
      '/app/node_modules/precompiled/index.js': [RUNTIME],
    });
    expect(compiledAppModules(modules, '/app/src/')).toEqual([]);
  });
});
