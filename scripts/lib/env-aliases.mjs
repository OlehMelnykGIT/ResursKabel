/**
 * Назви без префікса PUBLIC_ (так їх можна задати на Vercel, якщо він не пропускає PUBLIC_*):
 *   GAS_URL → PUBLIC_GAS_URL, FORM_KEY → PUBLIC_FORM_KEY,
 *   TURNSTILE_SITEKEY → PUBLIC_TURNSTILE_SITEKEY, FORM_DISABLED → PUBLIC_FORM_DISABLED.
 * Копіюються в process.env до збірки (astro.config.mjs, scripts/lib/env.ts). Задане PUBLIC_* має пріоритет.
 * Обидва значення однаково потрапляють у HTML, тож секретів тут бути не може.
 */
export const ENV_ALIASES = ['GAS_URL', 'FORM_KEY', 'TURNSTILE_SITEKEY', 'FORM_DISABLED'];

/** Прибирає те, що легко вставити разом з адресою: пробіли, лапки, кінцевий «/». */
export function cleanUrl(v) {
  return String(v ?? '')
    .trim()
    .replace(/^(['"])(.*)\1$/, '$2')
    .trim()
    .replace(/\/+$/, '');
}

/** @returns {string[]} які змінні взято з назв без префікса */
export function applyEnvAliases(env = process.env) {
  const used = [];
  for (const k of ENV_ALIASES) {
    const pub = 'PUBLIC_' + k;
    if (!(env[pub] ?? '').trim() && (env[k] ?? '').trim()) {
      env[pub] = env[k];
      used.push(k);
    }
  }
  if (env.PUBLIC_GAS_URL) env.PUBLIC_GAS_URL = cleanUrl(env.PUBLIC_GAS_URL);
  return used;
}
