import json

import pytest
from fastapi.testclient import TestClient

from app import agents, engine, llm
from app.main import Step, Table, app

ORDERS = Table(name="orders", cols=["id", "item", "price", "status"], types=["INTEGER", "TEXT", "REAL", "TEXT"],
               rows=[[1, "Tea", 10.5, "paid"], [1, "Tea", 10.5, "paid"], [2, "Coffee", 20, "cancelled"], [3, "Coffee", 30, "paid"]])
STEPS = [{"id": "b", "text": "Total by item", "from": ["a"]}, {"id": "a", "text": "orders", "from": []}]
CODE = {"a": "SELECT DISTINCT * FROM orders WHERE status = 'paid'", "b": "SELECT item, SUM(price) AS total FROM step_a GROUP BY item ORDER BY item"}
client = TestClient(app)


def make(steps):
    return [Step.model_validate(s) for s in steps]


def model(monkeypatch, **answers):
    """Stand in for the model. Records what it was asked."""
    asked = []

    def fake(name, **values):
        asked.append((name, values))
        reply = answers[name]
        return reply.pop(0) if isinstance(reply, list) else reply

    monkeypatch.setattr(agents, "ask", fake)
    return asked


def test_runs_steps_in_arrow_order():
    events = list(agents.run(make(STEPS), CODE, [ORDERS], can_fix=False))
    assert [e["id"] for e in events if e["type"] == "done"] == ["a", "b"]
    assert events[-1]["rows"] == [["Coffee", 30.0], ["Tea", 10.5]]


def test_loop_is_refused():
    with pytest.raises(ValueError, match="loop"):
        agents.in_order(make([{"id": "a", "text": "", "from": ["b"]}, {"id": "b", "text": "", "from": ["a"]}]))


@pytest.mark.parametrize("sql", ["DROP TABLE orders", "SELECT 1; SELECT 2", "COPY orders TO '/tmp/x.csv'", "ATTACH 'x.db'", "SELECT * FROM read_csv('/etc/passwd')", "SELECT * FROM '/etc/passwd'"])
def test_model_sql_cannot_leave_the_database(sql):
    with engine.open_database([ORDERS]) as db, pytest.raises(engine.StepError):
        engine.run_step(db, "x", sql)


def test_slow_query_is_stopped(monkeypatch):
    monkeypatch.setattr(engine, "TIME_LIMIT_SECONDS", 0.3)
    with engine.open_database([ORDERS]) as db, pytest.raises(engine.StepError, match="longer"):
        engine.run_step(db, "x", "SELECT count(*) AS n FROM range(1000000) a, range(1000000) b WHERE a.range * b.range % 7 = 3")


def test_checks_catch_empty_results():
    with engine.open_database([ORDERS]) as db:
        with pytest.raises(engine.StepError, match="no rows"):
            engine.run_step(db, "x", "SELECT * FROM orders WHERE id = 99")
        with pytest.raises(engine.StepError, match="completely empty"):
            engine.run_step(db, "x", "SELECT id, NULL AS gone FROM orders")


def test_renamed_column_is_repaired(monkeypatch):
    moved = ORDERS.model_copy(update={"cols": ["id", "product", "price", "status"]})
    asked = model(monkeypatch, fix={"why": "item is now product", "sql": "SELECT product AS item, SUM(price) AS total FROM step_a GROUP BY 1"})
    events = list(agents.run(make(STEPS), CODE, [moved], can_fix=True))
    assert [e["type"] for e in events] == ["running", "done", "running", "failed", "fixing", "fixed", "running", "done"]
    assert "product" in asked[0][1]["schema"] and "item" in asked[0][1]["error"]


def test_gives_up_after_two_repairs(monkeypatch):
    asked = model(monkeypatch, fix={"why": "guess", "sql": "SELECT nope FROM step_a"})
    events = list(agents.run(make(STEPS), {**CODE, "b": "SELECT nope FROM step_a"}, [ORDERS], can_fix=True))
    assert len(asked) == 2 and events[-1] == {"type": "gave_up", "id": "b", "reason": "tries"}


def test_insight_with_an_invented_figure_is_dropped(monkeypatch):
    query = {"question": "What earns most?", "sql": "SELECT item, SUM(price) AS total FROM orders GROUP BY item ORDER BY 2 DESC"}
    model(monkeypatch, questions={"questions": [query, query]}, explain={"insights": [
        {"headline": "Coffee earns 50, more than Tea at 21", "action": "Promote it."}, {"headline": "Coffee is up 85 percent", "action": ""}]})
    good, bad = agents.insights([ORDERS], "a café")
    assert good["checked"] and good["headline"].startswith("Coffee earns 50")
    assert not bad["checked"] and bad["headline"] == "What earns most?"


def test_unanswerable_question_says_why(monkeypatch):
    model(monkeypatch, question={"can": False, "why": "There are no ages in this data."})
    assert agents.ask_data([ORDERS], "How old are customers?") == {"cannot": "There are no ages in this data."}


def test_api_streams_a_run_without_a_model(monkeypatch):
    monkeypatch.delenv("LLM_BASE_URL", raising=False)
    body = {"steps": STEPS, "code": CODE, "tables": [ORDERS.model_dump()], "can_fix": False}
    events = [json.loads(line) for line in client.post("/api/run", json=body).text.splitlines()]
    assert events[-1]["type"] == "done"
    reply = client.post("/api/build", json={"steps": STEPS, "tables": body["tables"]})
    assert reply.status_code == 503 and reply.json()["detail"]["code"] == "not_granted"


def test_bad_names_are_refused():
    table = {**ORDERS.model_dump(), "name": "x; drop table y"}
    assert client.post("/api/build", json={"steps": STEPS, "tables": [table]}).status_code == 422


def test_reads_json_inside_a_code_fence():
    assert llm.read_json('Here you go:\n```json\n{"a": 1}\n```') == {"a": 1}
    with pytest.raises(llm.ModelError):
        llm.read_json("sorry")


def test_sql_is_translated_for_databricks():
    reply = client.post("/api/port", json={"code": {"a": "SELECT strftime(CAST(day AS DATE), '%Y-%m') AS month FROM orders"}})
    assert "DATE_FORMAT" in reply.json()["code"]["a"].upper()
    assert client.post("/api/port", json={"code": {"a": "DROP TABLE x"}}).status_code == 400
