/**
 * Налаштування сайту, яких немає в content/site.json.
 */
import type { SiteSchedule } from './lib/schedule-data';

/**
 * Чи підтверджено графік (підтверджено 24.12.2026). false — сховати статус «Зараз працюємо» /
 * «Відповімо о 08:00» біля кнопок зв'язку.
 * Дні й години — content/schedule.json (з аркуша «Налаштування» таблиці, scripts/sync-schedule.ts).
 */
export const HOURS_CONFIRMED: boolean = true;

/** Дні для Schema.org openingHoursSpecification. */
export const SCHEDULE_SCHEMA_DAYS: Record<SiteSchedule['days'], string[]> = {
  'mo-su': ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
  'mo-fr': ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
  'mo-sa': ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
};

/**
 * Бекенд — Google Apps Script web app (заявки, ціни). URL не секретний.
 * Порожньо — тестовий режим: форма нічого не надсилає, ціни — з content/prices.json.
 */
export const GAS_URL = (import.meta.env.PUBLIC_GAS_URL ?? '').trim();
export const TURNSTILE_SITEKEY = (import.meta.env.PUBLIC_TURNSTILE_SITEKEY ?? '').trim();
/**
 * Спільний ключ форми (= FORM_KEY у Script Properties). Видно в HTML, тож це не захист,
 * а фільтр від випадкових ботів, що б'ють у URL web app напряму.
 */
export const FORM_KEY = (import.meta.env.PUBLIC_FORM_KEY ?? '').trim();
/**
 * PUBLIC_FORM_DISABLED=1 — режим «лише телефон і месенджери»: замість форми — кнопки дзвінка й месенджерів.
 * Для аварійного вимкнення заявок (README → «Відкат»); збірка тоді не вимагає PUBLIC_GAS_URL.
 */
export const FORM_DISABLED = (import.meta.env.PUBLIC_FORM_DISABLED ?? '').trim() === '1';

/**
 * Основний номер телефону: індекс у content/site.json → phones. Він стоїть у шапці, першому екрані,
 * липкій панелі й футері; решта номерів — лише на сторінці «Контакти».
 * TODO(власник): який номер основний — див. TODO.md.
 */
export const PRIMARY_PHONE_INDEX = 0;
