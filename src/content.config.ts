/**
 * Content Collections: JSON зі старого сайту (папка content/) + суворі Zod-схеми.
 * Якщо поле зламане (немає перекладу, ціна не число тощо) — `astro build` падає.
 */
import { defineCollection } from 'astro:content';
import { file } from 'astro/loaders';
import { z } from 'astro/zod';

/** Масив об'єктів → записи з id (з поля slug/url або індексу). */
const withId =
  (key: string | null, prefix = '') =>
  (text: string) =>
    (JSON.parse(text) as Record<string, unknown>[]).map((row, i) => ({
      id: key ? String(row[key]) : `${prefix}${i + 1}`,
      ...row,
    }));

/** Те саме + `order` — місце у файлі: getCollection() віддає записи за алфавітом id, а не як у файлі. */
const withOrder =
  (key: string | null, prefix = '') =>
  (text: string) =>
    withId(key, prefix)(text).map((row, order) => ({ ...row, order }));

const str = z.string();
const html = z.string();
/** Шлях до зображення старого сайту; перевіряється в resolveLegacyImage(). */
const legacyImage = z.string().min(1);
const both = <T extends z.ZodType>(s: T) => z.object({ uk: s, ru: s }).strict();
const ukOptRu = <T extends z.ZodType>(s: T) => z.object({ uk: s, ru: s.optional() }).strict();

/* ------------------------------------------------------------------- site */
const site = defineCollection({
  loader: file('content/site.json', { parser: (t) => [{ id: 'site', ...JSON.parse(t) }] }),
  schema: z
    .object({
      id: z.literal('site'),
      name: str,
      domain: z.url(),
      default_locale: z.literal('uk'),
      locales: z.tuple([z.literal('uk'), z.literal('ru')]),
      phones: z.array(z.string().regex(/^\+38 \(\d{3}\) \d{3} \d{2} \d{2}$/)).min(1),
      emails: z.array(z.email()).min(1),
      address: both(z.object({ address_1: str.min(1), address_2: str, address_3: str }).strict()),
      opening_hours: z
        .object({
          time_from: z.string().regex(/^\d{2}:\d{2}$/),
          time_to: z.string().regex(/^\d{2}:\d{2}$/),
          days: both(z.object({ day: str }).strict()),
        })
        .strict(),
      socials: z
        .object({
          instagram: z.url(),
          facebook: z.url(),
          viber: z.string().regex(/^\+380\d{9}$/),
          telegram: z.string().regex(/^(https:\/\/t\.me)?\/[\w_]+$/),
          whatsapp: z.string().regex(/^\+380\d{9}$/),
          youtube: z.url(),
          tiktok: z.url(),
        })
        .strict(),
      google_tag_id: z.string().regex(/^G-[A-Z0-9]+$/),
    })
    .strict(),
});

/* ------------------------------------------------------------------- menu */
const menu = defineCollection({
  loader: file('content/menu.json', { parser: withId('id') }),
  schema: z
    .object({
      id: z.union([z.string(), z.number()]).transform(String),
      parent_id: z.number().int(),
      sort: z.number().int(),
      i18n: both(z.object({ name: str.min(1), link: str.min(1), description: str }).strict()),
    })
    .strict(),
});

/* ------------------------------------------------------------------ pages */
const pageText = z.object({ title: str.min(1), h1: str.min(1), description: str, keywords: str }).strict();
const pages = defineCollection({
  loader: file('content/pages.json', { parser: withId('slug') }),
  schema: z
    .object({
      id: str,
      slug: str,
      layout: z.enum(['404', 'terms', 'home', 'page', 'contact', 'price']),
      is_indexed: z.boolean(),
      i18n: both(pageText),
      body_html: both(html),
    })
    .strict(),
});

/* ----------------------------------------------------------------- heroes */
const heroText = z
  .object({
    headline: str,
    content: str,
    btn_name: str,
    btn_link: str,
    image_alt: str,
  })
  .strict();
const heroes = defineCollection({
  loader: file('content/heroes.json', { parser: withId('url') }),
  schema: z.object({ id: str, url: str, image: legacyImage, i18n: ukOptRu(heroText) }).strict(),
});

/* --------------------------------------------------------------- services */
const itemText = z
  .object({
    name: str.min(1),
    title: str.min(1),
    h1: str.min(1),
    description: str,
    short_description: str,
    image_alt: str,
    keywords: str,
  })
  .strict();

const services = defineCollection({
  loader: file('content/services.json', { parser: withOrder('slug') }),
  schema: z
    .object({
      id: str,
      slug: z.string().regex(/^[a-z0-9-]+$/),
      sort: z.number().int(),
      order: z.number().int(),
      is_published: z.boolean(),
      image: legacyImage,
      i18n: both(itemText),
      body_html: both(html),
    })
    .strict(),
});

const catText = z
  .object({ name: str.min(1), title: str.min(1), h1: str.min(1), description: str, short_description: str })
  .strict();
const serviceCategories = defineCollection({
  loader: file('content/service_categories.json', { parser: withId('slug') }),
  schema: z.object({ id: str, slug: str, i18n: both(catText), body_html: both(html) }).strict(),
});

/* --------------------------------------------------------------- products */
const products = defineCollection({
  loader: file('content/products.json', { parser: withOrder('slug') }),
  schema: z
    .object({
      id: str,
      slug: z.string().regex(/^[a-z0-9-]+$/),
      sort: z.number().int(),
      order: z.number().int(),
      is_published: z.boolean(),
      /** Ціни на обладнання немає — виводиться «Ціна за запитом». */
      price: z.number().nonnegative().nullable(),
      image: legacyImage,
      gallery: z.array(legacyImage),
      i18n: both(itemText),
      body_html: both(html),
    })
    .strict(),
});

const productCategories = defineCollection({
  loader: file('content/product_categories.json', { parser: withId('slug') }),
  schema: z
    .object({
      id: str,
      slug: str,
      image: legacyImage.nullable(),
      i18n: both(catText),
      body_html: both(html),
    })
    .strict(),
});

/* ------------------------------------------------------------------- faqs */
const faqs = defineCollection({
  loader: file('content/faqs.json', { parser: withOrder(null, 'faq-') }),
  schema: z
    .object({
      id: str,
      sort: z.number().int(),
      order: z.number().int(),
      active: z.boolean(),
      i18n: both(z.object({ question: str.min(1), answer: str.min(1) }).strict()),
    })
    .strict(),
});

/* ------------------------------------------- короткі <title> */
const seoTitles = defineCollection({
  loader: file('content/seo_titles.json', {
    parser: (t) =>
      Object.entries(JSON.parse(t) as Record<string, unknown>)
        .filter(([k]) => !k.startsWith('_'))
        .map(([id, v]) => ({ id, ...(v as object) })),
  }),
  schema: z
    .object({
      id: z.string().regex(/^(page|service|category|product):[a-z0-9-]+$/),
      uk: str.min(35).max(65),
      ru: str.min(35).max(65),
    })
    .strict(),
});

/* ------------------------------------------- згенеровані SEO-description */
const seoDescriptions = defineCollection({
  loader: file('content/seo_descriptions.json', {
    parser: (t) =>
      Object.entries(JSON.parse(t) as Record<string, unknown>)
        .filter(([k]) => !k.startsWith('_'))
        .map(([id, v]) => ({ id, ...(v as object) })),
  }),
  schema: z
    .object({
      id: z.string().regex(/^(page|service|product):[a-z0-9-]+$/),
      uk: str.min(120).max(170),
      ru: str.min(120).max(170),
    })
    .strict(),
});

/* ------------------------- сторінки цін на метали (/tsina-midi тощо) */
const metalText = z
  .object({
    name: str.min(1),
    h1: str.min(1),
    title: str.min(35).max(65),
    description: str.min(120).max(170),
    lead: str.min(1),
  })
  .strict();
const metalPoint = both(z.object({ title: str.min(1), text: str.min(1) }).strict());
const metalPrices = defineCollection({
  loader: file('content/metal_prices.json', { parser: withOrder('slug') }),
  schema: z
    .object({
      id: str,
      order: z.number().int(),
      slug: z.string().regex(/^tsina-[a-z]+$/),
      /** Група прайсу для форми заявки */
      group: str,
      /** Фото першого екрана — з heroes.json */
      hero: str,
      /** Позиції прайсу: перелік ID або вся група — не назви, їх власник міняє в таблиці */
      tables: z
        .array(
          z
            .object({
              name: both(str.min(1)),
              match: z
                .array(
                  z.union([
                    z.object({ ids: z.array(z.string().regex(/^[a-z0-9-]+$/)).min(1) }).strict(),
                    z.object({ group: str.min(1) }).strict(),
                  ]),
                )
                .min(1),
            })
            .strict(),
        )
        .min(1),
      uk: metalText,
      ru: metalText,
      factors: z.array(metalPoint).min(3),
      prepare: z.array(metalPoint).min(3),
      /** Рядок «кабель чистити не треба» під порадами — там, де його немає серед кроків */
      cableNote: z.boolean().optional(),
    })
    .strict(),
});

export const collections = {
  metalPrices,
  seoDescriptions,
  seoTitles,
  site,
  menu,
  pages,
  heroes,
  services,
  serviceCategories,
  products,
  productCategories,
  faqs,
};
