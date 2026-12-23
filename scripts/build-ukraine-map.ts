/**
 * npm run build:map — генерує контур України й координати міст для UkraineMap (один раз; результат у git):
 *   src/assets/ukraine-map.svg         — лише державний кордон (viewBox 1000×680, ≤ 25 КБ)
 *   src/data/cities.projected.json     — міста з content/cities.json у координатах SVG
 *
 * Джерело кордону: Natural Earth 1:10m admin-0, версія «з точки зору України»
 * (ne_10m_admin_0_countries_ukr) — державний кордон у міжнародно визнаних межах, з Кримом.
 * Natural Earth — суспільне надбання (public domain). Жодних ліній фронту чи зон: лише кордон і міста.
 *
 * Перевірки (скрипт падає): Севастополь і Сімферополь — усередині контуру (geoContains);
 * кожне активне місто — усередині; SVG ≤ 25 КБ. Завантажений архів кешується в .cache/map/.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { geoArea, geoConicConformal, geoContains, geoDistance, geoPath } from 'd3-geo';
import type { Feature, MultiPolygon, Polygon } from 'geojson';
// mapshaper без типів
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import mapshaper from 'mapshaper';

const ROOT = join(import.meta.dirname, '..');
const CACHE = join(ROOT, '.cache/map');
const SRC_URL = 'https://naciscdn.org/naturalearth/10m/cultural/ne_10m_admin_0_countries_ukr.zip';
const W = 1000;
const H = 680;
const PAD = 16;
const MAX_SVG = 25 * 1024;

const CHECKS = {
  sevastopol: [33.52, 44.62],
  simferopol: [34.1, 44.95],
} as const;
/** Контрольні точки поза Україною: якщо «всередині» — контур перевернутий або не той */
const OUTSIDE = { chisinau: [28.86, 47.01], minsk: [27.56, 53.9], rostov: [39.72, 47.23] } as const;

type City = {
  id: string;
  name: { uk: string; ru: string };
  lat: number;
  lon: number;
  hq?: boolean;
  active: boolean;
  phone?: string;
};

const BASE = 'ne_10m_admin_0_countries_ukr';
type Shp = Record<string, Buffer>;

async function source(): Promise<Shp> {
  const zip = join(CACHE, `${BASE}.zip`);
  if (!existsSync(zip)) {
    mkdirSync(CACHE, { recursive: true });
    console.log(`Завантажую ${SRC_URL}`);
    const res = await fetch(SRC_URL);
    if (!res.ok) throw new Error(`Natural Earth: HTTP ${res.status}`);
    writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
  }
  if (!existsSync(join(CACHE, `${BASE}.shp`))) execFileSync('unzip', ['-o', '-q', zip, '-d', CACHE]);
  return Object.fromEntries(
    ['shp', 'dbf', 'prj'].map((e) => [`ne.${e}`, readFileSync(join(CACHE, `${BASE}.${e}`))]),
  );
}

async function border(shp: Shp, simplify: string): Promise<Feature<Polygon | MultiPolygon>> {
  const out = await mapshaper.applyCommands(
    `-i ne.shp -filter 'ADM0_A3 == "UKR"' -simplify ${simplify} keep-shapes -filter-islands min-area=30km2 -o format=geojson border.json`,
    shp,
  );
  const fc = JSON.parse(out['border.json'].toString());
  if (fc.features?.length !== 1) throw new Error(`Очікував 1 об'єкт UKR, отримав ${fc.features?.length}`);
  return rewind(fc.features[0]);
}

/**
 * d3-geo рахує полігони на сфері: зовнішнє кільце — за годинниковою стрілкою, інакше полігон —
 * «увесь світ мінус Україна» (geoContains тоді true і для Москви). Перевертаємо такі кільця.
 */
function rewind(f: Feature<Polygon | MultiPolygon>): Feature<Polygon | MultiPolygon> {
  const fix = (poly: number[][][]) =>
    geoArea({ type: 'Polygon', coordinates: poly }) > 2 * Math.PI ? poly.map((r) => [...r].reverse()) : poly;
  const g = f.geometry;
  const geometry =
    g.type === 'Polygon'
      ? { ...g, coordinates: fix(g.coordinates) }
      : { ...g, coordinates: g.coordinates.map(fix) };
  return { ...f, geometry } as Feature<Polygon | MultiPolygon>;
}

const zip = await source();
const cities: City[] = JSON.parse(readFileSync(join(ROOT, 'content/cities.json'), 'utf8')).cities;
const active = cities.filter((c) => c.active);
const hq = active.find((c) => c.hq);
if (!hq) throw new Error('content/cities.json: немає бази (hq: true)');

let feature: Feature<Polygon | MultiPolygon> | null = null;
let svg = '';
let projection = geoConicConformal();
for (const pct of ['25%', '15%', '10%', '6%']) {
  feature = await border(zip, pct);
  projection = geoConicConformal()
    .parallels([45, 51])
    .rotate([-31.5, 0])
    .fitExtent(
      [
        [PAD, PAD],
        [W - PAD, H - PAD],
      ],
      feature,
    );
  const d = geoPath(projection).digits(1)(feature)!;
  svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}">` +
    `<!-- Державний кордон України (з Кримом). Natural Earth 1:10m admin-0, версія ne_10m_admin_0_countries_ukr, ` +
    `public domain (naturalearthdata.com). Згенеровано scripts/build-ukraine-map.ts, спрощення ${pct}. -->` +
    `<path d="${d}"/></svg>\n`;
  if (svg.length <= MAX_SVG) break;
}
if (!feature || svg.length > MAX_SVG)
  throw new Error(`SVG ${svg.length} Б > ${MAX_SVG} Б навіть після спрощення`);

for (const [name, pt] of Object.entries(CHECKS)) {
  if (!geoContains(feature, [...pt]))
    throw new Error(`Контур без Криму: ${name} ${pt} поза кордоном — інше джерело?`);
}
for (const [name, pt] of Object.entries(OUTSIDE)) {
  if (geoContains(feature, [...pt])) throw new Error(`Контур хибний: ${name} ${pt} «всередині»`);
}
const sr = geoArea(feature);
if (sr > 0.03) throw new Error(`Площа контуру ${sr.toFixed(4)} ср — завелика для України (≈ 0.015)`);
for (const c of active) {
  if (!geoContains(feature, [c.lon, c.lat]))
    throw new Error(`${c.name.uk} (${c.lat}, ${c.lon}) поза контуром`);
}

const xy = (lon: number, lat: number) =>
  projection([lon, lat])!.map((v) => Math.round(v * 10) / 10) as [number, number];
const hqXY = xy(hq.lon, hq.lat);
const maxRad = Math.max(...active.map((c) => geoDistance([hq.lon, hq.lat], [c.lon, c.lat])));
const projected = active.map((c, i) => {
  const [x, y] = xy(c.lon, c.lat);
  return {
    id: c.id,
    name: c.name,
    x,
    y,
    ...(c.hq ? { hq: true } : {}),
    ...(c.phone ? { phone: c.phone } : {}),
    /** Підпис на карті: база + перші 10 (за населенням) */
    major: Boolean(c.hq) || i <= 10,
    /** Хвиля появи: 0…1 від відстані до бази */
    wave: Math.round((geoDistance([hq.lon, hq.lat], [c.lon, c.lat]) / maxRad) * 100) / 100,
  };
});
writeFileSync(join(ROOT, 'src/assets/ukraine-map.svg'), svg);
writeFileSync(
  join(ROOT, 'src/data/cities.projected.json'),
  JSON.stringify(
    {
      _comment: 'Згенеровано scripts/build-ukraine-map.ts з content/cities.json — не редагувати вручну.',
      viewBox: [W, H],
      hq: hqXY,
      checks: Object.fromEntries(Object.entries(CHECKS).map(([k, [lon, lat]]) => [k, xy(lon, lat)])),
      cities: projected,
    },
    null,
    2,
  ) + '\n',
);
console.log(`✓ Карта: SVG ${(svg.length / 1024).toFixed(1)} КБ, міст ${projected.length}, Крим у контурі`);
