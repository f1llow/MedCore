import asyncio
import socket
from os import environ
from pathlib import Path
from unittest.mock import patch

import uvicorn

from app.agents.response_validator import REQUIRED_SECTIONS
from app.core.config import settings
from app.main import app
from tests.database_fixture import isolated_api_database


FRONTEND = Path(__file__).resolve().parents[1] / "frontend"
ANALYSIS = "\n".join(
    f"{section}\nСинтетический ответ для проверки MedCore." for section in REQUIRED_SECTIONS
)


async def run_browser_smoke() -> int:
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        listener.listen()
        port = listener.getsockname()[1]
        api = uvicorn.Server(uvicorn.Config(app, access_log=False, log_level="warning"))
        server_task = asyncio.create_task(api.serve(sockets=[listener]))
        process = None
        try:
            async with asyncio.timeout(10):
                while not api.started:
                    if server_task.done():
                        await server_task
                        raise RuntimeError("The test API stopped before it was ready.")
                    await asyncio.sleep(0.05)

            process = await asyncio.create_subprocess_exec(
                "node", "--test", "tests/browser-smoke.test.mjs", cwd=FRONTEND,
                env={**environ, "MEDCORE_TEST_API_ORIGIN": f"http://127.0.0.1:{port}"},
            )
            return await asyncio.wait_for(process.wait(), timeout=120)
        finally:
            if process is not None and process.returncode is None:
                process.terminate()
                await process.wait()
            api.should_exit = True
            await server_task


if __name__ == "__main__":
    with (
        isolated_api_database(),
        patch("app.agents.medical_agent.call_ollama", return_value=ANALYSIS) as ollama,
        patch("app.api.clinic_schedule.call_ollama", return_value="Открытое заключение") as editor,
        patch("app.agents.document_chat.call_ollama", return_value="Кабинет 307 [1].") as chat,
        patch.object(settings, "N8N_WEBHOOK_URL", None),
        patch.object(settings, "N8N_WEBHOOK_SECRET", None),
        patch("app.api.agent.requests.post", side_effect=AssertionError("External POST in browser test")),
    ):
        exit_code = asyncio.run(run_browser_smoke())
        if exit_code == 0:
            ollama.assert_called_once()
            editor.assert_called_once()
            chat.assert_called_once()
            assert "307" in chat.call_args.args[0][1]["content"]
            assert editor.call_args.args[0][1]["content"] == "Исходный текст"
    raise SystemExit(exit_code)
