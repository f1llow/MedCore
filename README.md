# MedCore

[![GitHub Actions CI](https://github.com/f1llow/MedCore/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/f1llow/MedCore/actions/workflows/ci.yml)

Локальный прототип медицинского кабинета. В одном интерфейсе можно найти пациента, открыть его медзаписи, запустить ИИ-консультацию и вернуться к результату в истории. Сводка показывает реальные данные текущего аккаунта.

**Стек:** React, TypeScript, FastAPI, PostgreSQL, SQLAlchemy, Alembic, Ollama и n8n.

[Открыть интерактивное демо](https://f1llow.github.io/MedCore/) · [Видео (1:02)](docs/demo/medcore-demo.mp4) · [Запуск](#первый-запуск-в-powershell) · [Проверки](#проверки)

![Раздел пациентов MedCore с пятью демонстрационными записями](docs/screenshots/patients.png)

Также можно посмотреть [медзаписи пациента](docs/screenshots/medical-records.png) и [результат ИИ-консультации](docs/screenshots/consultation.png). Данные и ответ модели на скриншотах синтетические.

В карточке пациента медзаписи, консультации и приёмы собраны в одной хронологии с фильтром по типу события. В недельном календаре можно записать пациента, перенести время и изменить статус визита. API проверяет пересечения в расписании одного аккаунта и сохраняет запись только при свободном времени.

В публичном демо используются синтетические данные и пример ответа ИИ. Изменения хранятся в текущем браузере. В «Настройках» можно восстановить исходные демоданные. Демо собирается командой `npm --prefix frontend run build:demo` и публикуется через [GitHub Pages](.github/workflows/pages.yml).

## Как устроен проект

- **Доступ к данным.** FastAPI проверяет JWT и ограничивает запросы к пациентам, медзаписям, консультациям и статистике текущим аккаунтом. Связи в PostgreSQL защищают медзаписи и консультации при удалении пациента.
- **Локальный ИИ.** FastAPI передаёт симптомы модели `qwen2.5:3b` через Ollama, проверяет ответ и сохраняет консультацию. Пациенты, медзаписи и статистика доступны при выключенной модели.
- **Уведомления.** После сохранения консультации API передаёт в n8n её ID. Workflow отправляет в Telegram сообщение с этим ID.
- **Проверки.** Интеграционные тесты работают с PostgreSQL и реальными миграциями. Браузерный сценарий проверяет путь от входа и добавления пациента до результата консультации и выхода из аккаунта.

## Два инженерных решения

**Изоляция данных аккаунтов.** Идентификатор пользователя берётся из проверенного JWT. Запрос пациента ограничен `user_id`, а запрос медзаписи проверяет владельца через связанного пациента. Даже если другой аккаунт знает ID записи, API возвращает `404`. Тесты проверяют чтение, удаление и счётчики для двух пользователей. [Проверка токена](app/core/dependencies.py) · [Пациенты](app/services/patient_service.py) · [Медзаписи](app/services/medical_record_service.py) · [Тесты API](tests/test_api.py)

**Сохранение перед отправкой уведомления.** API сначала фиксирует консультацию в PostgreSQL, затем отправляет webhook с её ID. Если n8n недоступен или отвечает дольше пяти секунд, консультация остаётся в истории. Повторная доставка уведомления автоматически не ставится в очередь. Тест проверяет, что запись уже видна в БД на момент вызова webhook и что тайм-аут не отменяет сохранение. [Эндпоинт консультации](app/api/agent.py) · [Тесты API](tests/test_api.py)

## Требования

- Python 3.14 и PostgreSQL. Для резервного копирования нужны клиентские утилиты PostgreSQL.
- Node.js 26 и npm. Сборка проверена на Node.js 26.13.1 и npm 11.20.0.
- Ollama с моделью `qwen2.5:3b` для локального анализа симптомов.
- n8n и настроенный workflow нужны только для уведомлений.

## Первый запуск в PowerShell

Все команды для Python выполняются из корня проекта. Если локальная база уже настроена, сохраните текущий `.env` и переходите к установке зависимостей.

### PostgreSQL и настройки

Для новой базы выполните в `psql` от имени администратора PostgreSQL:

```sql
CREATE ROLE medcore_local LOGIN;
\password medcore_local
CREATE DATABASE medcore OWNER medcore_local;
```

Создайте настройки из шаблона, если `.env` ещё отсутствует:

```powershell
if (-not (Test-Path -LiteralPath .env)) {
    Copy-Item -LiteralPath .env.example -Destination .env
}
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

Укажите в `.env` реальный пароль PostgreSQL в `DATABASE_URL` и подставьте вывод последней команды в `SECRET_KEY`. Специальные символы в пароле внутри URL нужно закодировать. Alembic использует тот же `DATABASE_URL`, что и API.

### API

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Swagger открыт по адресу [127.0.0.1:8000/docs](http://127.0.0.1:8000/docs). Для первого входа создайте пользователя через `POST /auth/register` в Swagger. Укажите email и пароль длиной от восьми символов, затем войдите под этим пользователем в интерфейсе.

### Интерфейс

Во втором терминале, из корня проекта:

```powershell
Set-Location frontend
npm ci
npm run dev -- --host 127.0.0.1 --strictPort
```

Откройте [127.0.0.1:5173](http://127.0.0.1:5173). Клиент по умолчанию обращается к API на порту 8000.

### Ollama и уведомления

Для ИИ-консультаций установите модель и запустите Ollama, если она ещё не работает:

```powershell
ollama pull qwen2.5:3b
ollama serve
```

MedCore вызывает модель на локальном порту 11434. Сервис сохраняет консультацию после проверки ответа модели.

Для уведомлений задайте в `.env` одновременно `N8N_WEBHOOK_URL` и `N8N_WEBHOOK_SECRET`, затем перезапустите API. Локальный workflow `MedCore — Test Automation` использует production webhook `http://127.0.0.1:5678/webhook/medcore-new-consultation`. Он принимает POST с заголовком `X-MedCore-Webhook-Secret` и телом `{"consultation_id": 123}`.

Workflow пропускает положительные целые ID и передаёт узлу Telegram текст `Новая консультация MedCore. ID: 123`. Credentials и получатель настраиваются в n8n. Если webhook недоступен, консультация остаётся в истории.

#### Перенос уведомлений в другую установку n8n

1. Импортируйте [шаблон MedCore](infra/n8n/medcore-telegram.json) через **Import from File**. Шаблон проверен в n8n 2.49.6 и импортируется неопубликованным. При импорте в n8n, где webhook MedCore уже опубликован, выберите свободный путь в узле **Webhook**. [Импорт workflow](https://docs.n8n.io/build/manage-workflows/export-and-import.md)
2. В узле **Webhook** выберите **Header Auth**. Имя заголовка — `X-MedCore-Webhook-Secret`, значение должно совпадать с `N8N_WEBHOOK_SECRET` в `.env`. [Настройка Header Auth](https://docs.n8n.io/integrations/builtin/credentials/webhook)
3. В узле **Send Telegram message** подключите Telegram credential и заполните **Chat ID**. [Настройка Telegram credential](https://docs.n8n.io/integrations/builtin/credentials/telegram)
4. Опубликуйте workflow, скопируйте **Production URL** в `N8N_WEBHOOK_URL` и перезапустите API. [Настройка production webhook](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.webhook)

В шаблоне отключено сохранение данных выполнений n8n. Это ограничивает хранение входящего запроса и его заголовков в истории workflow.

## Проверки

GitHub Actions запускает интеграционные тесты с PostgreSQL, ESLint и сборку при обновлении `main` и в pull request. [Конфигурация CI](.github/workflows/ci.yml)

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
npm --prefix frontend run lint
npm --prefix frontend run build
```

Тесты API создают уникальную схему в настроенной БД, применяют к ней миграции и удаляют её после завершения. Роли PostgreSQL нужно право создавать схемы. Для отдельной тестовой БД задайте переменную окружения `MEDCORE_TEST_DATABASE_URL` перед запуском. Тесты подменяют Ollama и webhook, поэтому их можно запускать без n8n и Telegram.

### Сквозной тест в браузере

После установки Python-зависимостей из `requirements-dev.txt` и зависимостей фронтенда через `npm ci` запустите из корня проекта:

```powershell
.\.venv\Scripts\python.exe -m tests.run_browser_smoke
```

Тест использует установленный Chrome. Для Microsoft Edge задайте `$env:MEDCORE_BROWSER_CHANNEL = "msedge"` перед запуском. Тест сам запускает FastAPI и Vite на свободных локальных портах. Он проверяет вход, создание и редактирование пациента, поиск, медзаписи, ИИ-консультацию, статистику и выход из аккаунта во второй вкладке. Для него используется временная схема PostgreSQL и синтетический ответ модели, а отправка уведомлений отключена.

## Резервная копия перед миграцией существующей базы

Подставьте имя роли, имя базы и порт из своей настройки. `pg_dump` может запросить пароль интерактивно.

```powershell
if (-not (Test-Path -LiteralPath backups)) {
    New-Item -ItemType Directory -Path backups | Out-Null
}
$medcoreBackup = Join-Path backups ("medcore-" + (Get-Date -Format "yyyyMMdd-HHmmss") + ".dump")
pg_dump --host=127.0.0.1 --port=5432 --username=medcore_local --dbname=medcore --format=custom --file=$medcoreBackup
if ($LASTEXITCODE -ne 0) { throw "Резервная копия не создана" }
pg_restore --list $medcoreBackup
if ($LASTEXITCODE -ne 0) { throw "Резервная копия не читается" }
```

После проверки копии выполните `alembic upgrade head` командой из раздела запуска API. Дампы содержат данные пациентов. Храните их локально в защищённом месте.
