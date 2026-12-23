/**
 * Свіжість прайсу — без залежностей: імпортує і збірка, і браузерний src/scripts/prices-live.ts
 * (через prices-schema у браузер потрапив би zod, ~13 КБ gzip).
 */

/** Скільки днів ціни вважаються свіжими. Старші — показуємо «Уточнюйте актуальну ціну за телефоном». */
export const PRICES_STALE_DAYS = 14;

/** Чи старіша дата за PRICES_STALE_DAYS відносно `now` (дати в календарі Києва). */
export function isStale(updatedAt: string, now: Date = new Date()): boolean {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv' }).format(now);
  const days = (Date.parse(today) - Date.parse(updatedAt)) / 86_400_000;
  return days > PRICES_STALE_DAYS;
}
