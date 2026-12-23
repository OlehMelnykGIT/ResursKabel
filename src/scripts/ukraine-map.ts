/**
 * Карта України (UkraineMap.astro). Вантажиться динамічно, коли блок поруч з екраном.
 * Поява (кордон → хвиля маркерів → пульс бази) — CSS за data-map-on. Вибір міста: дуга від бази
 * (квадратична крива, WAAPI stroke-dashoffset), точка по дузі (getPointAtLength), картка з контактами.
 * Тап по карті відкриває найближче місто в радіусі 22 px екрана (зона ≥ 44 px без перекриття сусідів);
 * на вузькому екрані — лише великі міста й база (решта — зі списку під картою).
 */
type City = { name: string; x: number; y: number; hq: boolean; major: boolean; tel: string; text: string };

const ROUTE_MS = 800;
const TAP_PX = 22;

export function initUkraineMap(root: HTMLElement, pending: HTMLElement | SVGElement | null = null): void {
  const data = JSON.parse(root.querySelector('[data-map-cities]')!.textContent!) as Record<string, City>;
  const svg = root.querySelector<SVGSVGElement>('svg')!;
  const route = root.querySelector<SVGPathElement>('[data-map-route]')!;
  const truck = root.querySelector<SVGCircleElement>('[data-map-truck]')!;
  const card = root.querySelector<HTMLElement>('[data-map-card]')!;
  const title = card.querySelector<HTMLElement>('[data-map-card-title]')!;
  const [hx, hy] = root.dataset.hq!.split(',').map(Number) as [number, number];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const narrow = matchMedia('(max-width: 639.98px)');
  const markers = new Map(
    [...root.querySelectorAll<SVGGElement>('.map-city')].map((g) => [g.dataset.city!, g] as const),
  );
  let opener: HTMLElement | SVGElement | null = null;
  let raf = 0;

  // Поява — коли блок справді на екрані
  new IntersectionObserver(
    ([e], io) => {
      if (!e!.isIntersecting) return;
      root.setAttribute('data-map-on', '');
      io.disconnect();
    },
    { threshold: 0.25 },
  ).observe(svg);

  const fly = (c: City) => {
    cancelAnimationFrame(raf);
    route.getAnimations().forEach((a) => a.cancel());
    if (c.hq) {
      route.setAttribute('d', '');
      truck.style.opacity = '0';
      return;
    }
    // Дуга: контрольна точка — над серединою відрізка, на чверть його довжини
    const mx = (hx + c.x) / 2;
    const my = (hy + c.y) / 2;
    const dx = c.x - hx;
    const dy = c.y - hy;
    const k = 0.25 * (dx < 0 ? -1 : 1);
    route.setAttribute('d', `M${hx},${hy}Q${mx + dy * k},${my - dx * k} ${c.x},${c.y}`);
    if (reduced) {
      route.style.strokeDashoffset = '0';
      truck.style.opacity = '0';
      return;
    }
    route.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], {
      duration: ROUTE_MS,
      easing: 'ease-in-out',
      fill: 'forwards',
    });
    const len = route.getTotalLength();
    const t0 = performance.now();
    truck.style.opacity = '1';
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / ROUTE_MS);
      const e = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
      const pt = route.getPointAtLength(e * len);
      truck.setAttribute('cx', String(pt.x));
      truck.setAttribute('cy', String(pt.y));
      if (p < 1) raf = requestAnimationFrame(step);
      else truck.style.opacity = '0';
    };
    raf = requestAnimationFrame(step);
  };

  const mark = (id: string | null) => {
    for (const el of root.querySelectorAll<HTMLElement | SVGElement>('[data-city]')) {
      const on = el.dataset.city === id;
      el.setAttribute('aria-pressed', String(on));
      el.classList.toggle('is-selected', on);
    }
  };

  const open = (id: string, from: HTMLElement | SVGElement | null) => {
    const c = data[id];
    if (!c) return;
    opener = from;
    mark(id);
    title.textContent = c.name;
    card.querySelector('[data-map-card-text]')!.textContent = c.text;
    card.querySelector<HTMLAnchorElement>('[data-map-tel]')!.href = c.tel;
    card.querySelector<HTMLElement>('[data-map-estimate]')!.dataset.leadCity = c.name;
    card.hidden = false;
    card.classList.toggle('is-instant', reduced);
    fly(c);
    title.focus({ preventScroll: true });
  };

  const close = () => {
    if (card.hidden) return;
    card.hidden = true;
    mark(null);
    route.setAttribute('d', '');
    truck.style.opacity = '0';
    cancelAnimationFrame(raf);
    opener?.focus({ preventScroll: true });
  };

  // Клік по маркеру, чипу або в зону тапу на карті
  root.addEventListener('click', (e) => {
    const el = (e.target as Element).closest<HTMLElement | SVGElement>('[data-city]');
    if (el && !(el instanceof SVGElement)) return open(el.dataset.city!, el);
    if (!svg.contains(e.target as Node)) return;
    const box = svg.getBoundingClientRect();
    const scale = svg.viewBox.baseVal.width / box.width;
    const x = (e.clientX - box.left) * scale;
    const y = (e.clientY - box.top) * scale;
    let best: string | null = null;
    let bestD = TAP_PX * scale;
    for (const [id, c] of Object.entries(data)) {
      if (narrow.matches && !c.major) continue;
      const d = Math.hypot(c.x - x, c.y - y);
      if (d <= bestD) [best, bestD] = [id, d];
    }
    if (best) open(best, markers.get(best) ?? null);
  });
  // Маркери в SVG — role="button": Enter і Space
  svg.addEventListener('keydown', (e) => {
    const g = (e.target as Element).closest<SVGGElement>('.map-city');
    if (!g || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    open(g.dataset.city!, g);
  });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !card.hidden) {
      e.preventDefault();
      close();
    }
  });
  card.querySelector('[data-map-close]')!.addEventListener('click', close);

  // «Усі контакти»: плавно до блоку з телефонами й коротка мідна підсвітка номерів
  card.querySelector<HTMLAnchorElement>('[data-map-contacts]')!.addEventListener('click', (e) => {
    const target = document.querySelector<HTMLElement>(new URL(e.currentTarget!.toString()).hash);
    if (!target) return;
    e.preventDefault();
    card.hidden = true;
    mark(null);
    route.setAttribute('d', '');
    target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    history.replaceState(null, '', `#${target.id}`);
    target.removeAttribute('data-contacts-flash');
    void target.offsetWidth;
    target.setAttribute('data-contacts-flash', '');
    setTimeout(() => target.removeAttribute('data-contacts-flash'), 1600);
  });
  root.setAttribute('data-map-ready', '');
  // Місто, натиснуте до завантаження скрипта
  if (pending?.dataset.city) open(pending.dataset.city, pending);
}
