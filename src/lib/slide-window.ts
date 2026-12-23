/**
 * Які крапки SlideNav показувати: до max — усі; більше — лише window найближчих до активної
 * (на краях вікно притискається, тож крапок завжди рівно window).
 */
export function dotWindow(count: number, active: number, max = 10, window = 5): [number, number] {
  if (count <= max) return [0, count - 1];
  const from = Math.min(Math.max(0, active - Math.floor(window / 2)), count - window);
  return [from, from + window - 1];
}
