/**
 * Змінні для скриптів у Node (Astro/Vite завантажує їх для збірки сам).
 * Пріоритет: змінні середовища (Vercel, CI) → .env.local (`npx vercel env pull .env.local`) → .env.
 * process.loadEnvFile не перезаписує вже задані змінні, тому .env.local читається першим.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { applyEnvAliases } from './env-aliases.mjs';

export const ROOT = resolve(import.meta.dirname, '../..');

export function loadEnv(): void {
  for (const f of ['.env.local', '.env']) {
    const p = resolve(ROOT, f);
    if (existsSync(p)) process.loadEnvFile(p);
  }
  aliasesUsed = applyEnvAliases();
}

/** Які змінні задано без префікса PUBLIC_ (для лога check-env). */
export let aliasesUsed: string[] = [];

export const env = (k: string): string => (process.env[k] ?? '').trim();

/** URL web app: https://script.google.com/macros/s/<ID>/exec (Workspace: …/a/macros/<домен>/s/<ID>/exec) */
export const GAS_URL_RE = /^https:\/\/script\.google\.com\/(?:a\/macros\/[\w.-]+|macros)\/s\/([\w-]+)\/exec$/;

/** Форма адреси без ID — для лога, коли адреса неправильна. */
export const maskUrl = (u: string) =>
  u.replace(/[\w-]{20,}/g, (id) => `${id.slice(0, 4)}…(${id.length} симв.)`).slice(0, 160);

export const withAction = (url: string, action: string) =>
  `${url}${url.includes('?') ? '&' : '?'}action=${action}`;
