import base64
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from threading import Barrier
from unittest.mock import patch
from uuid import uuid4

import pyotp
import requests
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.agents.response_validator import REQUIRED_SECTIONS
from app.core.config import settings
from app.core.security import create_access_token
from app.main import app
from app.models import AIConsultation, ClinicInvitation, MedicalRecord
from tests.database_fixture import isolated_api_database


class ApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.test_engine = cls.enterClassContext(isolated_api_database())
        cls.client = cls.enterClassContext(TestClient(app))

    def account(self):
        credentials = {
            "email": f"medcore-{uuid4().hex}@example.com",
            "password": uuid4().hex,
        }
        response = self.client.post("/auth/register", json=credentials)
        self.assertEqual(response.status_code, 201)
        login = self.client.post("/auth/login", json=credentials)
        self.assertEqual(login.status_code, 200)
        return credentials, {"Authorization": f"Bearer {login.json()['access_token']}"}

    def patient(self, headers, name="Тестовый пациент"):
        response = self.client.post("/patients/", headers=headers, json={"full_name": name})
        self.assertEqual(response.status_code, 201)
        return response.json()["id"]

    def test_authentication(self):
        self.assertEqual(self.client.get("/health").status_code, 200)
        self.assertEqual(self.client.get("/auth/me").status_code, 401)
        credentials, headers = self.account()
        invalid = self.client.post("/auth/login", json={**credentials, "password": "invalid-password"})
        self.assertEqual(invalid.status_code, 401)
        self.assertEqual(self.client.get("/auth/me", headers=headers).json()["email"], credentials["email"])
        token = create_access_token("not-a-user-id")
        self.assertEqual(
            self.client.get("/auth/me", headers={"Authorization": f"Bearer {token}"}).status_code, 401
        )

    def test_second_factor_and_recovery(self):
        credentials, headers = self.account()
        setup = "/auth/two-factor/setup"
        change = "/auth/two-factor/change"
        password = {"password": credentials["password"]}
        self.assertEqual(self.client.post(setup, headers=headers, json={"password": "wrong"}).status_code, 403)
        data = self.client.post(setup, headers=headers, json=password).json()
        self.assertIn(b"<svg", base64.b64decode(data["qr"]))
        otp = pyotp.TOTP(data["secret"])
        now = datetime.now(UTC)
        fields = {**password, "ticket": data["ticket"], "code": otp.at(now)}
        with patch("app.core.two_factor.datetime") as clock:
            clock.now.return_value = now
            enabled = self.client.post(change, headers=headers, json=fields)
            self.assertEqual(enabled.status_code, 200)
            self.assertEqual(self.client.get("/auth/me", headers=headers).status_code, 401)
            self.assertEqual(self.client.post("/auth/login", json=credentials).status_code, 403)
            replay = self.client.post("/auth/login", json={**credentials, "code": fields["code"]})
            self.assertEqual(replay.status_code, 403)
            for _ in range(4):
                invalid = self.client.post("/auth/login", json={**credentials, "code": "invalid"})
                self.assertEqual(invalid.status_code, 403)
            blocked = self.client.post("/auth/login", json={**credentials, "code": data["recovery"]})
            self.assertEqual(blocked.status_code, 429)
            later = now + timedelta(seconds=90)
            clock.now.return_value = later
            login = self.client.post("/auth/login", json={**credentials, "code": otp.at(later)})
        self.assertEqual(login.status_code, 200)
        active = {"Authorization": "Bearer " + login.json()["access_token"]}
        self.assertTrue(self.client.get("/auth/me", headers=active).json()["two_factor"])
        recovery = self.client.post("/auth/login", json={**credentials, "code": data["recovery"]})
        self.assertEqual(recovery.status_code, 200)
        self.assertEqual(self.client.get("/auth/me", headers=active).status_code, 401)
        restored = {"Authorization": "Bearer " + recovery.json()["access_token"]}
        self.assertFalse(self.client.get("/auth/me", headers=restored).json()["two_factor"])
        self.assertEqual(self.client.post(change, headers=restored, json=fields).status_code, 409)

    def test_patient_records_and_statistics_are_account_scoped(self):
        _, owner = self.account()
        _, other = self.account()
        patient_id = self.patient(owner)
        self.patient(other, "Другой пациент")
        self.patient(other, "Второй пациент")
        patient_url = f"/patients/{patient_id}"
        records_url = f"{patient_url}/records/"
        updated = self.client.put(patient_url, headers=owner, json={
            "full_name": "Обновлённое имя",
            "birth_date": "2000-05-15",
            "gender": "female",
        })
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(self.client.get(patient_url, headers=owner).json()["birth_date"], "2000-05-15")
        self.assertEqual(self.client.get(patient_url, headers=other).status_code, 404)
        self.assertEqual(self.client.get(records_url, headers=other).status_code, 404)
        self.assertEqual(self.client.delete(patient_url, headers=other).status_code, 404)
        self.assertEqual(self.client.post(records_url, headers=owner, json={
            "record_type": "test", "title": " ",
        }).status_code, 422)
        created = self.client.post(records_url, headers=owner, json={
            "record_type": "Осмотр", "title": " Тестовая запись ",
        })
        self.assertEqual(created.status_code, 201)
        self.assertEqual(created.json()["title"], "Тестовая запись")
        record_url = records_url + str(created.json()["id"])
        self.assertEqual(self.client.put(record_url, headers=owner, json={
            "record_type": "Осмотр", "title": "Новое название",
        }).status_code, 200)
        self.assertEqual(self.client.get(record_url, headers=owner).json()["title"], "Новое название")
        self.assertEqual(self.client.get(record_url, headers=other).status_code, 404)
        self.assertEqual(self.client.delete(patient_url, headers=owner).status_code, 409)
        self.assertEqual(self.client.get("/statistics/summary", headers=owner).json(), {
            "patients": 1, "medical_records": 1, "ai_consultations": 0,
        })
        self.assertEqual(self.client.get("/statistics/summary", headers=other).json(), {
            "patients": 2, "medical_records": 0, "ai_consultations": 0,
        })
        self.assertEqual(self.client.delete(record_url, headers=owner).status_code, 204)
        self.assertEqual(self.client.delete(patient_url, headers=owner).status_code, 204)
        self.assertEqual(self.client.get("/patients/", headers=owner).json(), [])

    def test_consultation_lifecycle_and_notification(self):
        _, owner = self.account()
        _, other = self.account()
        patient_id = self.patient(owner)
        payload = {"patient_id": patient_id, "symptoms": "Синтетическое описание для теста."}
        self.assertEqual(self.client.post("/agent/analyze", headers=other, json=payload).status_code, 404)
        self.assertEqual(self.client.post("/agent/analyze", headers=owner, json={"symptoms": "abc"}).status_code, 422)

        with patch("app.agents.medical_agent.call_ollama", side_effect=requests.ConnectionError):
            failure = self.client.post("/agent/analyze", headers=owner, json=payload)
        self.assertEqual(failure.status_code, 502)
        self.assertEqual(self.client.get("/agent/history", headers=owner).json()["total"], 0)

        analysis = "\n".join(f"{title}\nСинтетический ответ для проверки MedCore." for title in REQUIRED_SECTIONS)
        sent = []

        def webhook(url, *, json, headers, timeout):
            self.assertEqual(url, "http://example.test/medcore")
            self.assertEqual(headers, {"X-MedCore-Webhook-Secret": "test-webhook-secret"})
            self.assertEqual(set(json), {"consultation_id"})
            self.assertEqual(timeout, 5)
            with Session(self.test_engine) as session:
                row = session.get(AIConsultation, json["consultation_id"])
                self.assertIsNotNone(row)
                self.assertEqual(row.patient_id, patient_id)
                sent.append(row.id)
            raise requests.Timeout

        with (
            patch("app.agents.medical_agent.call_ollama", return_value=analysis),
            patch.object(settings, "N8N_WEBHOOK_URL", "http://example.test/medcore"),
            patch.object(settings, "N8N_WEBHOOK_SECRET", "test-webhook-secret"),
            patch.object(settings, "REDIS_URL", None),
            patch("app.notifications.requests.post", side_effect=webhook),
        ):
            response = self.client.post("/agent/analyze", headers=owner, json=payload)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"analysis": analysis})
        history_url = f"/agent/patients/{patient_id}/history"
        history = self.client.get(history_url, headers=owner).json()
        self.assertEqual(history["total"], 1)
        consultation_id = history["consultations"][0]["id"]
        self.assertEqual(sent, [consultation_id])
        from app.notifications import notify_consultation

        with (
            patch.object(settings, "REDIS_URL", "redis://localhost"),
            patch.object(settings, "N8N_WEBHOOK_URL", "http://example.test/medcore"),
            patch.object(settings, "N8N_WEBHOOK_SECRET", "test-webhook-secret"),
            patch("app.notifications.deliver.delay") as enqueue,
        ):
            notify_consultation(consultation_id)
            enqueue.assert_called_once_with(consultation_id)
        self.assertEqual(self.client.get(history_url, headers=other).status_code, 404)
        self.assertEqual(self.client.get("/agent/history", headers=other).json()["total"], 0)
        self.assertEqual(self.client.get("/statistics/summary", headers=owner).json()["ai_consultations"], 1)

        with (
            patch("app.agents.medical_agent.call_ollama", return_value=analysis),
            patch.object(settings, "N8N_WEBHOOK_URL", None),
            patch("app.api.agent.requests.post") as webhook_off,
        ):
            unlinked = self.client.post("/agent/analyze", headers=owner, json={"symptoms": payload["symptoms"]})
        self.assertEqual(unlinked.status_code, 200)
        webhook_off.assert_not_called()
        all_consultations = self.client.get("/agent/history", headers=owner).json()
        self.assertEqual(all_consultations["total"], 2)
        self.assertIsNone(all_consultations["consultations"][0]["patient_id"])

        delete_url = f"/agent/history/{consultation_id}"
        self.assertEqual(self.client.delete(delete_url, headers=other).status_code, 404)
        deletion = self.client.delete(delete_url, headers=owner)
        self.assertEqual(deletion.status_code, 200)
        self.assertEqual(deletion.json()["consultation_id"], consultation_id)
        self.assertEqual(self.client.get(history_url, headers=owner).json()["total"], 0)

    def test_calendar_rejects_concurrent_bookings_and_scopes_timeline(self):
        _, owner = self.account()
        _, other = self.account()
        patient = self.patient(owner)
        other_patient = self.patient(other)
        path = "/appointments/"
        slot = {
            "patient_id": patient,
            "starts_at": "2031-02-05T09:00:00+03:00",
            "ends_at": "2031-02-05T09:30:00+03:00",
            "status": "scheduled",
        }
        barrier = Barrier(2, timeout=5)

        def reserve():
            barrier.wait()
            return self.client.post(path, headers=owner, json=slot)

        with ThreadPoolExecutor(max_workers=2) as workers:
            responses = list(workers.map(lambda _: reserve(), range(2)))
        self.assertEqual(sorted(response.status_code for response in responses), [201, 409])
        appointment = next(response.json() for response in responses if response.status_code == 201)
        self.assertEqual(self.client.post(path, headers=other, json=slot).status_code, 404)
        self.assertEqual(self.client.post(path, headers=other, json={**slot, "patient_id": other_patient}).status_code, 201)
        self.assertEqual(self.client.post(path, headers=owner, json={**slot, "starts_at": "2031-02-05T09:00:00"}).status_code, 422)
        self.assertEqual(self.client.post(path, headers=owner, json={**slot,
            "starts_at": "2031-02-05T09:30:00+03:00", "ends_at": "2031-02-05T10:00:00+03:00",
        }).status_code, 201)
        self.assertEqual(self.client.put(f"{path}{appointment['id']}", headers=other, json={**slot, "patient_id": other_patient}).status_code, 404)
        self.assertEqual(self.client.put(f"{path}{appointment['id']}", headers=owner, json={**slot, "status": "cancelled"}).status_code, 200)
        self.assertEqual(self.client.post(path, headers=owner, json=slot).status_code, 201)
        params = {"start": "2031-02-05T06:25:00Z", "end": "2031-02-05T06:40:00Z"}
        self.assertEqual(len(self.client.get(path, headers=owner, params=params).json()), 3)
        self.assertEqual(len(self.client.get(path, headers=other, params=params).json()), 1)

        record = self.client.post(f"/patients/{patient}/records/", headers=owner, json={"title": "Осмотр", "record_type": "Тест"})
        self.assertEqual(record.status_code, 201)
        account_id = self.client.get("/auth/me", headers=owner).json()["id"]
        with Session(self.test_engine) as session:
            session.get(MedicalRecord, record.json()["id"]).created_at = datetime(2031, 2, 1, tzinfo=UTC)
            session.add(AIConsultation(
                user_id=account_id, patient_id=patient, symptoms="Тест", analysis="Синтетический ответ",
                created_at=datetime(2031, 2, 2, tzinfo=UTC),
            ))
            session.commit()
        timeline = f"/patients/{patient}/timeline"
        self.assertEqual(self.client.get(timeline, headers=other).status_code, 404)
        all_events = self.client.get(timeline, headers=owner).json()
        self.assertEqual(all_events["total"], 5)
        self.assertEqual([entry["kind"] for entry in all_events["events"]],
                         ["appointment", "appointment", "appointment", "consultation", "record"])
        record_events = self.client.get(timeline, headers=owner, params={"kind": "record"}).json()
        self.assertEqual([event["title"] for event in record_events["events"]], ["Осмотр"])
        page = self.client.get(timeline, headers=owner, params={"offset": 3, "limit": 1}).json()
        self.assertEqual(page["total"], 5)
        self.assertEqual(page["events"][0]["detail"], "Синтетический ответ")

    def test_branch_access_and_shared_doctor_schedule(self):
        _, manager = self.account()
        credentials, doctor = self.account()
        root, foreign = [self.client.post("/clinics/", headers=manager, json={"name": name}).json()["id"]
                         for name in ("Основная", "Другая сеть")]
        url = f"/clinics/{root}/branches"
        data = {"name": "Север", "address": "Улица Мира, 1"}
        created = self.client.post(url, headers=manager, json=data)
        self.assertEqual(created.status_code, 201)
        branch = created.json()["id"]
        self.assertEqual(self.client.post(url, headers=manager, json=data).status_code, 409)
        renamed = {**data, "name": "Северная"}
        self.assertEqual(self.client.put(f"{url}/{foreign}", headers=manager, json=renamed).status_code, 404)
        self.assertEqual(self.client.put(f"{url}/{branch}", headers=manager, json=renamed).status_code, 200)
        doctor_id = self.client.get("/auth/me", headers=doctor).json()["id"]
        params = {"start": "2031-02-05T06:00:00Z", "end": "2031-02-05T07:00:00Z"}
        requests_by_clinic = []
        for location in (root, branch):
            path = f"/clinics/{location}"
            self.assertEqual(self.client.get(path + "/queue", headers=doctor).status_code, 404)
            token = self.client.post(path + "/invitations", headers=manager, json={
                "role": "doctor", "email": credentials["email"],
            }).json()["token"]
            self.assertEqual(self.client.post("/clinics/join", headers=doctor, json={"token": token}).status_code, 200)
            self.assertEqual(self.client.get(path + "/branches", params=params, headers=doctor).status_code, 403)
            self.assertEqual(self.client.post(path + "/branches", headers=doctor, json=data).status_code, 403)
            self.assertEqual(self.client.get(path + "/patients", headers=manager).json(), [])
            patient = self.client.post(path + "/patients", headers=manager, json={"full_name": "Тестовый пациент"})
            requests_by_clinic.append((path + "/visits", {
                "doctor_id": doctor_id, "patient_id": patient.json()["id"],
                "starts_at": params["start"], "ends_at": params["end"],
            }))

        barrier = Barrier(2, timeout=5)

        def reserve(item):
            barrier.wait()
            return self.client.post(item[0], headers=manager, json=item[1]).status_code

        with ThreadPoolExecutor(max_workers=2) as workers:
            self.assertEqual(sorted(workers.map(reserve, requests_by_clinic)), [201, 409])
        report = self.client.get(f"/clinics/{branch}/branches", headers=manager, params=params).json()
        self.assertEqual(report["root_id"], root)
        self.assertEqual([row["name"] for row in report["branches"]], ["Основная", "Северная"])
        self.assertEqual(sum(row["scheduled"] for row in report["branches"]), 1)
        self.assertNotIn("Тестовый пациент", str(report))

    def test_clinic_invites_schedule_and_role_boundaries(self):
        _, manager = self.account()
        receptionist_credentials, receptionist = self.account()
        doctor_credentials, doctor = self.account()
        second_credentials, second_doctor = self.account()
        patient_account, outside = self.account()
        created = self.client.post("/clinics/", headers=manager, json={"name": "Тестовая клиника"})
        self.assertEqual(created.status_code, 201)
        self.assertEqual(created.json()["role"], "manager")
        clinic_id = created.json()["id"]
        base = f"/clinics/{clinic_id}"

        for credentials, headers, role in (
            (receptionist_credentials, receptionist, "receptionist"),
            (doctor_credentials, doctor, "doctor"),
            (second_credentials, second_doctor, "doctor"),
        ):
            invitation = self.client.post(f"{base}/invitations", headers=manager, json={
                "email": credentials["email"], "role": role,
            })
            self.assertEqual(invitation.status_code, 201)
            token = invitation.json()["token"]
            with Session(self.test_engine) as session:
                self.assertIsNone(session.get(ClinicInvitation, token))
            self.assertEqual(self.client.post("/clinics/join", headers=outside, json={"token": token}).status_code, 404)
            accepted = self.client.post("/clinics/join", headers=headers, json={"token": token})
            self.assertEqual(accepted.status_code, 200)
            self.assertEqual(accepted.json()["role"], role)
            self.assertEqual(self.client.post("/clinics/join", headers=headers, json={"token": token}).status_code, 404)

        self.assertEqual(self.client.get("/clinics/", headers=outside).json(), [])
        self.assertEqual(self.client.get(f"{base}/patients", headers=doctor).status_code, 403)
        self.assertEqual(self.client.post(f"{base}/invitations", headers=receptionist, json={
            "email": doctor_credentials["email"], "role": "doctor",
        }).status_code, 403)
        registry = self.client.post(f"{base}/patients", headers=receptionist, json={
            "full_name": "Пациент клиники", "birth_date": "2000-02-01",
        })
        self.assertEqual(registry.status_code, 201)
        patient_id = registry.json()["id"]
        doctor_id = self.client.get("/auth/me", headers=doctor).json()["id"]
        second_id = self.client.get("/auth/me", headers=second_doctor).json()["id"]
        self.assertEqual({row["id"] for row in self.client.get(f"{base}/doctors", headers=receptionist).json()}, {doctor_id, second_id})
        appt = {
            "doctor_id": doctor_id, "patient_id": patient_id,
            "starts_at": "2031-02-05T09:00:00+03:00", "ends_at": "2031-02-05T09:30:00+03:00",
        }
        visits_url = f"{base}/visits"
        self.assertEqual(self.client.post(visits_url, headers=doctor, json=appt).status_code, 403)
        barrier = Barrier(2, timeout=5)

        def reserve():
            barrier.wait()
            return self.client.post(visits_url, headers=receptionist, json=appt)

        with ThreadPoolExecutor(max_workers=2) as workers:
            responses = list(workers.map(lambda _: reserve(), range(2)))
        self.assertEqual(sorted(response.status_code for response in responses), [201, 409])
        visit_id = next(response.json()["id"] for response in responses if response.status_code == 201)
        second = self.client.post(visits_url, headers=receptionist, json={**appt, "doctor_id": second_id})
        self.assertEqual(second.status_code, 201)
        second_visit_id = second.json()["id"]
        second_clinic = self.client.post("/clinics/", headers=manager, json={"name": "Другая клиника"}).json()["id"]
        foreign = self.client.post(f"/clinics/{second_clinic}/patients", headers=manager, json={"full_name": "Чужой пациент"})
        self.assertEqual(foreign.status_code, 201)
        self.assertEqual(self.client.post(visits_url, headers=receptionist, json={**appt, "patient_id": foreign.json()["id"]}).status_code, 404)

        params = {"start": "2031-02-05T06:00:00Z", "end": "2031-02-05T07:00:00Z"}
        self.assertEqual(self.client.get(visits_url, headers=outside, params=params).status_code, 404)
        self.assertEqual([entry["id"] for entry in self.client.get(visits_url, headers=doctor, params=params).json()], [visit_id])
        self.assertEqual([entry["id"] for entry in self.client.get(visits_url, headers=second_doctor, params=params).json()], [second_visit_id])
        summary = {"summary": "Синтетический итог тестового визита", "patient_report": "Для пациента"}
        complete = f"{visits_url}/{visit_id}/complete"
        stream = f"/updates/clinics/{clinic_id}"
        with self.client.websocket_connect(stream) as socket:
            socket.send_text(outside["Authorization"].split()[1])
            self.assertEqual(socket.receive()["code"], 4403)
        url = f"{visits_url}/{visit_id}"
        self.assertEqual(self.client.post(url + "/start", headers=doctor).status_code, 409)
        self.assertEqual(self.client.post(url + "/arrive", headers=doctor).status_code, 403)
        self.assertEqual(self.client.post(url + "/arrive", headers=receptionist).status_code, 204)
        self.assertEqual(self.client.post(url + "/withdraw", headers=manager).status_code, 204)
        self.assertEqual(self.client.post(url + "/arrive", headers=receptionist).status_code, 204)
        self.assertEqual(self.client.post(url + "/arrive", headers=receptionist).status_code, 409)
        self.assertEqual(self.client.put(url, headers=manager, json={**appt, "status": "cancelled"}).status_code, 409)
        self.assertEqual(self.client.post(complete, headers=doctor, json=summary).status_code, 409)
        self.assertEqual(self.client.post(url + "/start", headers=second_doctor).status_code, 404)
        self.assertEqual(self.client.post(url + "/start", headers=manager).status_code, 403)
        self.assertEqual(self.client.post(url + "/start", headers=doctor).status_code, 204)
        self.assertEqual(self.client.post(url + "/withdraw", headers=manager).status_code, 409)
        other = f"{visits_url}/{second_visit_id}"
        self.assertEqual(self.client.post(other + "/arrive", headers=manager).status_code, 204)
        for headers, ids in [(manager, [visit_id, second_visit_id]), (doctor, [visit_id]), (second_doctor, [second_visit_id])]:
            rows = self.client.get(f"{base}/queue", headers=headers).json()
            self.assertEqual([row["id"] for row in rows], ids)
            self.assertTrue(all(row["arrived_at"] for row in rows))
        self.assertEqual(self.client.post(other + "/start", headers=second_doctor).status_code, 409)
        self.assertEqual(self.client.post(other + "/withdraw", headers=manager).status_code, 204)
        draft_url = f"{visits_url}/{visit_id}/draft"
        source = {"text": "Тестовый текст для пациента"}
        with patch("app.api.clinic_schedule.call_ollama", return_value="Отредактированный текст") as editor:
            self.assertEqual(self.client.post(draft_url, headers=receptionist, json=source).status_code, 403)
            self.assertEqual(self.client.post(draft_url, headers=second_doctor, json=source).status_code, 404)
            draft = self.client.post(draft_url, headers=doctor, json=source)
            self.assertEqual(draft.json(), {"draft": "Отредактированный текст"})
            editor.assert_called_once()
            self.assertEqual(editor.call_args.args[0][1], {"role": "user", "content": source["text"]})
        with patch("app.api.clinic_schedule.call_ollama", return_value="Через 14 дней"):
            changed = self.client.post(draft_url, headers=doctor, json={"text": "Через 7 дней"})
            self.assertEqual(changed.status_code, 502)
        with patch("app.api.clinic_schedule.call_ollama", side_effect=requests.Timeout):
            self.assertEqual(self.client.post(draft_url, headers=doctor, json=source).status_code, 502)
        self.assertEqual(self.client.post(complete, headers=receptionist, json=summary).status_code, 403)
        self.assertEqual(self.client.post(complete, headers=second_doctor, json=summary).status_code, 404)
        self.assertEqual(self.client.post(complete, headers=doctor, json=summary).status_code, 204)
        self.assertEqual(self.client.post(draft_url, headers=doctor, json=source).status_code, 409)
        self.assertEqual(self.client.get(visits_url, headers=doctor, params=params).json()[0]["summary"], summary["summary"])
        history_url = f"{base}/patients/{patient_id}/history"
        self.assertEqual(self.client.get(history_url, headers=outside).status_code, 404)
        self.assertEqual(
            self.client.get(f"{base}/patients/{foreign.json()['id']}/history", headers=manager).status_code, 404,
        )
        patient_history = self.client.get(history_url, headers=doctor)
        self.assertEqual(patient_history.status_code, 200)
        self.assertEqual(patient_history.json()["patient"]["birth_date"], "2000-02-01")
        self.assertEqual(patient_history.json()["total"], 1)
        self.assertEqual([entry["summary"] for entry in patient_history.json()["visits"]], [summary["summary"]])
        self.assertEqual(self.client.get(history_url, headers=second_doctor).json()["total"], 1)
        restricted = self.client.get(history_url, headers=receptionist, params={"limit": 1})
        self.assertEqual(restricted.status_code, 200)
        self.assertEqual(restricted.json()["total"], 2)
        self.assertEqual([entry["id"] for entry in restricted.json()["visits"]], [second_visit_id])
        filtered = self.client.get(history_url, headers=manager, params={"visit_status": "completed"}).json()
        self.assertEqual(filtered["total"], 1)
        self.assertEqual(filtered["visits"][0]["id"], visit_id)
        self.assertIsNone(filtered["visits"][0]["summary"])
        for headers in (receptionist, manager):
            rows = self.client.get(visits_url, headers=headers, params=params).json()
            self.assertEqual(len(rows), 2)
            self.assertTrue(all(entry["summary"] is None for entry in rows))
        self.assertEqual(self.client.put(f"{visits_url}/{visit_id}", headers=receptionist, json={**appt, "status": "cancelled"}).status_code, 409)
        self.assertEqual(self.client.put(f"{visits_url}/{second_visit_id}", headers=receptionist, json={**appt,
            "doctor_id": second_id, "status": "cancelled",
        }).status_code, 200)
        self.assertEqual(self.client.get(history_url, headers=second_doctor).status_code, 404)
        self.assertEqual(self.client.get(f"{base}/workload", headers=receptionist, params=params).status_code, 403)
        workload = {record["id"]: record for record in self.client.get(f"{base}/workload", headers=manager, params=params).json()}
        self.assertEqual(workload[doctor_id]["completed"], 1)
        self.assertEqual(workload[second_id]["cancelled"], 1)

        events_url = f"{base}/events"
        self.assertEqual(self.client.get(events_url, headers=receptionist).status_code, 403)
        self.assertEqual(self.client.get(events_url, headers=outside).status_code, 404)
        events = self.client.get(events_url, headers=manager).json()["events"]
        self.assertEqual(events[0]["action"], "Отмена записи")
        completed = next(event for event in events if event["action"] == "Завершение приёма")
        self.assertEqual((completed["actor_id"], completed["object_id"]), (doctor_id, visit_id))
        self.assertNotIn(summary["summary"], str(events))
        earlier = self.client.get(events_url, headers=manager, params={"before": completed["id"]})
        self.assertTrue(all(event["id"] < completed["id"] for event in earlier.json()["events"]))

        billing = f"{base}/billing"
        service = {"name": "Консультация", "price": 129950}
        self.assertEqual(self.client.put(f"{billing}/services", headers=receptionist, json=service).status_code, 403)
        self.assertEqual(self.client.put(f"{billing}/services", headers=manager, json=service).status_code, 204)
        self.assertEqual(self.client.get(billing, headers=doctor, params=params).status_code, 403)
        self.assertEqual(self.client.get(billing, headers=outside, params=params).status_code, 404)
        report = self.client.get(billing, headers=receptionist, params=params).json()
        self.assertIsNone(report["revenue"])
        self.assertEqual([v["id"] for v in report["visits"]], [visit_id])
        charge = {"service_id": report["services"][0]["id"], "price": service["price"]}
        issue = f"{billing}/visits/{visit_id}"
        stale = self.client.post(issue, headers=manager, json={**charge, "price": 1})
        self.assertEqual(stale.status_code, 409)
        for expected in (204, 409):
            self.assertEqual(self.client.post(issue, headers=receptionist, json=charge).status_code, expected)
        self.client.put(f"{billing}/services", headers=manager, json={**service, "price": 200000})
        invoice = self.client.get(billing, headers=manager, params=params).json()["visits"][0]
        self.assertEqual(invoice["amount"], service["price"])
        totals = self.client.get(f"{base}/branches", headers=manager, params=params).json()["branches"][0]
        self.assertEqual((totals["unpaid"], totals["completed"], totals["cancelled"]), (service["price"], 1, 1))
        payment = f"{billing}/invoices/{invoice['invoice_id']}/pay"
        self.assertEqual(self.client.post(payment, headers=doctor).status_code, 403)
        for _ in range(2):
            self.assertEqual(self.client.post(payment, headers=receptionist).status_code, 204)
        now = datetime.now(UTC)
        period = {"start": (now - timedelta(hours=1)).isoformat(), "end": (now + timedelta(hours=1)).isoformat()}
        self.assertEqual(self.client.get(billing, headers=manager, params=period).json()["revenue"], service["price"])

        totals = self.client.get(f"{base}/branches", headers=manager, params=period).json()["branches"][0]
        self.assertEqual(totals["revenue"], service["price"])
        invite_url = f"{base}/patients/{patient_id}/invite"
        email = {"email": patient_account["email"]}
        self.assertEqual(self.client.post(invite_url, headers=doctor, json=email).status_code, 403)
        token = self.client.post(invite_url, headers=receptionist, json=email).json()["token"]
        for headers, expected in ((manager, 404), (outside, 204), (outside, 404)):
            response = self.client.post("/portal/join", headers=headers, json={"token": token})
            self.assertEqual(response.status_code, expected)
        self.assertEqual(self.client.post(invite_url, headers=manager, json=email).status_code, 409)
        cards = self.client.get("/portal/cards", headers=outside).json()
        self.assertEqual([row["id"] for row in cards], [patient_id])
        portal = f"/portal/cards/{patient_id}"
        self.assertEqual(self.client.get(portal, headers=manager).status_code, 404)
        visits = self.client.get(portal, headers=outside).json()["visits"]
        self.assertEqual(visits[-1]["amount"], service["price"])
        self.assertTrue(visits[-1]["paid_at"])
        self.assertEqual(visits[-1]["patient_report"], "Для пациента")
        self.assertNotIn("summary", visits[-1])
        docs = f"/cards/{patient_id}/documents"
        raw = ("Учебный текст. " * 150 + "Повторная встреча через 10 дней. Кабинет 307").encode()
        files = {"file": ("Визит.txt", raw, "text/plain")}
        for headers in (manager, receptionist, second_doctor):
            self.assertEqual(self.client.get(docs, headers=headers).status_code, 404)
        self.assertEqual(self.client.post(docs, headers=doctor, files={"file": ("x.pdf", b"fake")}).status_code, 422)
        uploaded = self.client.post(docs, headers=outside, files=files)
        self.assertEqual(uploaded.status_code, 201)
        self.assertEqual(self.client.post(docs, headers=doctor, files=files).status_code, 409)
        document_id = uploaded.json()["id"]
        self.assertEqual(self.client.get(docs, headers=doctor).json()[0]["pages"], 1)
        search = f"{docs}/search"
        matches = self.client.post(search, headers=doctor, json={"query": "кабинет"}).json()
        self.assertEqual(matches[0]["document_id"], document_id)
        self.assertIn("307", matches[0]["excerpt"])
        self.assertEqual(self.client.post(search, headers=manager, json={"query": "307"}).status_code, 404)
        self.assertEqual(self.client.post(search, headers=outside, json={"query": "архив"}).json(), [])
        chat = f"{docs}/chat"
        question = {"query": "В каком кабинете встреча?"}
        with patch("app.agents.document_chat.call_ollama", return_value="В кабинете 307 [1].") as model:
            self.assertEqual(self.client.post(chat, headers=receptionist, json=question).status_code, 404)
            self.assertEqual(self.client.post(chat, headers=outside, json={"query": "архив"}).status_code, 422)
            model.assert_not_called()
            reply = self.client.post(chat, headers=outside, json=question).json()
            self.assertEqual(reply["sources"][0]["document_id"], document_id)
            self.assertIn("307", model.call_args.args[0][-1]["content"])
            self.assertEqual(self.client.get(chat, headers=doctor).json(), [])
            followup = self.client.post(chat, headers=outside, json={"query": "А когда?"})
            self.assertEqual(followup.status_code, 200)
            self.assertIn(question["query"], model.call_args.args[0][-1]["content"])
        with patch("app.agents.document_chat.call_ollama", side_effect=requests.Timeout):
            self.assertEqual(self.client.post(chat, headers=outside, json=question).status_code, 502)
        self.assertEqual(len(self.client.get(chat, headers=outside).json()), 2)
        self.assertEqual(self.client.delete(chat, headers=outside).status_code, 204)
        self.assertEqual(self.client.get(chat, headers=outside).json(), [])
        page = f"{docs}/{document_id}/pages/1"
        self.assertEqual(self.client.get(page, headers=doctor).json()["text"], raw.decode())
        self.assertEqual(self.client.get(page, headers=manager).status_code, 404)
        self.assertEqual(self.client.get(f"{docs}/{document_id}/download", headers=outside).content, raw)

        free = self.client.get(f"{portal}/slots", headers=outside, params={"doctor_id": doctor_id}).json()
        booking = {"doctor_id": doctor_id, "starts_at": free[0]}
        for expected in (204, 409):
            self.assertEqual(self.client.post(f"{portal}/visits", headers=outside, json=booking).status_code, expected)
        visits = self.client.get(portal, headers=outside).json()["visits"]
        booked = next(row for row in visits if row["status"] == "scheduled")
        change = f"{portal}/visits/{booked['id']}"
        self.assertEqual(self.client.delete(change, headers=manager).status_code, 404)
        booking["starts_at"] = free[1]
        self.assertEqual(self.client.put(change, headers=outside, json=booking).status_code, 204)
        self.assertEqual(self.client.delete(change, headers=outside).status_code, 204)
        self.assertEqual(self.client.delete(change, headers=outside).status_code, 409)
