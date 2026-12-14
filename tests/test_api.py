import unittest
from unittest.mock import patch
from uuid import uuid4

import requests
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.agents.response_validator import REQUIRED_SECTIONS
from app.core.config import settings
from app.core.security import create_access_token
from app.main import app
from app.models import AIConsultation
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
            patch("app.api.agent.requests.post", side_effect=webhook),
        ):
            response = self.client.post("/agent/analyze", headers=owner, json=payload)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"analysis": analysis})
        history_url = f"/agent/patients/{patient_id}/history"
        history = self.client.get(history_url, headers=owner).json()
        self.assertEqual(history["total"], 1)
        consultation_id = history["consultations"][0]["id"]
        self.assertEqual(sent, [consultation_id])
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
