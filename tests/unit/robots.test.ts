import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { robotsAllows } from '../../scripts/lib/robots.ts';

test('robots.txt сайту: Google і Bing — усе, крім /dev/', () => {
  const txt = readFileSync('public/robots.txt', 'utf8');
  for (const bot of ['Googlebot', 'bingbot']) {
    assert.equal(robotsAllows(txt, bot, '/price'), true);
    assert.equal(robotsAllows(txt, bot, '/dev/content'), false);
  }
});

test('robots.txt: хостинг дописує свій список ботів із Disallow: / — Google це не зачіпає', () => {
  const txt =
    'User-agent: *\nAllow: /\n\nUser-Agent: CCBot\nUser-Agent: Applebot\nDisallow: /\n\nUser-agent: *\nDisallow: /dev/\n';
  assert.equal(robotsAllows(txt, 'Googlebot', '/price'), true);
  assert.equal(robotsAllows(txt, 'Googlebot', '/dev/x'), false);
  assert.equal(robotsAllows(txt, 'CCBot', '/price'), false);
  assert.equal(robotsAllows(txt, 'applebot', '/price'), false);
});

test('robots.txt: закритий сайт', () => {
  assert.equal(robotsAllows('User-agent: *\nDisallow: /', 'Googlebot', '/'), false);
  assert.equal(robotsAllows('User-agent: *\nDisallow:', 'Googlebot', '/'), true);
});
