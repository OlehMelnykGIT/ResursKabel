/**
 * Доступ до контенту (Content Collections) з урахуванням мови.
 */
import { getCollection, getEntry, type CollectionEntry } from 'astro:content';
import type { Lang } from '~/i18n/utils';
import { localizePath } from '~/i18n/utils';
import { plainText } from './sanitize';
import { withBrand } from './seo';
import { PRIMARY_PHONE_INDEX } from '~/config';

export type Site = CollectionEntry<'site'>['data'];
export type Service = CollectionEntry<'services'>['data'];
export type Product = CollectionEntry<'products'>['data'];
export type PageData = CollectionEntry<'pages'>['data'];
export type Hero = CollectionEntry<'heroes'>['data'];

export async function getSite(): Promise<Site> {
  const e = await getEntry('site', 'site');
  if (!e) throw new Error('content/site.json не завантажено');
  return e.data;
}

/** Поле sort, а за однакового — порядок у файлі content/*.json */
const bySort = <T extends { sort: number; order: number }>(a: T, b: T) =>
  a.sort - b.sort || a.order - b.order;

export async function getServices(): Promise<Service[]> {
  return (await getCollection('services', (e) => e.data.is_published)).map((e) => e.data).sort(bySort);
}

export async function getService(slug: string): Promise<Service> {
  const e = await getEntry('services', slug);
  if (!e) throw new Error(`Послугу ${slug} не знайдено`);
  return e.data;
}

/** «9600–10400 КГ/ДЕНЬ» → «9600–10400 кг/день»: капс зі старого сайту не показуємо. */
export const fixCaps = (s: string) =>
  s.replace(/КГ\s*\/\s*(ДЕНЬ|ГОД|Ч)(?!\p{L})/gu, (_, u: string) => `кг/${u.toLocaleLowerCase('uk')}`);

/** Лише опубліковані машини (is_published: false — не показуються і не генеруються). */
export async function getProducts(): Promise<Product[]> {
  return (await getCollection('products', (e) => e.data.is_published))
    .map((e) => {
      const d = e.data;
      const i18n = Object.fromEntries(
        (['uk', 'ru'] as const).map((l) => [
          l,
          {
            ...d.i18n[l],
            name: fixCaps(d.i18n[l].name),
            h1: fixCaps(d.i18n[l].h1),
            title: fixCaps(d.i18n[l].title),
          },
        ]),
      ) as Product['i18n'];
      return { ...d, i18n };
    })
    .sort(bySort);
}

/** <title> із content/seo_titles.json (key: `page:price`, `service:…`), інакше — title з контенту + бренд. */
export async function titleFor(key: string, lang: Lang, fromContent: string): Promise<string> {
  const e = await getEntry('seoTitles', key);
  return e ? e.data[lang] : withBrand(fromContent);
}

export async function getPage(slug: string): Promise<PageData> {
  const e = await getEntry('pages', slug);
  if (!e) throw new Error(`Сторінку ${slug} не знайдено в pages.json`);
  return e.data;
}

export async function getHero(url: string): Promise<Hero | undefined> {
  return (await getEntry('heroes', url))?.data;
}

/** Сторінки цін на метали (content/metal_prices.json), у порядку файла. */
export async function getMetalPrices() {
  return (await getCollection('metalPrices')).map((e) => e.data).sort((a, b) => a.order - b.order);
}
export type MetalPrice = CollectionEntry<'metalPrices'>['data'];

export async function getFaqs() {
  return (await getCollection('faqs', (e) => e.data.active)).map((e) => e.data).sort(bySort);
}

export async function getEquipmentCategory() {
  const e = await getEntry('productCategories', 'recycle-cable-equipment');
  if (!e) throw new Error('Категорію recycle-cable-equipment не знайдено');
  return e.data;
}

/* ------------------------------------------------------------- шляхи */
export const servicePath = (slug: string, lang: Lang) => localizePath(`/service/${slug}`, lang);
export const productPath = (slug: string, lang: Lang) => localizePath(`/products/${slug}`, lang);
export const catalogPath = (lang: Lang) => localizePath('/categories/recycle-cable-equipment', lang);

/* --------------------------------------------------------- контакти */
/** Основний номер (src/config.ts → PRIMARY_PHONE_INDEX). Решта номерів — лише на сторінці «Контакти». */
export const primaryPhone = (site: Site) => site.phones[PRIMARY_PHONE_INDEX] ?? site.phones[0]!;
export const telHref = (phone: string) => `tel:+${phone.replace(/\D/g, '')}`;
export const viberHref = (num: string) => `viber://chat?number=%2B${num.replace(/\D/g, '')}`;
export const whatsappHref = (num: string) => `https://wa.me/${num.replace(/\D/g, '')}`;
/** Telegram у старому site.json був записаний як «/resurskabel» — нормалізуємо до https://t.me/… */
export const telegramHref = (v: string) =>
  v.startsWith('http') ? v : `https://t.me/${v.replace(/^\/+/, '')}`;

/* -------------------------------------------------------- допоміжне */
export const shortText = (html: string) => plainText(html);

/** Число з необов'язковими групами тисяч: «1600», «9 600», «10 400». */
const NUM = String.raw`\d{1,3}(?:[ \u00a0]\d{3})+|\d+`;
/** Діапазон «1600-2400 кг/день». Перше число не може бути частиною моделі (V-X20, S3000-…). */
const PER_DAY = new RegExp(
  String.raw`(?<![\p{L}\d-])(${NUM})\s*[–-]\s*(${NUM})\s*(?:КГ|кг)\s*\/\s*(?:ДЕНЬ|день)`,
  'u',
);

/** Продуктивність з назви/опису машини: «200–300 кг/год · 1600–2400 кг/день». */
export function productPerformance(p: Product, lang: Lang): string | undefined {
  const name = p.i18n[lang].name;
  const dm = name.match(PER_DAY);
  const day = dm ? [dm[0], `${dm[1]}–${dm[2]}`] : null;
  const text = plainText(p.i18n[lang].short_description);
  const hour = text.match(/(\d[\d,]*(?:\s*[–-]\s*\d[\d,]*)?)\s*кг\s*\/\s*(год|ч)\b/);
  const parts: string[] = [];
  if (hour) parts.push(`${hour[1]!.replace(/\s+/g, '')} кг/${hour[2]}`);
  if (day) parts.push(`${day[1]!.replace(/\s+/g, '')} кг/день`);
  return parts.length ? parts.join(' · ') : undefined;
}

/** Коротка назва машини без продуктивності: «Машина для переробки проводів V-C06». */
export const productShortName = (p: Product, lang: Lang) =>
  p.i18n[lang].name
    .replace(new RegExp(String.raw`,?\s*${PER_DAY.source}\s*$`, 'u'), '')
    .replace(/\s{2,}/g, ' ')
    .trim();

/**
 * Description сторінки: з JSON, а якщо там порожньо — зі згенерованих (content/seo_descriptions.json).
 * key: 'page:price', 'service:<slug>', 'product:<slug>'.
 */
export async function descriptionFor(key: string, lang: Lang, fromContent: string): Promise<string> {
  if (fromContent.trim()) return fromContent;
  const e = await getEntry('seoDescriptions', key);
  if (!e) throw new Error(`Немає description для ${key}: заповніть у JSON або content/seo_descriptions.json`);
  return e.data[lang];
}
