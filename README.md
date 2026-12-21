# Moon Launcher Website

Отдельный репозиторий официального сайта Moon Launcher.

- `public/` — страницы сайта, оформление, аккаунт, админ-панель и каталог.
- `functions/` — серверный API сайта и Moon Account.
- `migrations/` — миграции базы данных.
- `site-overlay/` — исходные обновления серверных маршрутов, каталога и ассетов.
- Android-приложение и APK-релизы находятся в [NaLunedeveloper/Moon-Launcher](https://github.com/NaLunedeveloper/Moon-Launcher).

Веб-исходники отделены от Android-проекта. Код API в этой копии пока сохраняет прежнюю реализацию Cloudflare Pages Functions с D1/R2; перед публикацией на Layero серверные функции и хранилище нужно адаптировать к поддерживаемому Layero runtime.
