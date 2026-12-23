import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

/**
 * Браузерні скрипти (src/scripts) не тягнуть серверних бібліотек: zod (через *-schema.ts)
 * важить ~13 КБ gzip і з'їдає бюджет JS головної (≤ 25 КБ).
 */
const scripts = readdirSync('src/scripts').filter((f) => f.endsWith('.ts'));

for (const f of scripts) {
  test(`браузерний скрипт ${f}: без zod, ≤ 8 КБ gzip`, async () => {
    const out = await build({
      entryPoints: [`src/scripts/${f}`],
      bundle: true,
      minify: true,
      write: false,
      format: 'esm',
      platform: 'browser',
      tsconfig: 'tsconfig.json',
      logLevel: 'silent',
    });
    const js = out.outputFiles[0]!.text;
    assert.doesNotMatch(js, /ZodError|zod/i, `${f}: у бандл потрапив zod`);
    const kb = gzipSync(js).length / 1024;
    assert.ok(kb <= 8, `${f}: ${kb.toFixed(1)} КБ gzip`);
  });
}
