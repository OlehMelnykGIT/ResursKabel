/**
 * Відмінювання іменника після числа (українська й російська — однакові правила):
 *   1, 21, 101 → [0] «позиція»;  2–4, 22–24 → [1] «позиції»;  0, 5–20, 25–30, 111–114 → [2] «позицій».
 */
export function plural(n: number, forms: readonly [string, string, string]): string {
  const a = Math.abs(Math.trunc(n));
  const d = a % 10;
  const dd = a % 100;
  if (d === 1 && dd !== 11) return forms[0];
  if (d >= 2 && d <= 4 && (dd < 12 || dd > 14)) return forms[1];
  return forms[2];
}

/** «22 позиції» — форми з i18n через «|»: "позиція|позиції|позицій". */
export function pluralText(n: number, formsPipe: string): string {
  const f = formsPipe.split('|') as [string, string, string];
  return `${n} ${plural(n, [f[0], f[1] ?? f[0], f[2] ?? f[1] ?? f[0]])}`;
}
