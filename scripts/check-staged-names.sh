#!/usr/bin/env bash
# pre-commit: не пускає в коміт копії, які Finder/iCloud робить поруч з оригіналом («Header 2.astro», «price 2.html»),
# і назви файлів у NFD.
set -euo pipefail
dupes=$(git diff --cached --name-only --diff-filter=ACR | grep -E ' [0-9]+(\.[^/]*)?$' || true)
if [ -n "$dupes" ]; then
  echo "✗ У коміті копії файлів від Finder/iCloud (« 2.» у назві):" >&2
  echo "$dupes" | sed 's/^/    /' >&2
  echo "  Перевірте, що це дубль (diff з оригіналом), і приберіть: git rm --cached '<файл>' && rm '<файл>'" >&2
  exit 1
fi
# Назви в NFD («й» як «и» + знак) — див. scripts/check-nfc-names.mjs
node scripts/check-nfc-names.mjs
