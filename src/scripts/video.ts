/**
 * Відео сайту: фон (LoopVideo), кроки «Переробник…» (ProcessSteps), стрічка роликів (ReelFeed),
 * ролик із кнопкою (ReelInline). Один модуль — Astro збирає його в один спільний чанк.
 *
 * Правила для всіх: на першому завантаженні — жодного запиту .mp4 (src лише з data-src, коли блок
 * поруч з екраном); без автоплею за prefers-reduced-motion, Save-Data і 2g — постер з ▶;
 * помилку play() (автоплей заборонено, напр. енергозбереження iOS) ловимо — лишається постер з ▶.
 */

type Conn = { saveData?: boolean; effectiveType?: string };

export function autoplayAllowed(): boolean {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  if (matchMedia('(prefers-reduced-data: reduce)').matches) return false;
  const c = (navigator as Navigator & { connection?: Conn }).connection;
  if (c?.saveData) return false;
  return !['2g', 'slow-2g'].includes(c?.effectiveType ?? '');
}

export const isDesktop = () => matchMedia('(min-width: 1024px)').matches;

/** Постер теж лише поруч з екраном: атрибут poster браузер вантажить одразу, навіть з preload="none". */
function ensurePoster(v: HTMLVideoElement): void {
  if (!v.getAttribute('poster') && v.dataset.poster) v.poster = v.dataset.poster;
}

function ensureSrc(v: HTMLVideoElement): void {
  ensurePoster(v);
  if (!v.getAttribute('src') && v.dataset.src) v.src = v.dataset.src;
}

/** Повертає відео до постера й звільняє мережу/декодер. */
function unload(v: HTMLVideoElement): void {
  v.pause();
  if (v.getAttribute('src')) {
    v.removeAttribute('src');
    v.load();
  }
}

/** Відтворення; відмову (автоплей заборонено) позначає на обгортці — CSS показує ▶. */
async function play(v: HTMLVideoElement, host: HTMLElement): Promise<boolean> {
  ensureSrc(v);
  try {
    await v.play();
    host.removeAttribute('data-blocked');
    return true;
  } catch {
    host.setAttribute('data-blocked', '');
    return false;
  }
}

// Вкладка схована → пауза всього, що грає; повернення → лише видимі (і не на паузі від людини)
const visible = new Set<HTMLVideoElement>();
const resume = new Map<HTMLVideoElement, HTMLElement>();
document.addEventListener('visibilitychange', () => {
  for (const v of visible) {
    if (document.hidden) v.pause();
    else if (resume.has(v)) void play(v, resume.get(v)!);
  }
});
const track = (v: HTMLVideoElement, host: HTMLElement, on: boolean, autoplay: boolean) => {
  if (on) visible.add(v);
  else visible.delete(v);
  if (on && autoplay) resume.set(v, host);
  else resume.delete(v);
};

/** ▶ поверх постера: людина сама запускає (жест користувача дозволяє play() навіть в енергозбереженні). */
function bindPlayButton(host: HTMLElement, v: HTMLVideoElement): void {
  host.querySelector<HTMLButtonElement>('[data-video-play]')?.addEventListener('click', () => {
    void play(v, host).then((ok) => ok && host.setAttribute('data-started', ''));
  });
}

/** Фонові відео [data-loop-video] (крім кроків — ними керує initProcessSteps). */
export function initLoopVideos(): void {
  const auto = autoplayAllowed();
  const hosts = [...document.querySelectorAll<HTMLElement>('[data-loop-video]:not([data-step-media])')];
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const host = e.target as HTMLElement;
        const v = host.querySelector('video')!;
        if (e.isIntersecting) ensurePoster(v);
        track(v, host, e.isIntersecting, auto);
        if (!e.isIntersecting) v.pause();
        else if (auto || host.hasAttribute('data-started')) void play(v, host);
      }
    },
    { rootMargin: '200px' },
  );
  for (const host of hosts) {
    if (!auto) host.setAttribute('data-blocked', '');
    bindPlayButton(host, host.querySelector('video')!);
    io.observe(host);
  }
}

/** «Переробник, а не перекупник»: кроки-вкладки перемикають медіа; автоперехід після одного проходу. */
export function initProcessSteps(): void {
  for (const root of document.querySelectorAll<HTMLElement>('[data-process-steps]')) {
    const tabs = [...root.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    const panels = tabs.map((t) => document.getElementById(t.getAttribute('aria-controls')!)!);
    const PHOTO_MS = 4000;
    // canPlay — автоплей дозволено пристроєм; advance — автоперехід кроків (вимикається після дії людини)
    const canPlay = autoplayAllowed();
    let advance = canPlay;
    let inView = false;
    let current = Math.max(
      0,
      tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true'),
    );
    let timer = 0;
    let last = 0;

    const video = (i: number) => panels[i]!.querySelector('video');
    const start = () => {
      clearTimeout(timer);
      if (!inView) return;
      const v = video(current);
      if (v) {
        last = 0;
        if (canPlay || panels[current]!.hasAttribute('data-started')) void play(v, panels[current]!);
      } else if (advance) {
        timer = window.setTimeout(() => select(current + 1), PHOTO_MS);
      }
    };
    const select = (i: number, byUser = false) => {
      if (byUser) advance = false;
      const next = (i + tabs.length) % tabs.length;
      if (next !== current) {
        const prev = video(current);
        if (prev) unload(prev);
        panels[current]!.hidden = true;
        tabs[current]!.setAttribute('aria-selected', 'false');
        tabs[current]!.tabIndex = -1;
        current = next;
        panels[current]!.hidden = false;
        tabs[current]!.setAttribute('aria-selected', 'true');
        tabs[current]!.tabIndex = 0;
      }
      if (!canPlay) panels[current]!.setAttribute('data-blocked', '');
      start();
    };

    tabs.forEach((t, i) => {
      t.addEventListener('click', () => select(i, true));
      t.addEventListener('keydown', (e) => {
        const keys: Record<string, number> = {
          ArrowRight: i + 1,
          ArrowDown: i + 1,
          ArrowLeft: i - 1,
          ArrowUp: i - 1,
          Home: 0,
          End: -1,
        };
        const to = keys[e.key];
        if (to === undefined) return;
        e.preventDefault();
        select(to, true);
        tabs[current]!.focus();
      });
    });
    panels.forEach((p) => {
      const v = p.querySelector('video');
      if (!v) return;
      bindPlayButton(p, v);
      // Цикл (loop) не дає «ended»: прохід завершено, коли currentTime стрибнув назад
      v.addEventListener('timeupdate', () => {
        if (advance && v.currentTime + 0.25 < last) select(current + 1);
        last = v.currentTime;
      });
    });
    root.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('[role="tabpanel"]')) advance = false;
    });

    new IntersectionObserver(
      ([e]) => {
        inView = e!.isIntersecting;
        if (inView) root.querySelectorAll('video').forEach(ensurePoster);
        const v = video(current);
        if (v) track(v, panels[current]!, inView, canPlay);
        if (inView) start();
        else {
          clearTimeout(timer);
          v?.pause();
        }
      },
      { rootMargin: '200px' },
    ).observe(root);
    select(current);
  }
}

/** Стрічка роликів: на телефоні — слайди, грає один (видно ≥ 60 %); на десктопі — hover і діалог. */
export function initReels(): void {
  const cards = [...document.querySelectorAll<HTMLElement>('[data-reel]')];
  if (!cards.length) return;
  const auto = autoplayAllowed();
  const dialog = document.querySelector<HTMLDialogElement>('[data-reel-dialog]');
  const dialogVideo = dialog?.querySelector('video');
  let playing: HTMLVideoElement | null = null;

  const setState = (card: HTMLElement, v: HTMLVideoElement) => {
    card.toggleAttribute('data-paused', v.paused);
    card.querySelector('[data-reel-toggle]')!.setAttribute('aria-pressed', String(v.paused));
  };
  const playOnly = async (card: HTMLElement, v: HTMLVideoElement) => {
    if (playing && playing !== v) playing.pause();
    playing = v;
    await play(v, card);
    setState(card, v);
  };

  for (const card of cards) {
    const v = card.querySelector('video')!;
    const bar = card.querySelector<HTMLElement>('[data-reel-progress]');
    const toggle = card.querySelector<HTMLButtonElement>('[data-reel-toggle]')!;
    if (!auto) card.setAttribute('data-blocked', '');
    v.addEventListener('timeupdate', () => {
      if (bar && v.duration) bar.style.transform = `scaleX(${v.currentTime / v.duration})`;
    });
    v.addEventListener('play', () => setState(card, v));
    v.addEventListener('pause', () => setState(card, v));

    toggle.addEventListener('click', () => {
      if (isDesktop() && dialog && dialogVideo) {
        v.pause();
        dialogVideo.poster = v.poster;
        dialogVideo.src = v.dataset.src!;
        dialog.querySelector('[data-reel-dialog-title]')!.textContent = card.dataset.title ?? '';
        dialog.showModal();
        void dialogVideo.play().catch(() => {});
        return;
      }
      card.setAttribute('data-flash', '');
      setTimeout(() => card.removeAttribute('data-flash'), 600);
      if (v.paused) {
        card.removeAttribute('data-user-paused');
        void playOnly(card, v);
      } else {
        card.setAttribute('data-user-paused', '');
        v.pause();
      }
    });

    card.querySelector<HTMLButtonElement>('[data-reel-sound]')?.addEventListener('click', (e) => {
      v.muted = !v.muted;
      (e.currentTarget as HTMLElement).setAttribute('aria-pressed', String(!v.muted));
    });

    // Десктоп: hover і фокус — тихе відтворення, вихід — пауза
    const hoverPlay = () => isDesktop() && auto && void playOnly(card, v);
    const hoverStop = () => isDesktop() && v.pause();
    card.addEventListener('pointerenter', hoverPlay);
    card.addEventListener('pointerleave', hoverStop);
    card.addEventListener('focusin', hoverPlay);
    card.addEventListener('focusout', (e) => !card.contains(e.relatedTarget as Node) && hoverStop());
  }

  const io = new IntersectionObserver(
    (entries) => {
      if (isDesktop()) return;
      for (const e of entries) {
        const card = e.target as HTMLElement;
        const v = card.querySelector('video')!;
        if (e.isIntersecting) ensureSrc(v);
        const main = e.intersectionRatio >= 0.6;
        const wants = auto && !card.hasAttribute('data-user-paused');
        track(v, card, main, wants);
        if (main && wants) void playOnly(card, v);
        else if (!main) v.pause();
      }
    },
    { threshold: [0, 0.6] },
  );
  for (const c of cards) io.observe(c);
  const posters = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        ensurePoster(e.target.querySelector('video')!);
        posters.unobserve(e.target);
      }
    },
    { rootMargin: '100% 0px' },
  );
  for (const c of cards) posters.observe(c);

  dialog?.addEventListener('close', () => dialogVideo && unload(dialogVideo));
}

/** Ролик із кнопкою ▶ (/pererobka): без автоплею; клік — відтворення з controls. */
export function initInlineReels(): void {
  for (const host of document.querySelectorAll<HTMLElement>('[data-reel-inline]')) {
    const v = host.querySelector('video')!;
    host.querySelector('[data-video-play]')!.addEventListener('click', () => {
      v.controls = true;
      host.setAttribute('data-started', '');
      void play(v, host);
    });
  }
}
