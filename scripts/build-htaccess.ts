/**
 * Генерує dist/.htaccess для Apache (Ukraine.com.ua): https, без www, 301-редіректи старих URL,
 * «чисті» URL без .html, ErrorDocument 404, кешування й стиснення.
 * Запускається автоматично в `npm run build`.
 */
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CSP_HEADER, cspFor } from './csp';
import { buildRedirects, UNKNOWN_PRODUCT_FALLBACK } from './redirects';

/** Абсолютна ціль: одразу https і канонічний хост (www→без www уже відпрацював вище). */
const ABS = 'https://%{HTTP_HOST}';

const DIST = join(import.meta.dirname, '..', 'dist');
if (!existsSync(DIST)) {
  console.error('build-htaccess: немає папки dist/ — спочатку `astro build`');
  process.exit(1);
}

const csp = cspFor(join(import.meta.dirname, '..'), DIST);

const redirects = buildRedirects()
  .map((r) => `# ${r.note}\nRewriteRule ${r.pattern} ${ABS}${r.target} [R=301,L]`)
  .join('\n');

const htaccess = `# =====================================================================
#  resurskabel.com.ua — згенеровано scripts/build-htaccess.ts
#  НЕ редагуйте вручну: зміни вносьте в scripts/redirects.ts / build-htaccess.ts
# =====================================================================

AddDefaultCharset UTF-8
Options -MultiViews -Indexes
DirectoryIndex index.html
# /ru — це файл ru.html і папка ru/ одночасно; слеш додаємо самі (див. нижче)
DirectorySlash Off

ErrorDocument 404 /404.html
<If "%{REQUEST_URI} =~ m#^/ru/#">
  ErrorDocument 404 /ru/404.html
</If>

<IfModule mod_mime.c>
  AddType application/manifest+json .webmanifest
  AddType image/avif .avif
  AddType image/webp .webp
  AddType video/mp4 .mp4
  AddType font/woff2 .woff2
</IfModule>

<IfModule mod_rewrite.c>
RewriteEngine On
RewriteBase /

# Після внутрішнього переписування (/price → price.html) Apache проганяє правила ще раз.
# На цьому другому проході нічого не робимо, інакше /products/x.html потрапить у редіректи.
RewriteCond %{ENV:REDIRECT_STATUS} =200
RewriteRule ^ - [L]

# --- 1. Без www, лише https ------------------------------------------------
RewriteCond %{HTTP_HOST} ^www\\.(.+)$ [NC]
RewriteRule ^ https://%1%{REQUEST_URI} [R=301,L,NE]

# За проксі хостингу HTTPS видно в X-Forwarded-Proto
RewriteCond %{HTTPS} !=on
RewriteCond %{HTTP:X-Forwarded-Proto} !=https
RewriteRule ^ https://%{HTTP_HOST}%{REQUEST_URI} [R=301,L,NE]

# --- 3. Головна RU: канонічна адреса /ru/ (як на старому сайті) -----------
RewriteRule ^ru$ https://%{HTTP_HOST}/ru/ [R=301,L]
RewriteRule ^ru/$ /ru.html [L]

# --- 4. Службові URL ------------------------------------------------------
# /404 і /ru/404 існували на старому сайті — віддаємо справжній статус 404
RewriteRule ^(ru/)?404/?$ - [R=404,L]
# Пряме звернення до *.html → чиста адреса. THE_REQUEST — оригінальний запит,
# тож внутрішні переписування (/price → price.html) сюди не потрапляють.
RewriteCond %{THE_REQUEST} \\s/+index\\.html[\\s?]
RewriteRule ^ https://%{HTTP_HOST}/ [R=301,L]
RewriteCond %{THE_REQUEST} \\s/+ru\\.html[\\s?]
RewriteRule ^ https://%{HTTP_HOST}/ru/ [R=301,L]
RewriteCond %{THE_REQUEST} \\s/+([^?\\s]+?)\\.html[\\s?]
RewriteRule ^ https://%{HTTP_HOST}/%1 [R=301,L,NE]

# --- 5. 301-редіректи старого сайту ---------------------------------------
${redirects}

# Інші неіснуючі товари → каталог обладнання
RewriteCond %{REQUEST_FILENAME}.html !-f
RewriteRule ${UNKNOWN_PRODUCT_FALLBACK.pattern} ${ABS}${UNKNOWN_PRODUCT_FALLBACK.target} [R=301,L]

# --- 6. Слеш у кінці → без слеша (крім /ru/) -------------------------------
RewriteCond %{REQUEST_URI} !^/ru/$
RewriteRule ^(.+)/$ https://%{HTTP_HOST}/$1 [R=301,L]

# --- 7. Чисті URL: /price → price.html ------------------------------------
RewriteCond %{REQUEST_FILENAME} !-f
RewriteCond %{REQUEST_FILENAME}.html -f
RewriteRule ^(.+?)$ $1.html [L]

# Папки без сторінки (/service, /products, /_astro…) → 404 замість 403
RewriteCond %{REQUEST_FILENAME} -d
RewriteRule ^(.+?)/?$ - [R=404,L]
</IfModule>

# --- Безпека ---------------------------------------------------------------
<IfModule mod_headers.c>
  Header always set X-Content-Type-Options "nosniff"
  Header always set Referrer-Policy "strict-origin-when-cross-origin"
  Header always set X-Frame-Options "SAMEORIGIN"
  # Рік лише https, разом із піддоменами. Без preload: зі списку браузерів швидко не вийти.
  Header always set Strict-Transport-Security "max-age=31536000; includeSubDomains"
  Header always set ${CSP_HEADER} "${csp}"
  # Тестовий піддомен не повинен потрапити в Google поруч із робочим сайтом
  <If "%{HTTP_HOST} !~ /^(www\\.)?resurskabel\\.com\\.ua(:\\d+)?$/">
    Header always set X-Robots-Tag "noindex, nofollow"
  </If>
  Header always set Permissions-Policy "camera=(), microphone=(), geolocation=(), interest-cohort=()"
</IfModule>

<FilesMatch "(^\\.|\\.(md|log|ts|json\\.bak)$)">
  Require all denied
</FilesMatch>

# --- Стиснення ------------------------------------------------------------
<IfModule mod_brotli.c>
  AddOutputFilterByType BROTLI_COMPRESS text/html text/css text/plain text/xml application/javascript application/json application/xml application/manifest+json image/svg+xml
</IfModule>
<IfModule mod_deflate.c>
  AddOutputFilterByType DEFLATE text/html text/css text/plain text/xml application/javascript application/json application/xml application/manifest+json image/svg+xml
</IfModule>

# --- Кешування ------------------------------------------------------------
<IfModule mod_expires.c>
  ExpiresActive On
  ExpiresDefault "access plus 1 week"
  ExpiresByType text/html "access plus 0 seconds"
  ExpiresByType application/json "access plus 0 seconds"
  ExpiresByType application/xml "access plus 1 hour"
  ExpiresByType text/xml "access plus 1 hour"
</IfModule>
<IfModule mod_headers.c>
  # Файли з хешем у назві (/_astro/*) — рік, незмінні
  <If "%{REQUEST_URI} =~ m#^/_astro/#">
    Header set Cache-Control "public, max-age=31536000, immutable"
    Header unset Expires
  </If>
  # Відео й постери (/video/*.mp4|webp): імена версіоновані (-01 → -02) — рік, незмінні.
  # Range-запити (iOS без них не грає) Apache віддає сам.
  <If "%{REQUEST_URI} =~ m#^/video/[^/]+\\.(mp4|webp)$#">
    Header set Cache-Control "public, max-age=31536000, immutable"
    Header unset Expires
  </If>
  <FilesMatch "\\.html$">
    Header set Cache-Control "no-cache"
  </FilesMatch>
</IfModule>
`;

writeFileSync(join(DIST, '.htaccess'), htaccess);
console.log(`build-htaccess: dist/.htaccess (${buildRedirects().length} правил редіректів)`);
