import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCsp, cspHash, inlineScripts } from '../../scripts/csp.ts';
import { jsonForScript } from '../../src/lib/json-script.ts';

test('jsonForScript: тег не закривається, дані ті самі', () => {
  const data = { name: '</script><script>alert(1)</script>', sep: 'a\u2028b\u2029c', html: '<!--' };
  const out = jsonForScript(data);
  assert.doesNotMatch(out, /[<\u2028\u2029]/);
  assert.deepEqual(JSON.parse(out), data);
});

test('inlineScripts: лише виконувані скрипти без src', () => {
  const html =
    '<script>a()</script><script type="module">b()</script><script src="/x.js"></script>' +
    '<script type="application/ld+json">{}</script><script type="application/json" data-x>{}</script>';
  assert.deepEqual(inlineScripts(html), ['a()', 'b()']);
});

test('CSP: script-src без unsafe-inline, YouTube — лише з відео', () => {
  const csp = buildCsp([cspHash('a()')], false);
  const scriptSrc = csp.split('; ').find((d) => d.startsWith('script-src'))!;
  assert.match(scriptSrc, /'sha256-[\w+/=]+'/);
  assert.doesNotMatch(scriptSrc, /unsafe/);
  assert.match(csp, /^default-src 'self';/);
  assert.doesNotMatch(csp, /youtube/);
  assert.match(buildCsp([], true), /frame-src [^;]*youtube-nocookie/);
});
