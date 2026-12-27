# Перехід на хостинг власника (Ukraine.com.ua)

Новий сайт кладемо в **окрему папку поруч зі старим** і перемикаємо домен одним полем у панелі хостингу. Старі файли й база не змінюються, тож повернутися можна за хвилину.

## Що є на хостингу (оглянуто 27.12.2026)

| Що | Стан |
| --- | --- |
| Акаунт, тариф | `dz621943`, «Швидкий», сплачено до 18.06.2027 |
| Місце | зайнято 159 МБ з 10 ГБ; новий сайт — близько 70 МБ і 1 100 файлів |
| Вебсервер | Apache, перед ним nginx: наш `.htaccess` підходить |
| **Папка, яку бачить відвідувач** | `~/resurskabel.com.ua/www/public/` (поле «Кореневий каталог» = `public`), **не** `www/` |
| Старий сайт | PHP: `www/app`, `core`, `vendor`, `public`…; востаннє змінювали 20.12.2026 |
| SSL | Let's Encrypt, до 10.03.2027; HTTP → HTTPS і www → без www увімкнено |
| Резервні копії | щоночі, зберігаються 12 днів |
| SSH | `dz621943.ftp.tools`, логін `dz621943`, ключів ще немає |

DNS міняти не треба: домен уже дивиться на цей хостинг.

## Підготовка (один раз)

1. **SSH-ключ.** На своєму комп'ютері:

   ```bash
   ssh-keygen -t ed25519 -N '' -C 'github-deploy' -f ~/.ssh/resurskabel_deploy
   ssh-keyscan dz621943.ftp.tools > ~/.ssh/resurskabel_known_hosts
   ```

   Вміст `resurskabel_deploy.pub` → панель хостингу → **SSH-доступ → Підключення за ключами → Додати**. Файл без `.pub` — секретний: лише в GitHub Secrets.

2. **GitHub → Settings → Secrets and variables → Actions.**

   | Secrets | Значення |
   | --- | --- |
   | `HOSTING_SSH_KEY` | вміст `~/.ssh/resurskabel_deploy` |
   | `HOSTING_KNOWN_HOSTS` | вміст `~/.ssh/resurskabel_known_hosts` |
   | `HOSTING_HOST` | `dz621943.ftp.tools` |
   | `HOSTING_USER` | `dz621943` |
   | `PUBLIC_FORM_KEY` | те саме, що `FORM_KEY` на Vercel |
   | `PUBLIC_GAS_URL` або `GAS_URL` | уже є (потрібен для CI) |

   | Variables | Значення |
   | --- | --- |
   | `HOSTING_PATH` | `resurskabel.com.ua/www/site` |
   | `HOSTING_STAGING_PATH` | `resurskabel.com.ua/test` |
   | `HOSTING_STAGING_URL` | адреса тестового сайту з кроку 3, з `https://`, без `/` у кінці |

3. **Тестовий сайт.** Панель → Мої сайти → **Додати піддомен** → `test`. У його налаштуваннях увімкнути **«Сервісну адресу»** (`….web.hosting-test.net`): вона працює без змін у DNS. Поле «Кореневий каталог» — порожнє, папка — порожня.

## Перехід

Усі дії — GitHub → **Actions → Хостинг → Run workflow**.

1. ☐ `check` — SSH працює, `rsync` на сервері є.
2. ☐ `staging` — сайт на тестовій адресі, рядок `✓ Викладено`. Відкрити з телефона: головна, прайс, меню, відео, російська версія. Тестова адреса закрита від Google (`noindex`).
3. ☐ Панель → Резервне копіювання → **створити копію сайту й бази** і завантажити її собі.
4. ☐ `production` — файли в `www/site`; домен ще показує старий сайт.
5. ☐ Панель → Налаштування сайту:
   - **Кореневий каталог:** `public` → `site`;
   - **Статичні файли:** прибрати `html` і `htm` (інакше `/price.html` відкривається повз наші правила);
   - **Кешування:** 1 тиждень;
   - Зберегти. **З цієї миті домен показує новий сайт.**
6. ☐ `verify` — усі рядки `✓`, у кінці «Усі сторінки готові до індексації».
7. ☐ [Google](google-indexing.md): Search Console, sitemap, запит на індексацію.
8. ☐ Чек-лист «Після заливки» в [TODO.md](../TODO.md): заявка з фото з телефона, редіректи, GA4.
9. ☐ GitHub → Variables → `HOSTING_AUTODEPLOY` = `1`: далі сайт оновлюється сам після кожного злиття в `main` і щоранку (ціни в HTML). Між оновленнями браузер відвідувача сам бере свіжі ціни з таблиці.
10. ☐ На початку березня перевірити, що SSL-сертифікат продовжився (дійсний до 10.03.2027).

## Відкат

- **Повернути старий сайт:** «Кореневий каталог» `site` → `public`, Зберегти. Якщо `HOSTING_AUTODEPLOY` = `1`, прибрати.
- **Повернути попередню версію нового:** Actions → Хостинг → `rollback`. Після невдалого оновлення це відбувається саме.

Старі файли (`www/app`, `www/public`…) і базу не видаляти щонайменше місяць після переходу.

## Без GitHub, зі свого комп'ютера

```bash
npx vercel env pull .env.local     # бойові PUBLIC_GAS_URL і PUBLIC_FORM_KEY
npm run build:hosting
export HOSTING_HOST=dz621943.ftp.tools HOSTING_USER=dz621943 HOSTING_PATH=resurskabel.com.ua/www/site
npm run deploy:hosting -- check
npm run deploy:hosting -- production
```

> GitHub вимикає щоденний запуск, якщо в публічному репозиторії 60 днів немає змін. Увімкнути знову: Actions → Хостинг → Enable workflow.
