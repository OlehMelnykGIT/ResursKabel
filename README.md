# Сайт «Ресурс Кабель» — resurskabel.com.ua

Новий сайт на **Astro 7 + Tailwind CSS 4**. Збирається у звичайні HTML-файли (папка `dist/`), які працюють на поточному хостингу Ukraine.com.ua (Apache). Окремий сервер чи база даних не потрібні: заявки й ціни живуть у Google Таблиці.

- Дві мови: українська (без префікса, `/price`) і російська (`/ru/price`).
- Усі адреси збігаються зі старим сайтом. Старі адреси, яких більше немає, ведуть на нові через 301-редіректи (`.htaccess` генерує `npm run build:hosting`, `vercel.json` — `npm run gen:vercel`).
- Форма «Оцінити за фото» (2 кроки) надсилає заявки в Google Таблицю й Telegram через Google Apps Script (`apps-script/`).
- Google Analytics і Google-карта вмикаються лише після згоди в банері cookie.

Питання, які треба уточнити у власника, зібрано в [TODO.md](TODO.md).

---

## 1. Запуск на своєму комп'ютері

Потрібен **Node.js 22.23.4 або новіший** (<https://nodejs.org>, версія LTS).

```bash
npm install      # один раз, встановлює залежності
npm run dev      # сайт на http://localhost:4321, зміни видно одразу
```

Службові сторінки (лише локально, у пошук не потрапляють):

- `http://localhost:4321/dev/styleguide`: кольори, шрифти й усі блоки сайту.
- `http://localhost:4321/dev/content`: увесь вміст `content/*.json` (тексти, ціни, FAQ, описи для Google). Зручно для вичитки.

## 2. Як змінити ціни

Ціни редагуються в **Google Таблиці, аркуш «Прайс»** (зручно з телефона), а не в коді. Налаштування таблиці: [apps-script/README.md](apps-script/README.md).

| Колонка | Що вписувати |
| --- | --- |
| Ціна, грн/кг | одна ціна → «500 грн/кг» |
| Від, До | діапазон → «80–200 грн/кг» (лише одна з них → «від 80» / «до 200») |
| Назва (UK) / (RU) | назва позиції (порожня RU-назва → береться українська) |
| Група | зі списку (групи — аркуш «Довідники», slug = URL послуги) |
| Показувати | галочка; без неї позиції на сайті немає |
| На головну | галочка → на головній: перші п'ять — у міні-прайсі, перші три — ще й у першому екрані |
| Примітка (UK) / (RU) | текст замість ціни, якщо ціни немає («Договірна», «За аналізом») |
| Порядок | порядок у межах групи |
| ID | незмінний код позиції (`cable-01`, нові — `p-0001`). Ставить скрипт; **не змінюйте** — за ним сайт оновлює ціни |
| На картці | галочка → ціна цієї позиції на картці послуги на головній («Купуємо: Мідь — від …»). Якщо в групі ніде немає — перша за порядком |

Рядок без ціни, діапазону й примітки або з «Від» більшим за «До» підсвічується рожевим і **на сайт не потрапляє** (список — в аркуші «Журнал»). «Ціни оновлено: …» над таблицею й «Історію цін» скрипт веде сам. Якщо ціни старші за **14 днів**, на сайті біля дати з'являється «Уточнюйте актуальну ціну за телефоном».

Як ціни потрапляють на сайт:

1. **Одразу (до ~5 хв):** браузер відвідувача підтягує прайс з таблиці й, якщо дата новіша, оновлює числа й дату (`src/scripts/prices-live.ts`). Нові позиції так не з'являються.
2. **Перезбірка:** `scripts/sync-prices.ts` перед кожною збіркою записує прайс у `content/prices.json` (з перевіркою). Після правок таблиця сама запускає перезбірку на Vercel через Deploy Hook (через 15 хв після останньої зміни).
3. Таблиця недоступна чи дані зламані → попередження в лозі, збірка з наявного `content/prices.json`. Сайт не ламається.

`npm run sync:prices` — те саме вручну, але з помилкою замість попередження (зручно перевірити таблицю).

Без підключеної таблиці (`PUBLIC_GAS_URL` порожній) ціни можна правити прямо в `content/prices.json` (формат той самий) з датою в `updatedAt`.

Налаштування без коду:

- `content/home.json` — заголовок першого екрана (`heroTitle`), «Вивіз від N кг» (`pickupFromKg`), відео лінії (`videoUrl`).
- `content/reviews.json` — відгуки; блок на головній з'являється від 3 записів.
- `content/metal_prices.json` — сторінки цін на метали (`/tsina-midi`, `/tsina-aliuminiiu`, `/tsina-latuni`, `/tsina-kabeliu`): тексти й перелік позицій прайсу (`tables.match`: `ids` — ID з аркуша «Прайс», або `group` — уся група). Самі ціни й назви — з прайсу; назви в таблиці можна міняти вільно. Нова позиція з'являється сама лише там, де вказано `group` (кабель); для міді, алюмінію й латуні її ID треба дописати в `ids` — про це нагадає лог збірки.
- `content/business.json` — список документів для компаній (сторінка «Для бізнесу»).

Інші тексти теж лежать у `content/`: сторінки (`pages.json`), послуги (`services.json`), прайс (`prices.json`), обладнання (`products.json`), FAQ (`faqs.json`), контакти (`site.json`). Графік роботи — в таблиці, аркуш «Налаштування» (одне місце для сайту й CRM); `schedule.json` — його копія для збірки. Опис сторінки для Google (description), якщо він порожній у цих файлах, береться з `content/seo_descriptions.json`. Заголовок для Google (`<title>`, 35–65 символів) — `content/seo_titles.json`, описи фото (alt) — `content/image_alts.json`.

## 3. Збірка

```bash
npm run build           # перевірена збірка в dist/ (для перегляду й Vercel)
npm run build:hosting   # те саме + dist/.htaccess + перевірка на Apache — для заливки на Ukraine.com.ua
```

`npm run build` по черзі:

1. забирає свіжий прайс з Google Таблиці в `content/prices.json` (`scripts/sync-prices.ts`; без таблиці — працює з наявним файлом);
2. перевіряє типи й дані (`astro check`);
3. збирає сайт у `dist/`;
4. видаляє невикористані оригінали фото (`scripts/prune-assets.ts`);
5. перевіряє, що `vercel.json` збігається зі списком редіректів (`scripts/build-vercel.ts --check`);
6. перевіряє, що кожна адреса старого сайту відкривається або має редірект, внутрішні посилання не биті, а службових сторінок `/dev` у збірці немає (`scripts/check-urls.ts`).

`npm run build:hosting` додатково генерує `dist/.htaccess` (редіректи, кешування, стиснення) і проганяє його на справжньому Apache (`npm run test:apache`, на macOS Apache вбудований).

Якщо будь-який крок падає, збірка вважається невдалою: заливати таку не можна.

Перевірки й тести (повна схема — розділ 8):

| Команда | Що робить |
| --- | --- |
| `npm run check:fast` | `prettier --check` + `eslint` + `astro check` (типи, ~15 с) + `check:videos` + `test:unit` |
| `npm run check` | `check:fast` + `test:gas` + `build` (з `astro check` і `check-urls`), ~40 с |
| `npm run smoke` | живий web app: схема прайсу, статус, час відповіді (лише GET, нічого не пише) |
| `npm run smoke:lead` | одна заявка `smoke:true` з маленьким JPEG; повтор із тим самим `submissionId` → той самий номер |
| `npm run smoke:concurrency` | 6 одночасних SMOKE-заявок з одного випадкового номера: рівно 3 `ok` і 3 `rate`, кожен прийнятий номер є в «Заявках», порожніх рядків не додалося. **Пише** 3 рядки «Спам» і 3 повідомлення в Telegram |
| `npm run verify:live` | спершу `smoke:concurrency` (пише тестові заявки; `npm run verify:live -- --skip-concurrency` — без них), далі розгорнутий сайт (`BASE_URL`, за замовчуванням production): сторінки 200, ціни й дата з таблиці в HTML `/price`, бойова форма, CORS; мобільне меню (тест з e2e на проді) |
| `npm run lighthouse:mobile` | бюджет головної на телефоні: Performance ≥ 90, CLS < 0.05, JS ≤ 25 КБ gzip (розділ 8) |
| `npm run gas:push` | `test:gas` → `clasp push` → нова версія **того самого** розгортання (URL `/exec` не змінюється) → `smoke` |
| `npm run test:e2e` | сайт у браузері з моками Apps Script (Playwright, Google Chrome; сам збирає тестову `dist-e2e/`, див. розділ 8) |
| `npm run test:apache` | `dist/.htaccess` на Apache |

`clasp push` руками не робимо, лише `npm run gas:push`.

## 4. Форма заявок → Google Таблиця + Telegram

Бекенд — Google Apps Script, прив'язаний до таблиці «Ресурс Кабель — CRM» (аркуші «Заявки», «Обладнання», «Прайс», «Дашборд», «Історія цін», «Довідники», «Налаштування», «Журнал»). Він не залежить від хостингу: однаково працює і на Vercel, і на Ukraine.com.ua. PHP не потрібен. Контракт API (що сайт надсилає й отримує) — у [apps-script/README.md](apps-script/README.md#контракт-api).

Повна інструкція з розгортання: [apps-script/README.md](apps-script/README.md). Коротко:

1. Створіть Google Таблицю «Ресурс Кабель — CRM» → **Розширення → Apps Script** → вставте файли `apps-script/*.gs` і `appsscript.json` (або `clasp push`) → запустіть `setup`. Скрипт сам створить усі аркуші, списки, форматування й захист.
2. **Налаштування проєкту → Властивості скрипту:** `TG_TOKEN`, `TG_CHAT_ID`, `FORM_KEY`, `VERCEL_DEPLOY_HOOK`, `TG_BUTTONS` (`true`/`false`), `ENV=prod`; за бажанням `TURNSTILE_SECRET`, `SITE_URL`. Потім `checkConfig` і `installTriggers`.
3. **Розгортання → Нове розгортання → Веб-додаток:** «Виконувати від імені: **мене**», «Доступ: **усі**». Скопіюйте URL `…/exec`.
4. **Vercel → Settings → Environment Variables:** `PUBLIC_GAS_URL` = URL, `PUBLIC_FORM_KEY` = те саме, що `FORM_KEY` (розділ 7). Redeploy. Для збірки на свій хостинг — у `.env.local`.
5. Прайс: меню таблиці **«Ресурс Кабель» → «Імпортувати прайс»** з `apps-script/prices-initial.csv`.
6. Перевірка: `npm run smoke` (GET `prices` і `status` на `PUBLIC_GAS_URL` + схема) і один `npm run smoke:lead`.

- **Секрети** (токен бота, chat_id, ключ Turnstile, Deploy Hook) зберігаються лише у властивостях скрипту (Script Properties). У репозиторії й на сайті їх немає.
- На сайті потрібні лише **URL веб-додатка** (`PUBLIC_GAS_URL`) і спільний ключ форми (`PUBLIC_FORM_KEY`) — Vercel → Environment Variables, локально — `.env.local` за зразком `.env.example`. Обидва видно в HTML; ключ — лише фільтр від випадкових ботів.
- **На Vercel без цих змінних збірка падає** (`scripts/check-env.ts`, перший крок `build:vercel`): на сайті не повинно бути форми, яка мовчки нікуди не шле. Лише в локальному `npm run build` без змінних форма працює в **тестовому режимі** («Тестовий режим» на екрані, дані в консолі браузера).
- Поки триває запит — «Надсилаємо… це може тривати до 30 секунд», кнопка неактивна. Збій сервера чи мережі → повідомлення з кнопками «Подзвонити», Viber і Telegram.
- Заявка з фото — до 8 МБ, тому форма шле **напряму** в Apps Script, без проксі через Vercel Functions (там ліміт тіла запиту 4,5 МБ).
- Форма: крок 1 — що здаєте, фото (до 5, стискаються в браузері до 1600 px), вага, місто, вивіз; крок 2 — телефон, ім'я, приватна особа / компанія, коментар. Без JavaScript видно всі поля одразу, а фото пропонується надіслати в Viber/Telegram.
- Захист від спаму: приховане поле-пастка, ліміт 3 заявки з номера за 10 хвилин, опційно Cloudflare Turnstile (як увімкнути — нижче).
- Події GA4 (лише після згоди на аналітику): `generate_lead`, `form_step_2`, `click_phone`, `click_viber`, `click_telegram`, `click_whatsapp`, `price_search`. UTM-мітки й джерело переходу записуються в заявку.

### Увімкнути Turnstile (захист форми від ботів)

Без ключів форма працює як зараз. Порядок важливий: **спершу ключ на сайті, потім секрет у скрипті**. Якщо секрет уже є, а сайт ще без віджета, усі заявки відхилятимуться.

1. [dash.cloudflare.com](https://dash.cloudflare.com) → увійти або зареєструватися (безкоштовно; домен на Cloudflare переносити не треба) → у меню **Turnstile** → **Add widget**.
2. Назва — `Ресурс Кабель`. **Hostname:** `resurskabel.com.ua` і `resurs-kabel.vercel.app`. **Widget Mode** — `Managed`. → **Create**.
3. Cloudflare покаже два ключі: **Site Key** (публічний) і **Secret Key** (нікому не надсилати, у репозиторій не додавати).
4. **Site Key:** Vercel → Settings → Environment Variables → `PUBLIC_TURNSTILE_SITEKEY` (Production, Preview, Development) → Deployments → останній → **Redeploy**. Відкрийте форму: на другому кроці над кнопкою «Надіслати» має бути віджет Cloudflare.
5. **Secret Key:** Apps Script → Налаштування проєкту → Властивості скрипту → `TURNSTILE_SECRET`. Діє одразу, без нового розгортання.
6. Перевірка: надішліть заявку з сайту з телефона — вона має з'явитися в Telegram і таблиці. `npm run smoke:lead` і `smoke:concurrency` після цього відхилятимуться (`key`): вони не мають токена. На час перевірок приберіть `TURNSTILE_SECRET`.

Вимкнути: **спершу** прибрати `TURNSTILE_SECRET`, потім `PUBLIC_TURNSTILE_SITEKEY` + Redeploy.

Тести:

```bash
npm run test:gas    # логіка Apps Script з моками Google API (node:test)
npm run smoke       # живий web app: ?action=prices і ?action=status + перевірка схеми
npm run smoke:lead  # одна тестова заявка «🧪 SMOKE» (статус «Спам», дашборд не рахує)
npm run test:e2e    # форма в браузері (Playwright, потрібен встановлений Google Chrome)
```

## 5. Заливка на хостинг

> ⚠️ Заливку робить людина вручну, **після перевірки** нової версії. Скрипти в репозиторії нічого на хостинг не відправляють. Робочий сайт до цього моменту не змінюється.

1. **Бекап.** У панелі Ukraine.com.ua зробіть резервну копію сайту resurskabel.com.ua (файли й база) і переконайтеся, що вона з'явилася у списку.
2. **`.env`:** вкажіть бойові `PUBLIC_GAS_URL` і `PUBLIC_FORM_KEY` (без URL форма на сайті буде в тестовому режимі, без ключа таблиця відхилятиме заявки).
3. **Збірка.** `npm run build:hosting` має закінчитися рядками «✓ Усі адреси на місці» і «✓ Apache: усі перевірки пройдено».
4. **Підключення по SFTP** (FileZilla, Cyberduck, Transmit тощо):
   - хост: `dz621943.ftp.tools`
   - логін і пароль: з панелі хостингу (у репозиторії їх немає)
   - папка сайту: `~/resurskabel.com.ua/www/`
5. **Очистіть `www/` від старого сайту** (після бекапу!). Старі `index.php` і `.htaccess` інакше перебиватимуть нові файли.
6. **Залийте весь вміст `dist/`** у `www/`. Увімкніть у клієнті показ прихованих файлів: `.htaccess` має теж потрапити на сервер.
7. **Перевірте на живому сайті** — чек-лист «Після заливки» в [TODO.md](TODO.md).

Ціни на хостингу: HTML оновлюється лише після нової заливки, але браузер відвідувача сам підтягує свіжі ціни з таблиці (до ~5 хв). Deploy Hook перезбирає лише Vercel.

**Якщо сайт зациклився на редіректах** (браузер пише «забагато переадресацій»), хостинг віддає HTTPS у незвичний спосіб. Закоментуйте блок «Без www, лише https» на початку `.htaccess` (поставте `#` на початку рядків) і напишіть розробнику.

**Відкат:** відновіть бекап із кроку 1 у панелі хостингу.

## 6. Структура проєкту

```text
content/            дані старого сайту (JSON) — редагувати тут
assets/legacy/      фото й логотип зі старого сайту
src/
  content.config.ts схеми даних (перевірка під час збірки)
  pages/            маршрути (uk у корені, ru у pages/ru) — тонкі обгортки
  views/            сторінки, спільні для обох мов
  components/       блоки дизайну
  layouts/Base.astro  <head>, SEO, хедер, футер, банер cookie
  i18n/             інтерфейсні тексти uk/ru
  lib/              ціни, SEO, Schema.org, обробка старого HTML
  styles/           токени дизайну (tokens.css) і базові стилі
  assets/fonts/     шрифти Unbounded і Onest (по одному файлу на вагу)
  scripts/          клієнтські скрипти: форма, аналітика
public/
  robots.txt
scripts/            збірка .htaccess і vercel.json, перевірки URL, оптимізація
apps-script/        бекенд форми й цін (Google Apps Script)
tests/              e2e (Playwright) і тести Apps Script
```

Шрифти зібрано скриптом `scripts/fonts/subset-fonts.py`: латиниця й кирилиця в одному файлі на вагу, для швидкості. Перезапускати його треба, лише якщо змінюєте набір шрифтів.

Оригінальне ТЗ: [PROMPT.md](PROMPT.md). Початковий опис пакета даних є в першому коміті git.

## 7. Vercel (https://resurs-kabel.vercel.app)

Vercel — тимчасовий показ і бойовий стенд форми. Робочий сайт resurskabel.com.ua він не чіпає. **Середовище одне:** одна таблиця, один web app, однакові змінні для Production, Preview і Development.

- Збірка: `npm run build:vercel` = `check-env` → `sync-prices` → `astro build`. У лозі збірки шукайте два рядки: список змінних (лише «задано / —», без значень) і `Ціни: з таблиці (N позицій, оновлено …)` або `Ціни: ЗАПАСНИЙ файл (причина)`.
- `vercel.json` генерується з того самого списку редіректів, що й `.htaccess` (`npm run gen:vercel`; `npm run build` перевіряє, що файл актуальний).
- **CSP** (`scripts/csp.ts`) — спільна для Vercel і `.htaccess`, поки `Report-Only`: браузер пише порушення в консоль, нічого не блокує. Inline-скрипти дозволені за хешем, хеші рахуються з `dist/`. Після зміни скрипта в компоненті: `npm run build:fast` → `npm run gen:vercel` → закомітити `vercel.json`. Новий сторонній сервіс (відео, чат, карта) — додати його адресу в `scripts/csp.ts`.
- Усі сторінки мають `X-Robots-Tag: noindex`: домен поки на старому хостингу, а тариф Hobby — некомерційний. Перемикач для майбутнього — `TODO.md` → «Після MVP».

**Що задає людина (один раз):**

1. **Змінні:** Vercel → Project → Settings → Environment Variables → для **Production, Preview і Development** однаково:
   - `PUBLIC_GAS_URL` — URL web app `…/exec` (Apps Script → Розгорнути → Керувати розгортаннями);
   - `PUBLIC_FORM_KEY` — те саме значення, що `FORM_KEY` у Script Properties;
   - `PUBLIC_TURNSTILE_SITEKEY` — лише якщо ввімкнено Turnstile.

   Можна й без префікса — `GAS_URL`, `FORM_KEY`, `TURNSTILE_SITEKEY`, `FORM_DISABLED` (якщо Vercel не пропускає `PUBLIC_*`): збірка сама копіює їх у `PUBLIC_*` (`scripts/lib/env-aliases.mjs`), у лозі `check-env` буде «задано (з GAS_URL)». Потім Deployments → останній → Redeploy.
2. **Локально:** `npx vercel login` → `npx vercel link` → `npx vercel env pull .env.local`. Файли `.env*` (крім `.env.example`) — у `.gitignore`.
3. **Deploy Hook:** Vercel → Settings → Git → Deploy Hooks → назва `sheet`, гілка `main` → Create → скопіюйте URL → Apps Script → Налаштування проєкту → Властивості скрипту → `VERCEL_DEPLOY_HOOK`. Перевірка: меню таблиці «Ресурс Кабель» → «Перевірити налаштування» (`checkConfig()`), рядок Deploy Hook має бути ✅.
4. **GitHub Secrets** (для CI): GitHub → Settings → Secrets and variables → Actions → New repository secret → `GAS_URL` (або `PUBLIC_GAS_URL`) = URL web app.
5. **Захист `main`:** GitHub → Settings → Branches → Add branch ruleset (або «Add rule») → `main` → «Require a pull request before merging» + «Require status checks to pass» → `check + e2e` і `smoke (живий Apps Script, лише GET)` → Save. (Не ввімкнено — це робить власник репозиторію.)

## 8. Як ми перевіряємо зміни

```text
 зміна ──► pre-commit ──► pre-push ──────────────► CI (GitHub) ──► main ──► Vercel ──► verify:live
           ~10 с          ~1 хв                    ~5 хв                   деплой     вручну, чек-лист
           prettier,      npm run check            check + e2e (моки)                 (розділ 9)
           eslint на      + npm run smoke          + smoke (Secrets)
           змінених,      (живий GAS, лише GET)
           test:unit

 зміна apps-script/*.gs ──► npm run gas:push  (test:gas → clasp push → нова версія того самого розгортання → smoke)
                            └► змінилась логіка заявок? ──► npm run smoke:lead && npm run smoke:concurrency
```

| Рівень | Хто запускає | Що робити, коли червоне |
| --- | --- | --- |
| **pre-commit** (`simple-git-hooks` + `lint-staged`) | git сам, при `git commit` | спершу `scripts/check-staged-names.sh`: копії Finder/iCloud (« 2.» у назві) і назви в NFD («й» як «и» + знак) — прибрати дубль або перейменувати в NFC (команда — у повідомленні); далі prettier і `eslint --fix` уже виправили, що могли; решту — руками, `git add`, ще раз commit |
| **pre-push** (`scripts/pre-push.sh`) | git сам, при `git push` | `check` червоний → виправити (лог показує крок). `smoke` червоний → відкрити `<PUBLIC_GAS_URL>?action=prices` у браузері, Apps Script → «Виконання». Таблиця лежить не через вас → `SKIP_SMOKE=1 git push` (попередження в терміналі й у `.git/skip-smoke.log`) і `npm run smoke` пізніше |
| **CI** (`.github/workflows/ci.yml`, push і PR у `main`) | GitHub | Actions → червоний job → лог; e2e — артефакт `playwright-results`. `smoke` без секрету `PUBLIC_GAS_URL` падає з підказкою |
| **verify:live** | людина, після деплою | розділ 9; не той прайс у HTML → чекати перезбірку (~17 хв) або Redeploy; інше → Відкат (розділ 10) |
| **gas:push** | розробник, замість `clasp push` | падає до `clasp push` → нічого не змінилось. Після `deploy` червоний `smoke` → Відкат Apps Script (розділ 10) |

Хуки ставляться самі під час `npm install` (скрипт `prepare`). Перевстановити: `npx simple-git-hooks`.

**e2e локально:** просто `npm run test:e2e`. Playwright сам збирає сайт у `dist-e2e/` з `PLAYWRIGHT=1` — порожні `PUBLIC_GAS_URL`/`PUBLIC_FORM_KEY` (тестовий режим форми, моки Apps Script), що б не лежало в `.env.local`. Бойова `dist/` не перетирається. `npm run check` ганяє з e2e тести мобільного меню, відео й карти (`test:e2e:check`), повний набір — у CI.

**Відео** (`content/videos.json` + `public/video/`): `npm run check:videos` (входить у `check:fast`) звіряє маніфест із файлами — обидві мови, файл і постер існують, loop ≤ 3 МБ, reel ≤ 6 МБ, постер ≤ 300 КБ, немає сиріт, `hasAudio: false` → у mp4 справді немає аудіо, `+faststart`. Замінити відео: новий файл з **новим** ім'ям (`-02`, а не перезапис `-01` — кеш на рік, `immutable`), оновити `src`/`poster` у маніфесті, старий файл видалити. Вантажаться відео й постери лише поруч з екраном (`src/scripts/video.ts`).

**Карта України** (`/contacts`; скрипт після збою пробує завантажитись ще раз через 2 с, далі картки міст працюють без нього): міста — `content/cities.json` (база першою, далі за населенням; підписи — перші 10; `active: false` ховає місто; `phone` — окремий номер міста). Після зміни міст: `npm run build:map` (потрібна мережа один раз — Natural Earth, кеш у `.cache/map/`) і закомітити `src/assets/ukraine-map.svg` та `src/data/cities.projected.json`. Скрипт падає, якщо Крим поза контуром або місто поза кордоном; `tests/unit/ukraine-map.test.ts` перевіряє те саме без мережі. На карті — лише державний кордон, міста й маршрут від бази.

**Бюджет головної на телефоні:** `npm run lighthouse:mobile` (Lighthouse через `npx`, mobile, симуляція 4G): Performance ≥ 90, CLS < 0.05, JS свого домену ≤ 25 КБ gzip, жодного `.mp4` при завантаженні. За замовчуванням — production; `BASE_URL=…`, `LH_PATH=/ru`. У CI — job `lighthouse` лише з попередженням (оцінка «плаває» між запусками; перед висновком — 2–3 запуски).

`gas:push` бере ID розгортання з `GAS_DEPLOYMENT_ID`, `"deploymentId"` у `apps-script/.clasp.json` або з `PUBLIC_GAS_URL` і відмовляється працювати, якщо вони різні.

## 9. Після підключення (один раз, на бойовому)

```bash
npm run smoke && npm run smoke:lead
BASE_URL=https://resurs-kabel.vercel.app npm run verify:live
```

1. [ ] **Заявка з телефона з 2–3 фото** через сайт → рядок у «Заявки», папка з фото на Drive, повідомлення в групі з альбомом, «✋ Беру» заповнює «Відповідальний». Потім поставте статус «Спам».
2. [ ] **Ціна з телефона:** змінити ціну в «Прайсі» → запис в «Історії цін» → нова ціна на сайті без перезбірки (до 5 хв, оновіть сторінку) → новий деплой на Vercel через ~17 хв (Deployments) → нова ціна в HTML `/price` (`npm run verify:live`).
3. [ ] **GA4:** прийняти cookies → надіслати заявку → подія `generate_lead` у Admin → DebugView.
4. [ ] **Apps Script → «Виконання»:** без помилок. Через 2–3 дні — сумарний час тригерів за добу (квота безкоштовного акаунта ~90 хв/добу).

## 10. Відкат

- **Сайт:** Vercel → Deployments → попередній робочий → ⋯ → **Promote to Production**.
- **Apps Script:** Розгорнути → Керувати розгортаннями → ✏️ → Версія: попередня → Розгорнути (URL `/exec` не змінюється). Код у редакторі потім вирівняти: `git checkout <коміт> -- apps-script && npm run gas:push`.
- **Вимкнути заявки:** Vercel → Environment Variables → додати `PUBLIC_FORM_DISABLED=1` (у трьох середовищах) → Redeploy. Замість форми — «Заявки через сайт тимчасово не приймаються» з кнопками «Подзвонити», Viber, Telegram; `check-env` тоді не вимагає `PUBLIC_GAS_URL`. Увімкнути назад — прибрати змінну й Redeploy. (Просто прибрати `PUBLIC_GAS_URL` не вийде: збірка впаде — так задумано.)
