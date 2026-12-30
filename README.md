# Новогодняя викторина (веб-версия)

Сайт без своего сервера: статические страницы в `docs/` (GitHub Pages) и Firebase Realtime Database (тариф Spark).

- `tv/` — экран телевизора; он же считает время и очки, поэтому вкладка должна оставаться открытой.
- `host/` — пульт ведущего, редактор вопросов, история результатов.
- `play/` — игроки (до 20).

## Настройка
1. Firebase: Realtime Database; правила из `database.rules.json`; в данных `config/pin` = пароль ведущего (не короче 10 знаков).
2. Authentication → включить Anonymous.
3. Настройки веб-приложения (с `databaseURL`) вставить в `client/public/config.js` и `docs/config.js`.
4. GitHub → Settings → Pages → Deploy from a branch → `main`, папка `/docs`.

## Разработка
`npm install`, `npm run build`, `npm test` (правила проверяются симулятором targaryen, не настоящим Firebase).
