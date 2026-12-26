/**
 * Schema.org JSON-LD.
 */
import type { Lang } from '~/i18n/utils';
import { localizePath } from '~/i18n/utils';
import { SCHEDULE_SCHEMA_DAYS } from '~/config';
import { SCHEDULE } from '~/lib/schedule-data';
import type { Site } from './data';
import { telegramHref } from './data';
import { absUrl, SITE_URL } from './seo';
import citiesData from '../../content/cities.json';

type Json = Record<string, unknown>;

export const BUSINESS_ID = `${SITE_URL}/#business`;

const e164 = (p: string) => '+' + p.replace(/\D/g, '');

/** Повний RecyclingCenter — лише на головній і /contacts; на інших сторінках — webPage() з посиланням на @id. */
export function localBusiness(site: Site, lang: Lang, logoUrl: string, imageUrl: string): Json {
  // Адреса: «Молодіжна вулиця, 4В, Південноукраїнськ, Миколаївська область, 55002, Україна»
  const parts = site.address[lang].address_1.split(',').map((s) => s.trim());
  const [street, house, city, region, postal] = parts;
  if (!/^\d{5}$/.test(postal ?? ''))
    throw new Error(
      `schema: адреса не «вулиця, будинок, місто, область, індекс, країна»: ${parts.join(', ')}`,
    );
  return {
    '@context': 'https://schema.org',
    '@type': 'RecyclingCenter',
    '@id': BUSINESS_ID,
    name: site.name,
    url: absUrl(localizePath('/', lang)),
    logo: logoUrl,
    image: imageUrl,
    telephone: site.phones.map(e164),
    email: site.emails[0],
    address: {
      '@type': 'PostalAddress',
      streetAddress: `${street}, ${house}`,
      addressLocality: city,
      addressRegion: region,
      postalCode: postal,
      addressCountry: 'UA',
    },
    areaServed: [
      { '@type': 'Country', name: lang === 'uk' ? 'Україна' : 'Украина' },
      ...citiesData.cities.filter((c) => c.active).map((c) => ({ '@type': 'City', name: c.name[lang] })),
    ],
    openingHoursSpecification: [
      {
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: SCHEDULE_SCHEMA_DAYS[SCHEDULE.days].map((d) => `https://schema.org/${d}`),
        opens: SCHEDULE.from,
        closes: SCHEDULE.to,
      },
    ],
    sameAs: [
      site.socials.instagram,
      site.socials.facebook,
      site.socials.youtube,
      site.socials.tiktok,
      telegramHref(site.socials.telegram),
    ],
    inLanguage: lang,
  };
}

/** Сторінка без повного опису компанії: видавець — посилання на той самий вузол #business. */
export function webPage(lang: Lang, title: string, url: string): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    '@id': `${url}#webpage`,
    url,
    name: title,
    inLanguage: lang,
    publisher: { '@id': BUSINESS_ID },
  };
}

export function breadcrumbList(items: { name: string; path: string }[]): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: it.name,
      item: absUrl(it.path),
    })),
  };
}

export function faqPage(items: { q: string; a: string }[]): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map((f) => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a },
    })),
  };
}

export interface OfferGroup {
  name: string;
  url: string;
  items: { name: string; min?: number; max?: number; text: string }[];
}

/** Прайс як OfferCatalog: компанія КУПУЄ сировину, тому offers — пропозиції ціни за 1 кг. */
export function offerCatalog(name: string, url: string, groups: OfferGroup[]): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'OfferCatalog',
    name,
    url: absUrl(url),
    provider: { '@id': BUSINESS_ID },
    itemListElement: groups.map((g) => ({
      '@type': 'OfferCatalog',
      name: g.name,
      url: absUrl(g.url),
      itemListElement: g.items.map((it) => ({
        '@type': 'Offer',
        name: it.name,
        description: it.text,
        priceCurrency: 'UAH',
        ...(it.min !== undefined && it.max !== undefined && it.min !== it.max
          ? {
              priceSpecification: {
                '@type': 'UnitPriceSpecification',
                minPrice: it.min,
                maxPrice: it.max,
                priceCurrency: 'UAH',
                unitCode: 'KGM',
              },
            }
          : it.min !== undefined
            ? {
                price: it.min,
                priceSpecification: {
                  '@type': 'UnitPriceSpecification',
                  price: it.min,
                  priceCurrency: 'UAH',
                  unitCode: 'KGM',
                },
              }
            : {}),
        seller: { '@id': BUSINESS_ID },
      })),
    })),
  };
}

export function productSchema(opts: {
  name: string;
  description: string;
  images: string[];
  url: string;
  sku?: string;
  specs: [string, string][];
}): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: opts.name,
    description: opts.description,
    image: opts.images,
    url: absUrl(opts.url),
    ...(opts.sku ? { sku: opts.sku, mpn: opts.sku } : {}),
    brand: { '@type': 'Brand', name: 'Ресурс Кабель' },
    category: 'Обладнання для переробки кабелю',
    additionalProperty: opts.specs.map(([n, v]) => ({ '@type': 'PropertyValue', name: n, value: v })),
    // Ціни немає (ціна за запитом) — Offer без ціни не додаємо, щоб не порушувати вимоги Google.
  };
}

/** Послуга (сторінки «Давальницька переробка», «Для бізнесу»). */
export function serviceSchema(opts: {
  name: string;
  description: string;
  path: string;
  serviceType: string;
  /** Мінімальна ціна, грн/кг */
  minPrice?: number;
}): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'Service',
    name: opts.name,
    description: opts.description,
    url: absUrl(opts.path),
    serviceType: opts.serviceType,
    provider: { '@id': BUSINESS_ID },
    areaServed: { '@type': 'Country', name: 'Україна' },
    ...(opts.minPrice !== undefined
      ? {
          offers: {
            '@type': 'Offer',
            priceCurrency: 'UAH',
            priceSpecification: {
              '@type': 'UnitPriceSpecification',
              minPrice: opts.minPrice,
              priceCurrency: 'UAH',
              unitCode: 'KGM',
            },
          },
        }
      : {}),
  };
}
