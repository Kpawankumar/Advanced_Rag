import sqlite3
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from omnirag.db import MIGRATION_5, SCHEMA, connection, initialize
from omnirag.main import create_app

from .conftest import GroundedTestGateway
from .test_coding import TextGatewayStub


@pytest.mark.parametrize(
    ("route", "mode"),
    [("/queries", "knowledge"), ("/coding/assist", "coding"), ("/assistant/chat", "chat")],
)
def test_delete_conversation_and_all_messages_after_restart(settings, route, mode):
    api = "/api/v1"

    def app():
        return create_app(settings, GroundedTestGateway(), coding_gateway=TextGatewayStub())

    def ask(client, question, **fields):
        response = client.post(api + route, json={"question": question, **fields})
        assert response.status_code == 200, response.text
        return response.json()

    with TestClient(app()) as client:
        document = client.post(
            api + "/documents", files={"file": ("guide.txt", b"Orion delivery takes 14 days.")}
        ).json()["document"]
        scoped = {"document_ids": [document["id"]]} if mode != "chat" else {}
        first = ask(client, "What is the Orion delivery window?", **scoped)
        chat_id = first["conversation_id"]
        followup = ask(
            client, "How many days for Orion delivery?", conversation_id=chat_id, **scoped
        )
        other = ask(client, "Does Orion delivery take 14 days?", **scoped)
        assert followup["id"] != first["id"] and followup["conversation_id"] == chat_id

    with TestClient(app()) as client:
        saved = client.get(api + "/conversations").json()
        assert {entry["id"]: entry["mode"] for entry in saved} == {
            chat_id: mode,
            other["conversation_id"]: mode,
        }
        assert client.get(f"{api}/conversations/{chat_id}").json() == [first, followup]
        assert client.delete(f"{api}/conversations/{chat_id}").status_code == 204
        assert client.delete(f"{api}/conversations/{chat_id}").status_code == 204
        request = client.post(api + route, json={
            "question": "How many days for Orion delivery?", "conversation_id": chat_id, **scoped,
        })
        assert request.status_code == 404
        assert client.get(f"{api}/conversations/{chat_id}").status_code == 404
        assert client.get(api + "/history").json() == [other]
        assert [doc["id"] for doc in client.get(api + "/documents").json()] == [document["id"]]
        page = client.get(f"{api}/documents/{document['id']}/pages/1/text")
        assert page.json() == {"passages": ["Orion delivery takes 14 days."]}
        with connection(settings.database) as db:
            assert db.execute("SELECT COUNT(*) FROM history_runs").fetchone()[0] == 1


def test_migration_keeps_existing_runs_as_individual_conversations(settings):
    document_run, general_run = str(uuid4()), str(uuid4())
    with sqlite3.connect(settings.database) as db:
        db.executescript(SCHEMA + MIGRATION_5)
        db.execute("INSERT INTO query_runs VALUES(?,1,'old question','{}')", (document_run,))
        db.execute(
            "INSERT INTO assistant_runs VALUES(?,2,'chat','chat','old chat','{}')", (general_run,)
        )
        db.execute("PRAGMA user_version=5")
    initialize(settings.database)
    with connection(settings.database) as db:
        assert [tuple(row) for row in db.execute(
            "SELECT id, mode, title FROM conversations ORDER BY updated_at"
        )] == [(document_run, "knowledge", "old question"), (general_run, "chat", "old chat")]
        assert db.execute("SELECT response FROM query_runs").fetchone()[0] == "{}"
        assert db.execute("SELECT response FROM assistant_runs").fetchone()[0] == "{}"
