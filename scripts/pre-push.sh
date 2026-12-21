#!/usr/bin/env bash
# pre-push (simple-git-hooks): повна перевірка + smoke проти живого Apps Script.
# Обійти smoke можна лише явно: SKIP_SMOKE=1 git push (попередження видно в терміналі й у .git/skip-smoke.log).
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
start=$(date +%s)
npm run -s check
if [ "${SKIP_SMOKE:-}" = "1" ]; then
  msg="$(date '+%F %T') SKIP_SMOKE=1: пуш $(git rev-parse --short HEAD) БЕЗ перевірки живого Apps Script"
  echo "" >&2
  echo "⚠⚠⚠ $msg" >&2
  echo "⚠⚠⚠ Запустіть \`npm run smoke\`, щойно таблиця буде доступна." >&2
  echo "$msg" >> .git/skip-smoke.log
else
  npm run -s smoke
fi
echo "✓ pre-push: усе зелене за $(( $(date +%s) - start )) с"
