/**
 * Повноекранне мобільне меню (MobileMenu.astro).
 *
 * Блокування прокрутки через `body { position: fixed; top: -y }`: iOS Safari ігнорує
 * `overflow: hidden` на <html>. На закритті повертаємо ту саму позицію без smooth-анімації.
 */

let lockedY: number | null = null;

export function lockScroll(): void {
  if (lockedY !== null) return;
  const y = window.scrollY;
  const gap = window.innerWidth - document.documentElement.clientWidth;
  lockedY = y;
  Object.assign(document.body.style, {
    position: 'fixed',
    top: `-${y}px`,
    left: '0',
    right: '0',
    overflow: 'hidden',
    paddingRight: gap > 0 ? `${gap}px` : '',
  });
}

export function unlockScroll(): void {
  if (lockedY === null) return;
  const y = lockedY;
  lockedY = null;
  for (const p of ['position', 'top', 'left', 'right', 'overflow', 'paddingRight'] as const) {
    document.body.style[p] = '';
  }
  // scroll-snap (стрічка головної) інакше «доклацнув» би повернену позицію до найближчого слайда
  const html = document.documentElement;
  html.style.scrollSnapType = 'none';
  window.scrollTo({ top: y, left: 0, behavior: 'instant' });
  requestAnimationFrame(() => (html.style.scrollSnapType = ''));
}

export function initMobileMenu(): void {
  const menu = document.getElementById('mobile-menu');
  const opener = document.querySelector<HTMLButtonElement>('[data-menu-open]');
  if (!menu || !opener) return;
  const closer = menu.querySelector<HTMLButtonElement>('[data-menu-close]')!;

  const open = () => {
    if (!menu.hidden) return;
    lockScroll();
    menu.hidden = false;
    menu.scrollTop = 0;
    document.documentElement.setAttribute('data-mobile-menu', '');
    opener.setAttribute('aria-expanded', 'true');
    closer.focus();
  };
  const close = ({ focus = true } = {}) => {
    if (menu.hidden) return;
    menu.hidden = true;
    document.documentElement.removeAttribute('data-mobile-menu');
    opener.setAttribute('aria-expanded', 'false');
    unlockScroll();
    if (focus) opener.focus({ preventScroll: true });
  };

  opener.addEventListener('click', open);
  closer.addEventListener('click', () => close());

  menu.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
    if (e.key === 'Tab') {
      const f = menu.querySelectorAll<HTMLElement>('a[href],button');
      const first = f[0]!;
      const last = f[f.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  // Посилання: спершу повертаємо сторінку (body не лишається fixed), потім переходимо.
  // Якір на цій самій сторінці — закриваємо й прокручуємо самі, бо до закриття ціль «під» меню.
  menu.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[href]');
    if (!a) return;
    const url = new URL(a.href, location.href);
    const samePage = url.origin === location.origin && url.pathname === location.pathname && url.hash;
    if (samePage) {
      e.preventDefault();
      close({ focus: false });
      const target = document.getElementById(decodeURIComponent(url.hash.slice(1)));
      if (target) {
        history.pushState(null, '', url.hash);
        target.scrollIntoView();
      } else location.hash = url.hash;
      return;
    }
    close({ focus: false });
  });

  // Ширше за lg меню не існує; після «Назад» із bfcache сторінка не повинна лишитися заблокованою.
  window.matchMedia('(min-width: 1024px)').addEventListener('change', (e) => {
    if (e.matches) close({ focus: false });
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) close({ focus: false });
  });
}
