// pre-commit: назви файлів у коміті — лише в NFC.
// macOS/iCloud іноді пише «й», «ї» як дві літери (и + ◌̆, NFD). Git на Mac (core.precomposeunicode)
// бачить такий файл під NFC-назвою, але інструменти без нормалізації показують його як «новий» дубль.
// Перевіряємо і назву в індексі (без precompose), і справжню назву на диску.
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { basename, dirname } from 'node:path';

const raw = execFileSync(
  'git',
  ['-c', 'core.precomposeunicode=false', 'diff', '--cached', '--name-only', '-z', '--diff-filter=ACR'],
  { encoding: 'utf8' },
);
const staged = raw.split('\0').filter(Boolean);
const bad = new Set(staged.filter((f) => f !== f.normalize('NFC')));
for (const f of staged.map((s) => s.normalize('NFC'))) {
  try {
    const onDisk = readdirSync(dirname(f)).find((n) => n.normalize('NFC') === basename(f));
    if (onDisk && onDisk !== onDisk.normalize('NFC')) bad.add(f);
  } catch {
    /* файл видалено з диска — нема що перевіряти */
  }
}
if (bad.size) {
  console.error('✗ У коміті назви файлів у NFD (наприклад, «й» як «и» + знак):');
  for (const f of bad) console.error('    ' + f.normalize('NFC'));
  console.error(
    "  Перейменуйте в NFC: node -e \"const f=process.argv[1],n=f.normalize('NFC');require('fs').renameSync(f,f+'.tmp');require('fs').renameSync(f+'.tmp',n)\" '<файл>'",
  );
  process.exit(1);
}
