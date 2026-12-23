/**
 * Крапки прогресу стрічки-слайдів (SlideNav.astro). Активна — слайд, що перетинає середину екрана.
 * Жодного керування прокруткою: лише читаємо її стан.
 */
import { dotWindow } from '~/lib/slide-window';

export function initSlideNav(): void {
  const nav = document.querySelector<HTMLOListElement>('[data-slide-nav]');
  const slides = [...document.querySelectorAll<HTMLElement>('[data-slide]')];
  const root = document.documentElement;
  if (!nav || !slides.length) return;

  const dots = slides.map(() => nav.appendChild(document.createElement('li')));
  // Більше 10 слайдів — видно лише 5 крапок довкола активної
  const setActive = (i: number) => {
    const [from, to] = dotWindow(dots.length, i);
    dots.forEach((d, j) => {
      d.toggleAttribute('data-active', i === j);
      d.hidden = j < from || j > to;
    });
  };
  setActive(0);

  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) if (e.isIntersecting) setActive(slides.indexOf(e.target as HTMLElement));
    },
    { rootMargin: '-50% 0px -50% 0px' },
  );
  for (const s of slides) io.observe(s);

  // Підказка «Гортай ↓» — до першої прокрутки
  const onScroll = () => {
    if (window.scrollY > 40) {
      root.setAttribute('data-scrolled', '');
      window.removeEventListener('scroll', onScroll);
    }
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
}
