/**
 * Content-Security-Policy — одне джерело для vercel.json (build-vercel.ts) і .htaccess (build-htaccess.ts).
 *
 * Поки що Report-Only: браузер лише пише порушення в консоль і нічого не блокує.
 * Inline-скрипти дозволені за sha256: Astro вбудовує малі модулі в HTML, тож хеші рахуються зі збірки.
 * Змінили такий скрипт → `npm run build` впаде з підказкою запустити `npm run gen:vercel`.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const CSP_HEADER = 'Content-Security-Policy-Report-Only';

/** Блоки даних (JSON-LD, application/json) браузер не виконує — хеш їм не потрібен. */
const DATA_TYPE = /\btype\s*=\s*["']?application\/(?:ld\+)?json\b/i;

/** Вміст inline-скриптів, які браузер виконує. */
export function inlineScripts(html: string): string[] {
  return [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter(([, attrs = '']) => !/\bsrc\s*=/i.test(attrs) && !DATA_TYPE.test(attrs))
    .map(([, , body = '']) => body);
}

export const cspHash = (code: string) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`;

/** Хеші всіх inline-скриптів збірки, без повторів, у сталому порядку. */
export function collectHashes(dist: string): string[] {
  const hashes = new Set<string>();
  for (const f of readdirSync(dist, { recursive: true, encoding: 'utf8' })) {
    if (!f.endsWith('.html')) continue;
    for (const code of inlineScripts(readFileSync(join(dist, f), 'utf8'))) hashes.add(cspHash(code));
  }
  if (!hashes.size) throw new Error(`csp: у ${dist} немає inline-скриптів — збірка неповна?`);
  return [...hashes].sort();
}

/** `video` — чи задано videoUrl у content/home.json (LineVideo відкриває YouTube). */
export function buildCsp(hashes: string[], video: boolean): string {
  const turnstile = 'https://challenges.cloudflare.com';
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    // gtag.js — лише після згоди (CookieBanner); Turnstile — лише якщо задано ключ
    'script-src': ["'self'", ...hashes, 'https://www.googletagmanager.com', turnstile],
    // Astro інлайнить увесь CSS, а компоненти мають атрибути style
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'https://www.googletagmanager.com', 'https://*.google-analytics.com'],
    'font-src': ["'self'"],
    // Заявки й ціни: script.google.com відповідає редіректом на script.googleusercontent.com
    'connect-src': [
      "'self'",
      'https://script.google.com',
      'https://script.googleusercontent.com',
      'https://www.googletagmanager.com',
      'https://*.google-analytics.com',
      'https://*.analytics.google.com',
    ],
    // Карта на /contacts — після згоди; відео — після кліку
    'frame-src': [
      'https://www.google.com',
      turnstile,
      ...(video ? ['https://www.youtube-nocookie.com'] : []),
    ],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    // Без JavaScript форма надсилається звичайним POST на той самий web app
    'form-action': ["'self'", 'https://script.google.com', 'https://script.googleusercontent.com'],
    'frame-ancestors': ["'self'"],
  };
  return Object.entries(directives)
    .map(([k, v]) => `${k} ${v.join(' ')}`)
    .join('; ');
}

/** Готове значення заголовка для зібраної теки. */
export function cspFor(root: string, dist: string): string {
  const home = JSON.parse(readFileSync(join(root, 'content/home.json'), 'utf8')) as { videoUrl?: string };
  return buildCsp(collectHashes(dist), Boolean(home.videoUrl));
}
