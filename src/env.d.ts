/// <reference types="astro/client" />

interface ImportMetaEnv {
  /** URL web app Google Apps Script (заявки + ціни). Порожньо — тестовий режим форми. Не секрет. */
  readonly PUBLIC_GAS_URL?: string;
  /** 1 — збирати службові сторінки /dev/* (лише для локальної перевірки). */
  readonly PUBLIC_DEV_PAGES?: string;
  /** Ключ сайту Cloudflare Turnstile (необов'язково). Секретний ключ — лише в Script Properties. */
  readonly PUBLIC_TURNSTILE_SITEKEY?: string;
  /** Спільний ключ форми = FORM_KEY у Script Properties (фільтр від випадкових ботів, не секрет). */
  readonly PUBLIC_FORM_KEY?: string;
  /** 1 — заявки вимкнено: замість форми — телефон і месенджери (аварійний режим). */
  readonly PUBLIC_FORM_DISABLED?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
