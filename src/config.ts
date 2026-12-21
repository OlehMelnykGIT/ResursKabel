/**
 * Налаштування сайту, яких немає в content/site.json.
 */

/**
 * Дні роботи — ОДНЕ значення для обох мов.
 * У старому site.json була суперечність: UK «ПН – НД», RU «Понедельник – Пятница».
 * TODO: уточнити графік у власника (див. TODO.md). Поки що — значення з основної (UK) версії.
 * Можливі значення: 'mo-su' | 'mo-fr' | 'mo-sa'
 */
export type ScheduleDays = 'mo-su' | 'mo-fr' | 'mo-sa';
export const SCHEDULE_DAYS = 'mo-su' as ScheduleDays;

/**
 * Чи підтверджено графік. Поки false — статус «Зараз працюємо» / «Відповімо о 08:00»
 * біля кнопок зв'язку не показується (графік у старому контенті суперечливий, TODO.md).
 * Години — content/site.json → opening_hours.time_from / time_to, дні — SCHEDULE_DAYS.
 */
export const HOURS_CONFIRMED = false;

/** Дні для Schema.org openingHoursSpecification. */
export const SCHEDULE_SCHEMA_DAYS: Record<ScheduleDays, string[]> = {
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

/** Машини, що показуються на головній (slug, три штуки). */
export const HOME_PRODUCTS = [
  'vc-100-hranulyator-dlya-midnoho-drotu-100-180-khhod',
  'mashina-dlya-pererabotki-avtomobilnyh-provodov-v-x20-200-300-kgch',
  'mashyna-dlya-zachystky-kabeliv-stryper-en21',
];
