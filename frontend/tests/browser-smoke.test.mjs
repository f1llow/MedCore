import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { createServer } from "vite";

const frontend = fileURLToPath(new URL("../", import.meta.url));

test("Patients, medical records, consultations, statistics, and logout", { timeout: 90000 }, async (t) => {
  const api = new URL(process.env.MEDCORE_TEST_API_ORIGIN);
  assert.equal(api.hostname, "127.0.0.1");
  assert.notEqual(api.port, "8000", "Use the API started by tests.run_browser_smoke");

  const credentials = { email: `medcore-${randomUUID()}@example.com`, password: randomUUID() };
  const registration = await fetch(new URL("/auth/register", api), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(credentials),
  });
  assert.equal(registration.status, 201);

  const vite = await createServer({
    root: frontend,
    define: { "import.meta.env.VITE_API_URL": JSON.stringify("/api") },
    server: {
      host: "127.0.0.1",
      strictPort: true,
      proxy: {
        "/api": { target: api.origin, ws: true, rewrite: (path) => path.replace(/^\/api/, "") },
      },
    },
  });
  t.after(() => vite.close());
  await vite.listen(0);
  const localAddress = vite.resolvedUrls.local[0];

  const browser = await chromium.launch({ channel: process.env.MEDCORE_BROWSER_CHANNEL || "chrome" });
  t.after(() => browser.close());
  const context = await browser.newContext({
    viewport: { width: 1100, height: 900 },
    timezoneId: "America/New_York",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(7500);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await t.test("signs in and preserves patient edits after a reload", async () => {
    await page.goto(localAddress);
    await page.getByRole("textbox", { name: "Email" }).fill(credentials.email);
    await page.getByLabel("Пароль").fill("invalid-password");
    await page.getByRole("button", { name: "Войти", exact: true }).click();
    await page.getByRole("alert").getByText("Неверный email или пароль").waitFor();
    await page.getByLabel("Пароль").fill(credentials.password);
    await page.getByRole("button", { name: "Войти", exact: true }).click();

    const nav = page.getByRole("navigation", { name: "Разделы MedCore" });
    await nav.getByRole("link", { name: "Пациенты" }).click();
    await page.getByRole("button", { name: "Добавить пациента" }).click();
    const patients = page.getByRole("region", { name: "Пациенты" });
    const form = patients.locator("form");
    await form.getByLabel("ФИО").fill("Тестовый Альфа");
    await form.getByLabel("Дата рождения").fill("2000-05-15");
    await form.getByRole("button", { name: "Сохранить", exact: true }).click();
    await patients.getByText("Пациент добавлен.").waitFor();

    const alpha = patients.getByRole("row").filter({ hasText: "Тестовый Альфа" });
    await alpha.getByRole("button", { name: "Изменить" }).click();
    await form.getByLabel("ФИО").fill("Тестовая Бета");
    await form.getByLabel("Пол").selectOption("female");
    await form.getByRole("button", { name: "Сохранить", exact: true }).click();
    await patients.getByText("Изменения сохранены.").waitFor();
    await page.reload();
    const beta = patients.getByRole("row").filter({ hasText: "Тестовая Бета" });
    await beta.getByText("15.05.2000", { exact: true }).waitFor();
    await beta.getByRole("cell", { name: "Женский", exact: true }).waitFor();

    const search = patients.getByRole("searchbox", { name: "Поиск по ФИО" });
    await search.fill("несуществующий пациент");
    await patients.getByText("Пациенты не найдены.", { exact: true }).waitFor();
    await search.fill("  БЕТА  ");
    await beta.waitFor();
  });

  await t.test("saves a medical record and a linked consultation", async () => {
    await page.getByRole("link", { name: "Медзаписи" }).click();
    await page.getByRole("heading", { name: "Медицинские записи" }).waitFor();
    await page.getByRole("button", { name: "Добавить медзапись" }).click();
    const record = page.getByRole("form", { name: "Новая медзапись" });
    await record.getByLabel("Название").fill("Синтетическая запись");
    await record.getByLabel("Тип записи").fill("Тест");
    await record.getByLabel("Описание").fill("Данные созданы браузерным тестом.");
    await record.getByRole("button", { name: "Сохранить медзапись" }).click();
    await page.getByText("Медзапись добавлена.", { exact: true }).waitFor();

    await page.reload();
    await page.getByText("Синтетическая запись", { exact: true }).click();
    await page.getByText("Данные созданы браузерным тестом.", { exact: true }).waitFor();
    await page.getByRole("link", { name: "Новая ИИ-консультация" }).click();
    const consultation = page.getByRole("region", { name: "Новая ИИ-консультация" });
    const patientOption = consultation.getByRole("option", { name: /Тестовая Бета/ });
    await patientOption.waitFor({ state: "attached" });
    const patientId = await patientOption.getAttribute("value");
    assert.ok(patientId);
    assert.equal(await consultation.getByRole("combobox", { name: "Пациент" }).inputValue(), patientId);
    await consultation.getByRole("textbox", { name: "Симптомы" }).fill("Синтетический запрос тестового аккаунта.");
    await consultation.getByRole("button", { name: "Получить ИИ-анализ" }).click();
    await consultation.getByText("Консультация сохранена в истории.", { exact: true }).waitFor();
    const result = consultation.getByRole("region", { name: "Результат консультации" });
    assert.equal(await result.locator("dt").count(), 6);

    await page.reload();
    const history = page.getByRole("region", { name: "История консультаций" });
    await history.locator("summary").click();
    await history.getByText(`Пациент №${patientId}`, { exact: true }).waitFor();
    await history.getByText("Синтетический запрос тестового аккаунта.", { exact: true }).waitFor();
  });

  await t.test("shows the patient timeline and books a visit", async () => {
    const nav = page.getByRole("navigation", { name: "Разделы MedCore" });
    await nav.getByRole("link", { name: "Пациенты" }).click();
    await page.getByRole("link", { name: "Тестовая Бета", exact: true }).click();
    const timeline = page.getByRole("region", { name: "Карточка пациента" });
    await timeline.getByText("Синтетическая запись", { exact: true }).waitFor();
    const filter = timeline.getByLabel("Тип события");
    await filter.selectOption("consultation");
    await timeline.locator("summary").getByText("ИИ-консультация", { exact: true }).waitFor();
    assert.equal(await timeline.getByText("Синтетическая запись", { exact: true }).count(), 0);

    await page.getByRole("link", { name: "Записать на приём", exact: true }).click();
    const calendar = page.getByRole("region", { name: "Недельный календарь" });
    const monday = calendar.locator(".calendar-day").first();
    await monday.getByRole("button", { name: "Записать на приём" }).click();
    const visit = calendar.getByRole("form", { name: "Новый приём" });
    await visit.getByLabel("Примечание").fill("Демонстрационный приём");
    await visit.getByRole("button", { name: "Сохранить приём" }).click();
    await monday.getByText("Демонстрационный приём", { exact: true }).waitFor();

    await monday.getByRole("button", { name: "Записать на приём" }).click();
    await visit.getByRole("button", { name: "Сохранить приём" }).click();
    await visit.getByRole("alert").getByText("На это время уже назначен приём.", { exact: true }).waitFor();
    await visit.getByRole("button", { name: "Отмена" }).click();
    const tuesday = calendar.locator(".calendar-day").nth(1);
    await monday.locator(".calendar-entry").dragTo(tuesday);
    await calendar.getByRole("form", { name: "Редактирование приёма" }).getByRole("button", { name: "Сохранить приём" }).click();
    await tuesday.getByRole("link", { name: "Тестовая Бета", exact: true }).click();
    await timeline.getByLabel("Тип события").selectOption("appointment");
    await timeline.locator("summary").getByText("Приём", { exact: true }).waitFor();
  });

  await t.test("reads live statistics and signs out across tabs", async () => {
    const nav = page.getByRole("navigation", { name: "Разделы MedCore" });
    await nav.getByRole("link", { name: "Статистика" }).click();
    await page.getByRole("button", { name: "Тёмная тема" }).click();
    await page.reload();
    await page.getByRole("button", { name: "Светлая тема" }).click();
    await page.getByRole("button", { name: "Напоминания" }).click();
    await page.getByRole("heading", { name: "Ближайшие приёмы" }).waitFor();
    await page.keyboard.press("Escape");
    const overview = page.getByRole("region", { name: "Приёмы по дням" });
    await overview.getByRole("button", { name: /приёмов 1$/ }).click();
    await overview.getByRole("link", { name: /Тестовая Бета/ }).waitFor();
    const stats = page.getByRole("region", { name: "Сводка" });
    for (const label of ["Пациенты", "ИИ-консультации", "Медицинские записи"]) {
      await stats.locator(".stat-card").filter({ hasText: label }).getByText("1", { exact: true }).waitFor();
    }

    await page.setViewportSize({ width: 320, height: 900 });
    await nav.getByRole("link", { name: "Пациенты" }).click();
    await page.getByRole("row").filter({ hasText: "Тестовая Бета" }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);

    const otherTab = await context.newPage();
    await otherTab.goto(localAddress + "#/settings");
    await otherTab.getByRole("region", { name: "Профиль" }).getByText(credentials.email, { exact: true }).waitFor();
    await page.getByRole("button", { name: "Выйти", exact: true }).click();
    await page.getByRole("button", { name: "Войти", exact: true }).waitFor();
    await otherTab.getByRole("button", { name: "Войти", exact: true }).waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem("access_token")), null);
    assert.deepEqual(errors, []);
  });

  await t.test("a clinic receptionist books a visit and only the assigned doctor records its outcome", async () => {
    const manager = await browser.newPage();
    const receptionist = await browser.newPage();
    const doctor = await browser.newPage();
    for (const tab of [manager, receptionist, doctor]) tab.setDefaultTimeout(7500);

    const openClinic = async (tab) => tab.getByRole("link", { name: "Клиника", exact: true }).click();
    const signUp = async (tab, email, name) => {
      await tab.goto(localAddress);
      await tab.getByRole("button", { name: "Создать аккаунт" }).click();
      await tab.getByRole("textbox", { name: "Имя", exact: true }).fill(name);
      await tab.getByRole("textbox", { name: "Email", exact: true }).fill(email);
      await tab.getByLabel("Пароль").fill(randomUUID());
      await tab.getByRole("button", { name: "Зарегистрироваться" }).click();
      await openClinic(tab);
    };
    const receptionistMail = `reception-${randomUUID()}@example.com`;
    const doctorMail = `doctor-${randomUUID()}@example.com`;

    await manager.goto(localAddress);
    await manager.getByRole("textbox", { name: "Email" }).fill(credentials.email);
    await manager.getByLabel("Пароль").fill(credentials.password);
    await manager.getByRole("button", { name: "Войти", exact: true }).click();
    await openClinic(manager);
    await manager.getByText("Создать клинику", { exact: true }).click();
    const creation = manager.getByRole("form", { name: "Создание клиники" });
    await creation.getByLabel("Название клиники").fill("Учебная клиника");
    await creation.getByRole("button", { name: "Создать рабочее пространство" }).click();
    await manager.getByText("Клиника создана.").waitFor();
    await manager.getByText("Пригласить сотрудника", { exact: true }).click();

    const invite = manager.getByRole("form", { name: "Приглашение сотрудника" });
    const code = manager.getByRole("textbox", { name: "Код для сотрудника" });
    async function issueCode(email, role) {
      await invite.getByLabel("Email сотрудника").fill(email);
      await invite.getByRole("combobox", { name: "Роль сотрудника" }).selectOption(role);
      await invite.getByRole("button", { name: "Создать код" }).click();
      await code.waitFor();
      return code.inputValue();
    }
    const doctorCode = await issueCode(doctorMail, "doctor");
    const receptionistCode = await issueCode(receptionistMail, "receptionist");
    assert.notEqual(doctorCode, receptionistCode);

    async function accept(tab, token) {
      await tab.getByText("Принять приглашение", { exact: true }).click();
      const join = tab.getByRole("form", { name: "Вход в клинику по коду" });
      await join.getByLabel("Код приглашения").fill(token);
      await join.getByRole("button", { name: "Войти в клинику" }).click();
      await tab.getByText("Приглашение принято.").waitFor();
    }
    await signUp(doctor, doctorMail, "Демо врач");
    await accept(doctor, doctorCode);
    await doctor.getByRole("heading", { name: "Мои приёмы" }).waitFor();
    await signUp(receptionist, receptionistMail, "Демо регистратор");
    await accept(receptionist, receptionistCode);

    await receptionist.getByText(/^Регистратура ·/).click();
    const registry = receptionist.getByRole("form", { name: "Добавить пациента клиники" });
    await registry.getByLabel("ФИО пациента").fill("Синтетический пациент клиники");
    await registry.getByLabel("Дата рождения").fill("2000-02-01");
    await registry.getByRole("button", { name: "Добавить в регистратуру" }).click();
    await receptionist.getByText("Регистратура · 1", { exact: true }).click();
    const rosterSearch = receptionist.getByRole("searchbox", { name: "Поиск в регистратуре" });
    await rosterSearch.fill("Другой пациент");
    await receptionist.getByText("Пациенты не найдены.", { exact: true }).waitFor();
    await rosterSearch.fill(" СИНТЕТИЧЕСКИЙ ");
    const patientMail = "patient-" + randomUUID() + "@example.com";
    await receptionist.getByText("Доступ к кабинету пациента").click();
    await receptionist.getByLabel("Email пациента").fill(patientMail);
    await receptionist.getByRole("button", { name: "Выдать код на сутки" }).click();
    const patientCode = await receptionist.getByLabel("Код для пациента").inputValue();
    await receptionist.getByRole("link", { name: "Синтетический пациент клиники", exact: true }).click();
    const receptionistCard = receptionist.getByRole("region", { name: "Карта пациента клиники" });
    await receptionistCard.getByRole("heading", { name: "Синтетический пациент клиники" }).waitFor();
    await receptionist.getByRole("link", { name: "К расписанию клиники" }).click();
    await receptionist.getByRole("button", { name: "Записать в клинику" }).click();
    const booking = receptionist.getByRole("form", { name: "Запись в клинику" });
    await booking.getByRole("button", { name: "Сохранить запись" }).click();
    await receptionist.getByText("Приём сохранён.").waitFor();
    await receptionist.getByRole("heading", { name: "Синтетический пациент клиники" }).waitFor();

    const patient = await browser.newPage({ viewport: { width: 375, height: 860 } });
    patient.setDefaultTimeout(7500);
    await signUp(patient, patientMail, "Пациент");
    await patient.getByRole("link", { name: "Кабинет пациента" }).click();
    await patient.getByLabel("Код пациента").fill(patientCode);
    await patient.getByRole("button", { name: "Подключить карту" }).click();
    await patient.getByRole("heading", { name: /Запланирован/ }).waitFor();
    await doctor.getByRole("button", { name: "Внести итог без очереди" }).waitFor();
    await receptionist.getByRole("button", { name: "Пациент пришёл" }).click();
    await patient.getByRole("heading", { name: "Вы в очереди" }).waitFor();
    await doctor.getByText("Ожидают · 1").waitFor();
    await doctor.getByRole("button", { name: "Открыть очередь" }).click();
    await doctor.getByRole("button", { name: "Начать приём" }).click();
    await receptionist.getByText("На приёме", { exact: true }).waitFor();
    await patient.getByRole("heading", { name: "Приём начался" }).waitFor();
    await doctor.getByRole("button", { name: "К расписанию недели" }).click();
    await doctor.getByRole("button", { name: "Завершить приём" }).click();
    const completion = doctor.getByRole("form", { name: "Завершение приёма" });
    const privateOutcome = "Синтетический итог врача";
    await completion.getByRole("textbox", { name: "Итог визита" }).fill(privateOutcome);
    const report = completion.getByLabel("Заключение для пациента");
    await report.fill("Исходный текст");
    await completion.getByRole("button", { name: "Отредактировать заключение с ИИ" }).click();
    await completion.getByRole("region", { name: "Черновик ИИ" }).waitFor();
    assert.equal(await report.inputValue(), "Исходный текст");
    await completion.getByRole("button", { name: "Применить черновик" }).click();
    assert.equal(await report.inputValue(), "Открытое заключение");
    await completion.getByRole("button", { name: "Завершить визит" }).click();
    await doctor.getByText(privateOutcome, { exact: true }).waitFor();
    await doctor.getByRole("link", { name: "Синтетический пациент клиники", exact: true }).click();
    const doctorCard = doctor.getByRole("region", { name: "Карта пациента клиники" });
    await doctorCard.getByText("Документы пациента").click();
    const sample = await browser.newPage();
    await sample.setContent('<p>Учебный документ</p><p style="break-before:page">Кабинет 307</p>');
    const pdf = await sample.pdf();
    await sample.close();
    await doctorCard.locator('input[type="file"]').setInputFiles({ name: "Визит.pdf", mimeType: "application/pdf", buffer: pdf });
    await doctorCard.getByRole("button", { name: "Загрузить документ" }).click();
    await doctorCard.getByRole("region", { name: "Текст документа" }).getByText("Учебный документ").waitFor();
    await doctorCard.getByText("Итог визита", { exact: true }).click();
    await doctorCard.getByText(privateOutcome, { exact: true }).waitFor();
    await doctorCard.getByRole("combobox", { name: "Статус визита" }).selectOption("scheduled");
    await doctorCard.getByText("Визитов по этому фильтру пока нет.").waitFor();
    await receptionist.getByText("Завершён", { exact: true }).waitFor();
    assert.equal(await receptionist.getByText(privateOutcome, { exact: true }).count(), 0);
    await receptionist.getByRole("link", { name: "Синтетический пациент клиники", exact: true }).click();
    await receptionistCard.getByText("Завершён", { exact: true }).waitFor();
    assert.equal(await receptionistCard.getByText("Итог визита", { exact: true }).count(), 0);
    await manager.getByRole("region", { name: "Загрузка врачей" }).getByText(/Завершено: 1/).waitFor();
    assert.equal(await manager.getByText(privateOutcome, { exact: true }).count(), 0);

    await manager.getByText("Услуги и счета", { exact: true }).click();
    await manager.getByLabel("Название услуги").fill("Осмотр");
    await manager.getByLabel("Цена в рублях").fill("1250,50");
    await manager.getByRole("button", { name: "Сохранить цену" }).click();
    await manager.getByText("Цена сохранена.").waitFor();
    await receptionist.getByRole("link", { name: "К расписанию клиники" }).click();
    await receptionist.getByText("Услуги и счета", { exact: true }).click();
    await receptionist.getByRole("combobox", { name: "Услуга", exact: true }).selectOption({ index: 1 });
    receptionist.once("dialog", dialog => dialog.accept());
    await receptionist.getByRole("button", { name: "Выставить счёт" }).click();
    receptionist.once("dialog", dialog => dialog.accept());
    await receptionist.getByRole("button", { name: "Отметить оплату" }).click();
    await receptionist.getByText("Оплата учтена.").waitFor();
    await manager.getByRole("button", { name: "Обновить счета" }).click();
    await manager.getByText(/^Оплачен ·/).waitFor();

    await manager.getByText("Журнал действий сотрудников", { exact: true }).click();
    await manager.getByText(/^Завершение приёма №/).waitFor();
    assert.equal(await manager.getByText(privateOutcome, { exact: true }).count(), 0);

    await patient.getByText(/Счёт №.*Осмотр.*Оплачен/).waitFor();
    await patient.getByText("Открытое заключение").waitFor();
    assert.equal(await patient.getByText(privateOutcome).count(), 0);
    assert.equal(await patient.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await patient.getByText("Документы пациента").click();
    await patient.getByLabel("Поиск по документам").fill("кабинет");
    await patient.getByRole("button", { name: "Найти", exact: true }).click();
    await patient.getByRole("button", { name: "Визит.pdf · Стр. 2" }).click();
    const preview = patient.getByRole("region", { name: "Текст документа" });
    await preview.getByText("Кабинет 307").waitFor();
    await preview.getByRole("button", { name: "Закрыть" }).click();
    const chat = patient.getByRole("region", { name: "Чат по документам" });
    await chat.getByLabel("Вопрос по документам").fill("Какой кабинет указан?");
    await chat.getByRole("button", { name: "Задать вопрос" }).click();
    await chat.getByText("Кабинет 307 [1].", { exact: true }).waitFor();
    await patient.reload();
    await patient.getByText("Документы пациента").click();
    await chat.getByRole("button", { name: "[1] Визит.pdf · Стр. 2" }).click();
    await preview.getByText("Кабинет 307").waitFor();
    patient.once("dialog", dialog => dialog.accept());
    await chat.getByRole("button", { name: "Очистить чат" }).click();
    await chat.getByRole("button", { name: "Очистить чат" }).waitFor({ state: "detached" });
    assert.equal(await patient.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await patient.getByLabel("Свободное время").selectOption({ index: 1 });
    await patient.getByRole("button", { name: "Записаться" }).click();
    await patient.getByText("Вы записаны на приём.").waitFor();
    await patient.getByRole("button", { name: "Перенести" }).click();
    await patient.getByLabel("Свободное время").selectOption({ index: 1 });
    await patient.getByRole("button", { name: "Подтвердить перенос" }).click();
    await patient.getByText("Приём перенесён.").waitFor();
    patient.once("dialog", dialog => dialog.accept());
    await patient.getByRole("button", { name: "Отменить запись" }).click();
    await patient.getByText("Запись отменена.").waitFor();

    const network = manager.getByText("Филиалы и сводка по сети", { exact: true });
    await network.click();
    await manager.getByRole("button", { name: "Добавить филиал" }).click();
    await manager.getByLabel("Название филиала").fill("Северный");
    await manager.getByLabel("Адрес филиала").fill("Улица Мира, 1");
    await manager.getByRole("button", { name: "Сохранить филиал" }).click();
    await manager.getByText("Филиал создан.").waitFor();
    const north = manager.getByRole("article", { name: "Северный" });
    await north.getByText("Сотрудники · 1").waitFor();
    await north.getByRole("button", { name: "Изменить" }).click();
    await manager.getByLabel("Адрес филиала").fill("Улица Мира, 2");
    await manager.getByRole("button", { name: "Сохранить филиал" }).click();
    await north.getByText("Улица Мира, 2").waitFor();
    const search = manager.getByLabel("Поиск по филиалам и сотрудникам");
    await search.fill("Мира");
    assert.equal(await manager.locator(".network-card").count(), 1);
    await north.getByRole("button", { name: "Открыть" }).click();
    await manager.getByText("Улица Мира, 2", { exact: true }).waitFor();
    await manager.getByText("Регистратура · 0", { exact: true }).waitFor();
    await manager.getByText("Врачей в клинике: 0").waitFor();
    assert.equal(await receptionist.getByText("Филиалы и сводка по сети").count(), 0);
  });
});
