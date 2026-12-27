#!/usr/bin/env bash
# Викладка dist/ на хостинг власника (Ukraine.com.ua) через SSH + rsync.
# Запускає GitHub Actions (.github/workflows/deploy-hosting.yml) або людина зі свого комп'ютера.
#
#   npm run build:hosting && npm run deploy:hosting -- staging      тестова адреса
#   npm run build:hosting && npm run deploy:hosting -- production   папка нового сайту на хостингу
#   npm run deploy:hosting -- verify                                перевірити resurskabel.com.ua
#   npm run deploy:hosting -- rollback                              повернути попередню версію
#   npm run deploy:hosting -- check                                 лише подивитися, нічого не змінює
#
# Змінні (паролів немає, лише SSH-ключ):
#   HOSTING_HOST, HOSTING_USER, HOSTING_PORT (22)
#   HOSTING_PATH          папка сайту відносно домашньої, напр. resurskabel.com.ua/www/site
#   HOSTING_STAGING_PATH  папка тестового піддомену, напр. resurskabel.com.ua/test
#   HOSTING_URL (https://resurskabel.com.ua), HOSTING_STAGING_URL
#
# Новий сайт живе в ОКРЕМІЙ папці поруч зі старим (той — у www/public). Домен перемикається полем
# «Кореневий каталог» у панелі хостингу, тож старі файли й база лишаються недоторканими.
# Папку з чужими файлами скрипт не чіпає ніколи. Повна інструкція: docs/hosting-migration.md
#
# Перед кожним оновленням попередня версія архівується в ~/rk-backups (останні 5). Якщо домен уже
# показує новий сайт, а після оновлення перевірка не пройшла, скрипт сам повертає попередню версію.
set -euo pipefail

ACTION="${1:-}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIST="${DIST_DIR:-$ROOT/dist}"
PORT="${HOSTING_PORT:-22}"
MARK=.rk-release

die() { echo "✘ deploy-hosting: $*" >&2; exit 1; }

case "$ACTION" in
  staging) DEST="${HOSTING_STAGING_PATH:-}"; URL="${HOSTING_STAGING_URL:-}" ;;
  production | rollback | check | verify) DEST="${HOSTING_PATH:-}"; URL="${HOSTING_URL:-https://resurskabel.com.ua}" ;;
  *) die "вкажіть дію: check, staging, production, verify або rollback" ;;
esac
# Чи показує адреса новий сайт (а не старий на PHP). Без `grep -q`: з pipefail він обриває curl
is_new() { [ "$(curl -s -m 20 "$URL/price" | grep -c 'data-lead-form')" -gt 0 ]; }

http() { curl -s -o /dev/null -m 20 -w '%{http_code} %{redirect_url}' "$1" || true; }
verify() {
  local bad=0 got want path secure="${URL/#http:/https:}" # редіректи .htaccess завжди ведуть на https
  while read -r path want; do
    got="$(http "$URL$path")"; got="${got% }"
    if [ "$got" = "${want//@/$secure}" ]; then echo "  ✓ $path"; else echo "  ✘ $path: $got (очікувалось ${want//@/$secure})"; bad=1; fi
  done < <(printf '%s\n' '/ 200' '/ru/ 200' '/price 200' '/contacts 200' '/sitemap-index.xml 200' '/nema-takoi-storinky 404' |
    cat - <(echo '/price/ 301 @/price') <(echo '/categories/kabel 301 @/price'))
  # Саме нова збірка, а не кеш чи старий сайт
  is_new || { echo "  ✘ /price: немає форми нового сайту"; bad=1; }
  # Робочий домен відкритий для Google, тестовий — закритий
  local closed=0
  [ "$(curl -s -o /dev/null -D - -m 20 "$URL/price" | grep -ci '^x-robots-tag:.*noindex')" -gt 0 ] && closed=1
  if [ "$URL" = https://resurskabel.com.ua ]; then
    [ $closed = 0 ] || { echo "  ✘ /price: сайт закрито від Google (X-Robots-Tag: noindex)"; bad=1; }
  else
    [ $closed = 1 ] || { echo "  ✘ /price: тестовий сайт відкрито для Google"; bad=1; }
  fi
  return $bad
}

if [ "$ACTION" = verify ]; then
  verify || die "$URL: є помилки"
  echo "✓ $URL: новий сайт відповідає правильно"
  exit
fi

[ -n "${HOSTING_HOST:-}" ] && [ -n "${HOSTING_USER:-}" ] || die "задайте HOSTING_HOST і HOSTING_USER"
[ -n "$DEST" ] || die "не задано папку: HOSTING_PATH або HOSTING_STAGING_PATH"
# Лише «домен/папка» всередині домашньої теки: помилка в змінній не повинна зачепити інші сайти
[[ "$DEST" =~ ^[A-Za-z0-9_-][A-Za-z0-9._-]*(/[A-Za-z0-9_-][A-Za-z0-9._-]*)+$ ]] || die "підозрілий шлях «$DEST»"
if [ "$ACTION" = staging ]; then
  [ -n "$URL" ] || die "не задано HOSTING_STAGING_URL"
  case "$DEST/" in "${HOSTING_PATH:-/}"/*) die "тестова папка всередині бойової" ;; esac
  case "${HOSTING_PATH:-}/" in "$DEST"/*) die "бойова папка всередині тестової" ;; esac
fi

SSH=(ssh -p "$PORT" -o BatchMode=yes -o ConnectTimeout=20)
REMOTE="$HOSTING_USER@$HOSTING_HOST"
# Скрипт іде на сервер через stdin, аргументи вже перевірено
remote() { "${SSH[@]}" "$REMOTE" bash -s -- "$@"; }

backup() {
  remote "$DEST" <<'SH'
set -euo pipefail
cd "$HOME"; umask 077; mkdir -p rk-backups
f="rk-backups/site-$(date +%Y%m%d-%H%M%S).tar.gz"
tar -czf "$f.part" -C "$1" .
tar -tzf "$f.part" >/dev/null
mv "$f.part" "$f"
echo "Резервна копія: ~/$f ($(du -h "$f" | cut -f1))" >&2
ls -1 rk-backups/site-*.tar.gz | sort -r | tail -n +6 | while read -r old; do rm -f -- "$old"; done
echo "$f"
SH
}

restore() { # архів
  remote "$DEST" "$1" <<'SH'
set -euo pipefail
cd "$HOME"
tmp="$(mktemp -d "$HOME/rk-restore.XXXXXX")"
trap 'rm -rf "$tmp"' EXIT
tar -xzf "$2" -C "$tmp"
rsync -a --delete-after "$tmp/" "$1/"
echo "Відновлено з ~/$2"
SH
}

if [ "$ACTION" = check ]; then
  remote "$DEST" "$MARK" <<'SH'
set -eu
cd "$HOME"
command -v rsync >/dev/null && echo "rsync: є" || echo "rsync: НЕМАЄ"
[ -d "$1" ] || { echo "Папки ~/$1 ще немає (створить перша викладка)"; exit 0; }
echo "Папка: ~/$1, $(du -sh "$1" | cut -f1), файлів $(find "$1" -type f | wc -l)"
[ -f "$1/$2" ] && echo "Стоїть новий сайт: $(cat "$1/$2")" || echo "Нового сайту тут ще немає"
ls -1 rk-backups 2>/dev/null | sed 's/^/Копія: /' || true
SH
  exit
fi

if [ "$ACTION" = rollback ]; then
  last="$(remote <<'SH'
cd "$HOME"; ls -1 rk-backups/site-*.tar.gz 2>/dev/null | sort | tail -n 1
SH
)"
  [ -n "$last" ] || die "резервних копій немає"
  restore "$last"
  exit
fi

for f in index.html ru.html price.html 404.html .htaccess; do
  [ -s "$DIST/$f" ] || die "немає $f у dist/: спершу npm run build:hosting"
done
grep -q 'script\.google\.com/macros/' "$DIST/price.html" || [ "${ALLOW_TEST_FORM:-}" = yes ] ||
  die "форма в тестовому режимі (збірка без PUBLIC_GAS_URL): заявки не доходили б"

state="$(remote "$DEST" "$MARK" <<'SH'
cd "$HOME"
if ! [ -d "$1" ]; then echo missing; elif [ -f "$1/$2" ]; then echo ours; elif [ -z "$(ls -A "$1")" ]; then echo empty; else echo foreign; fi
SH
)"
case "$state" in
  missing) [ "$ACTION" = production ] || die "папки ~/$DEST немає: створіть піддомен у панелі хостингу" ;;
  ours | empty) ;;
  foreign) die "у ~/$DEST лежать чужі файли (старий сайт?). Вкажіть окрему порожню папку" ;;
  *) die "незрозуміла відповідь сервера: $state" ;;
esac

UP="rk-upload/$ACTION"
remote "$UP" <<'SH'
mkdir -p "$HOME/$1"
SH
echo "Завантажую dist/ у ~/$UP…"
rsync -az --delete -e "${SSH[*]}" "$DIST/" "$REMOTE:$UP/"

live=0
if [ "$ACTION" = staging ] || is_new; then live=1; fi

copy=''
if [ "$ACTION" = production ] && [ "$state" = ours ]; then copy="$(backup)"; [ -n "$copy" ] || die "резервну копію не створено"; fi

# .well-known потрібна хостингу для SSL-сертифіката
swap=0
remote "$UP" "$DEST" "$MARK" "${GITHUB_SHA:-$(git -C "$ROOT" rev-parse HEAD 2>/dev/null || echo local)}" <<'SH' || swap=1
set -euo pipefail
cd "$HOME"
mkdir -p "$2"
rsync -a --delay-updates --delete-after --exclude=/.well-known --exclude="/$3" "$1/" "$2/"
echo "$4 $(date -u +%FT%TZ)" > "$2/$3"
SH

if [ "$swap" = 0 ]; then
  if [ "$live" = 0 ]; then
    echo "✓ Файли в ~/$DEST. $URL поки показує старий сайт: перемкніть «Кореневий каталог» у панелі."
    exit 0
  fi
  echo "Файли на місці. Перевіряю $URL"
  if verify; then echo "✓ Викладено: $URL"; exit 0; fi
fi
if [ -n "$copy" ]; then
  echo "✘ Перевірка не пройшла, повертаю попередню версію"
  restore "$copy"
fi
die "викладка не вдалася"
