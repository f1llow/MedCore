# MedCore

[![Проверки GitHub Actions](https://github.com/f1llow/MedCore/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/f1llow/MedCore/actions/workflows/ci.yml)

Я начал MedCore с личного кабинета, где можно вести список пациентов, хранить медзаписи и смотреть историю ИИ-консультаций. Потом добавил календарь приёмов и общий кабинет для небольшой клиники.

Интерфейс написан на React и TypeScript. На сервере используются FastAPI, PostgreSQL, SQLAlchemy и Alembic. За анализ отвечает локальная Ollama, за уведомления в Telegram — n8n.

[Попробовать демо](https://f1llow.github.io/MedCore/) · [Видео (1:02)](docs/demo/medcore-demo.mp4) · [Как запустить](#первый-запуск-в-powershell) · [Тесты](#проверки)

![Раздел пациентов MedCore с пятью демонстрационными записями](docs/screenshots/patients.png)

В демо можно открыть карту пациента, добавить медзапись или записать на приём. Все примеры вымышленные. Изменения остаются в браузере, а исходные данные можно восстановить через «Настройки». Ответ ИИ в демо заранее подготовлен для примера.

[Скриншот медзаписей](docs/screenshots/medical-records.png) · [Скриншот консультации](docs/screenshots/consultation.png)

## Как работает клиника

В разделе «Клиника» у команды одна регистратура и расписание, а данные каждой клиники хранятся отдельно. Для этого раздела понадобится локальный сервер с PostgreSQL. [Скриншот кабинета руководителя](docs/screenshots/clinic.png)

| Роль | Возможности |
| --- | --- |
| Руководитель | Создаёт клинику, приглашает врача или регистратора, работает с регистратурой и расписанием, смотрит число приёмов по врачам за неделю |
| Регистратор | Добавляет пациентов клиники, записывает их к врачу, переносит и отменяет запланированные визиты |
| Врач | Видит свои приёмы и сохраняет итог завершённого визита. Итог доступен назначенному врачу |

Создайте клинику в своём аккаунте и выдайте сотруднику код приглашения на его email. Сотрудник регистрируется с этим адресом и вводит код в разделе «Клиника». Код действует три дня и срабатывает один раз. Чтобы увидеть нового врача, обновите список в регистратуре.

Карта пациента открывается по имени в расписании или регистратуре. В ней есть дата рождения и история приёмов с фильтром по статусу. Врач видит свои записи и сохранённые итоги. Регистратор и руководитель видят расписание пациента в своей клинике.

## Кабинет пациента

После обновления проекта примените миграции командой `python -m alembic upgrade head`. В регистратуре раскройте «Доступ к кабинету пациента» под именем пациента. Укажите email его аккаунта и передайте код лично. Код действует сутки, повторная выдача заменяет предыдущий код. Пациент вводит его в разделе «Кабинет пациента».

Для самостоятельной записи доступны получасовые интервалы по будням с 09:00 до 18:00 МСК на ближайшие 14 дней. Бронирование сразу попадает в расписание клиники. Пациент может отменить будущую запись или перенести получасовой визит. При завершении приёма врач отдельно заполняет личный итог и заключение для пациента. Заключение можно распечатать или сохранить в PDF через окно печати.

На главной странице график показывает приёмы из личного календаря по дням недели. В разделе «Приёмы» перетащите запись на другой день, проверьте время и сохраните изменения.

## Что было важно в реализации

- **Доступ к данным.** API берёт пользователя из JWT и проверяет владельца записи или членство в клинике. Регистратор видит расписание, а итог визита может прочитать только назначенный врач. [Проверка токена](app/core/dependencies.py) · [Доступ к клинике](app/core/clinic_access.py) · [Тесты](tests/test_api.py)
- **Две записи на одно время.** Проверка свободного слота и запись идут в одной транзакции. При двух одновременных запросах на одного врача сохраняется только один приём. [Код расписания](app/api/clinic_schedule.py)
- **Уведомления.** Консультация сначала сохраняется в PostgreSQL, потом n8n получает её ID. Если webhook не отвечает, консультация всё равно остаётся в истории. В тесте это проверяется на тайм-ауте. [Код консультаций](app/api/agent.py) · [Тесты](tests/test_api.py)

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

Swagger открыт по адресу [127.0.0.1:8000/docs](http://127.0.0.1:8000/docs). Для первого входа нажмите «Создать аккаунт» в интерфейсе и укажите email и пароль длиной от восьми символов. Зарегистрироваться также можно через `POST /auth/register` в Swagger.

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

Тест сам запускает FastAPI и Vite, создаёт временную схему PostgreSQL и использует установленный Chrome. Он проверяет личный кабинет и сценарий клиники от приглашения сотрудника до завершения приёма. Для Edge укажите `$env:MEDCORE_BROWSER_CHANNEL = "msedge"`. Вместо ответа Ollama используется тестовый пример, уведомления отключены.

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
