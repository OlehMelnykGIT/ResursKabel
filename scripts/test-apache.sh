#!/usr/bin/env bash
# Перевірка dist/.htaccess на СПРАВЖНЬОМУ Apache (як на хостингу), локально.
# Потрібен httpd з mod_rewrite (на macOS є з коробки: /usr/sbin/httpd; на Linux — apache2).
#
#   npm run build && npm run test:apache
#
# Що перевіряє: кожна сторінка з dist відкривається за чистою адресою (200),
# усі старі адреси — 200/301/404 як очікується, ключові редіректи ведуть куди треба.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
HTTPD="${HTTPD:-$(command -v httpd || command -v apache2 || true)}"
[ -n "$HTTPD" ] || { echo "test-apache: httpd не знайдено — пропускаю"; exit 0; }
MODS="${APACHE_MODULES:-$( [ -d /usr/libexec/apache2 ] && echo /usr/libexec/apache2 || echo /usr/lib/apache2/modules )}"
PORT="${PORT:-8089}"
TMP="$(mktemp -d)"
trap '"$HTTPD" -f "$TMP/httpd.conf" -k stop >/dev/null 2>&1 || true; rm -rf "$TMP"' EXIT

# macOS не дає httpd читати ~/Desktop тощо — копіюємо dist у тимчасову папку
cp -R "$ROOT/dist" "$TMP/www"
[ -f "$TMP/www/.htaccess" ] || { echo "test-apache: немає dist/.htaccess (npm run test:apache генерує його сам)"; exit 1; }
mkdir -p "$TMP/logs"
# На Debian/Ubuntu частину модулів вкомпільовано в apache2 — LoadModule для них дає помилку
BUILTIN="$("$HTTPD" -l 2>/dev/null || true)"
load() { # модуль файл
  case "$BUILTIN" in *"$2.c"*) ;; *) echo "LoadModule $1 $MODS/$2.so" ;; esac
}
cat > "$TMP/httpd.conf" <<EOF
ServerRoot "$TMP"
Listen 127.0.0.1:$PORT
$(load mpm_prefork_module mod_mpm_prefork)
$(load authz_core_module mod_authz_core)
$(load unixd_module mod_unixd)
$(load mime_module mod_mime)
$(load dir_module mod_dir)
$(load rewrite_module mod_rewrite)
$(load headers_module mod_headers)
$(load expires_module mod_expires)
$(load filter_module mod_filter)
$(load deflate_module mod_deflate)
$(load setenvif_module mod_setenvif)
$(load log_config_module mod_log_config)
ServerName resurskabel.com.ua
PidFile $TMP/httpd.pid
ErrorLog $TMP/logs/error.log
TypesConfig /dev/null
DocumentRoot "$TMP/www"
<Directory "$TMP/www">
  AllowOverride All
  Require all granted
</Directory>
DirectoryIndex index.html
# Імітуємо HTTPS-проксі хостингу
RequestHeader set X-Forwarded-Proto https early
EOF
"$HTTPD" -f "$TMP/httpd.conf" -k start
sleep 1

BASE="http://127.0.0.1:$PORT"
fail=0
code() { curl -s -o /dev/null -w '%{http_code}' -H 'Host: resurskabel.com.ua' "$BASE$1"; }
loc() { curl -s -o /dev/null -w '%{redirect_url}' -H 'Host: resurskabel.com.ua' "$BASE$1"; }
expect() { # шлях код [куди]
  local c l
  c="$(code "$1")"
  if [ "$c" != "$2" ]; then echo "✗ $1 → $c (очікувалось $2)"; fail=1; return; fi
  if [ -n "${3:-}" ]; then
    l="$(loc "$1")"
    [ "$l" = "https://resurskabel.com.ua$3" ] || { echo "✗ $1 → $l (очікувалось $3)"; fail=1; }
  fi
}

n=0
while IFS= read -r f; do
  case "$f" in
    index.html) u=/ ;; ru.html) u=/ru/ ;; 404.html | ru/404.html) continue ;; *) u="/${f%.html}" ;;
  esac
  n=$((n + 1)); expect "$u" 200
done < <(cd "$TMP/www" && find . -name '*.html' | sed 's#^\./##')
echo "Сторінок перевірено: $n"

# Старі адреси сайту: сторінка або 301; /404 — справжній 404
while IFS= read -r u; do
  c="$(code "$u")"
  case "$u" in */404) [ "$c" = 404 ] || { echo "✗ $u → $c"; fail=1; } ;;
    *) [[ "$c" = 200 || "$c" = 301 ]] || { echo "✗ $u → $c"; fail=1; } ;; esac
done < <(node -e "for (const u of require('$ROOT/content/legacy_urls.json').old_site_urls) console.log(u)")

expect /index.html 301 /
expect /price.html 301 /price
expect /price/ 301 /price
expect /ru 301 /ru/
expect /ru.html 301 /ru/
expect /categories/kabel 301 /price
expect /ru/categories/kolorovyy-metal 301 /ru/price
expect /services/all 301 /
expect /products/kabel-vvg-3x2-5 301 /service/pryiom-kabeliu
expect /products/nevidomyi-tovar 301 /categories/recycle-cable-equipment
expect /products/vibratsiynyy-stil-dlya-rozdilennya-kabelnoyi-sumishi 301 /categories/recycle-cable-equipment
expect /ru/ 200
expect /sitemap.xml 301 /sitemap-index.xml
expect /sitemap-index.xml 200
expect /dev/styleguide 404
expect /nema-takoi-storinky 404
expect /service 404
expect /.htaccess 403
[ "$(curl -s -o /dev/null -w '%{redirect_url}' -H 'Host: www.resurskabel.com.ua' "$BASE/price")" = "https://resurskabel.com.ua/price" ] ||
  { echo "✗ www → без www"; fail=1; }

# Заголовки безпеки
sec="$(curl -s -o /dev/null -D - -H 'Host: resurskabel.com.ua' "$BASE/price")"
for h in 'Strict-Transport-Security: max-age=31536000; includeSubDomains' "Content-Security-Policy-Report-Only: default-src 'self'; script-src 'self' 'sha256-"; do
  echo "$sec" | grep -qiF "$h" || { echo "✗ /price: немає заголовка «$h»"; fail=1; }
done

# Індексація: робочий домен відкритий, будь-який інший (тестовий піддомен) — noindex
echo "$sec" | grep -qi '^X-Robots-Tag' && { echo "✗ /price: робочий домен закрито від Google"; fail=1; }
curl -s -o /dev/null -D - -H 'Host: test.resurskabel.com.ua' "$BASE/price" | grep -qi '^X-Robots-Tag: noindex' ||
  { echo "✗ тестовий піддомен не має noindex"; fail=1; }

# Відео: Range-запит (iOS) → 206, тип video/mp4, кеш на рік
mp4="$(cd "$TMP/www" && ls video/*.mp4 2>/dev/null | head -1)"
if [ -n "$mp4" ]; then
  hdr="$(curl -s -o /dev/null -D - -r 0-1023 -H 'Host: resurskabel.com.ua' "$BASE/$mp4")"
  echo "$hdr" | grep -q '^HTTP/1.1 206' || { echo "✗ /$mp4: Range-запит не 206"; fail=1; }
  echo "$hdr" | grep -qi '^Content-Type: video/mp4' || { echo "✗ /$mp4: Content-Type не video/mp4"; fail=1; }
  echo "$hdr" | grep -qi '^Cache-Control: public, max-age=31536000, immutable' || { echo "✗ /$mp4: немає кешу на рік"; fail=1; }
  echo "  /$mp4: $(echo "$hdr" | head -1 | tr -d '\r'), $(echo "$hdr" | grep -i '^Content-Type' | tr -d '\r')"
else
  echo "✗ dist/video/*.mp4 не знайдено"; fail=1
fi

if [ "$fail" = 0 ]; then echo "✓ Apache: усі перевірки пройдено"; else echo "✗ Є помилки (лог: $TMP/logs/error.log)"; exit 1; fi
