/** robots.txt: чи пускає він бота на адресу. Лише те, що потрібно нам: групи User-agent, Allow/Disallow без масок. */
export function robotsAllows(txt: string, bot: string, path: string): boolean {
  const groups: { agents: string[]; rules: { allow: boolean; path: string }[] }[] = [];
  let open = false; // кілька User-agent поспіль — одна група
  for (const raw of txt.split(/\r?\n/)) {
    const m = /^\s*([\w-]+)\s*:\s*(.*?)\s*(?:#.*)?$/.exec(raw);
    if (!m) continue;
    const [key, value] = [m[1]!.toLowerCase(), m[2]!];
    if (key === 'user-agent') {
      if (!open) groups.push({ agents: [], rules: [] });
      groups.at(-1)!.agents.push(value.toLowerCase());
      open = true;
    } else if (key === 'allow' || key === 'disallow') {
      if (value) groups.at(-1)?.rules.push({ allow: key === 'allow', path: value });
      open = false;
    }
  }
  // Свої групи бота, а без них — усі групи «*» разом (так читає Google)
  const own = groups.filter((g) => g.agents.includes(bot.toLowerCase()));
  const rules = (own.length ? own : groups.filter((g) => g.agents.includes('*')))
    .flatMap((g) => g.rules)
    .filter((r) => path.startsWith(r.path))
    // Найдовше правило головне; за однакової довжини — Allow
    .sort((a, b) => b.path.length - a.path.length || Number(b.allow) - Number(a.allow));
  return rules[0]?.allow ?? true;
}
