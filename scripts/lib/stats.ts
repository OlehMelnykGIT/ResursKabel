/** Підсумки замірів швидкості (scripts/perf.ts). Чисті функції — tests/unit/perf.test.ts. */

/** p-й перцентиль (0–100), метод найближчого рангу. Порожній список → 0. */
export function percentile(values: readonly number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)]!;
}

export interface Sample {
  ok: boolean;
  /** Мілісекунди до кінця відповіді */
  ms: number;
  bytes: number;
  error?: string;
}

export interface Summary {
  count: number;
  errors: number;
  p50: number;
  p95: number;
  max: number;
  /** Успішних відповідей за секунду */
  rps: number;
}

/** Час рахуємо лише за успішними відповідями: швидка помилка не повинна «покращувати» результат. */
export function summarize(samples: readonly Sample[], wallMs: number): Summary {
  const ok = samples.filter((s) => s.ok).map((s) => s.ms);
  return {
    count: samples.length,
    errors: samples.length - ok.length,
    p50: Math.round(percentile(ok, 50)),
    p95: Math.round(percentile(ok, 95)),
    max: Math.round(percentile(ok, 100)),
    rps: wallMs > 0 ? Math.round((ok.length / wallMs) * 10_000) / 10 : 0,
  };
}

/** Чи зупинити навантаження: понад 5% помилок або p95 довше за межу. */
export const overloaded = (s: Summary, p95LimitMs: number): boolean =>
  s.errors / Math.max(1, s.count) > 0.05 || s.p95 > p95LimitMs;
