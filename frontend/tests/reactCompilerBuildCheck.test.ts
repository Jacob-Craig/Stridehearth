import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs build script without type declarations
import { COMPILER_MARKER, findCompilerOutput } from '../scripts/check-react-compiler.mjs';

describe('React Compiler build check', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  function dist(files: Record<string, string>): string {
    const dir = mkdtempSync(join(tmpdir(), 'dist-'));
    dirs.push(dir);
    mkdirSync(join(dir, 'assets'));
    for (const [name, body] of Object.entries(files))
      writeFileSync(join(dir, 'assets', name), body);
    return dir;
  }

  it('finds the chunk that contains compiler output', () => {
    const d = dist({ 'a.js': 'x', 'b.js': `Symbol.for("${COMPILER_MARKER}")` });
    expect(findCompilerOutput(d)).toEqual(['b.js']);
  });

  it('finds nothing in a bundle built without the compiler', () => {
    expect(findCompilerOutput(dist({ 'a.js': 'const x = 1' }))).toEqual([]);
  });

  it('throws when there is no build output', () => {
    expect(() => findCompilerOutput(join(tmpdir(), 'no-such-dist'))).toThrow(/Run "vite build"/);
  });
});
