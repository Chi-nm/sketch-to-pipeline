"""The agents. Each does one job. The model writes; plain code runs, checks and decides."""
import json
import re

from . import engine
from .engine import StepError
from .llm import ModelError, ask

MAX_REPAIRS = 2


def in_order(steps):
    """The Reader. Put every step after the steps that feed it, and refuse loops."""
    by_id, done, active, out = {s.id: s for s in steps}, set(), set(), []

    def visit(step):
        if step.id in done:
            return
        if step.id in active:
            raise ValueError("The arrows make a loop.")
        active.add(step.id)
        for feed in step.from_:
            if feed not in by_id:
                raise ValueError("An arrow starts from a box that is missing.")
            visit(by_id[feed])
        done.add(step.id)
        out.append(step)

    for step in steps:
        visit(step)
    return out


def write(steps, tables):
    """The Writer. Turn the words in each box into one query."""
    steps = in_order(steps)
    asked = [{"id": s.id, "table": f"step_{s.id}", "reads": [f"step_{f}" for f in s.from_], "words": s.text} for s in steps]
    with engine.open_database(tables) as db:
        schema = engine.describe(db, [t.name for t in tables])
    return ask("write", schema=schema, steps=json.dumps(asked)).get("steps", [])


def repair(words, sql, error, schema, later="(none)"):
    """The Fixer. Read the error and the real columns, then rewrite the query."""
    answer = ask("fix", words=words, sql=sql, error=error, schema=schema, later=later)
    if not isinstance(answer.get("sql"), str):
        raise ModelError("The Fixer gave no code. Try again.")
    return answer


def run(steps, code, tables, can_fix):
    """Run each step, test it, and repair it at most twice. Yields events for the drawing."""
    steps = in_order(steps)
    code, known_empty = dict(code), engine.empty_columns(tables)
    with engine.open_database(tables) as db:
        for step in steps:
            repairs = 0
            while True:
                yield {"type": "running", "id": step.id}
                try:
                    yield {"type": "done", "id": step.id, **engine.run_step(db, step.id, code[step.id], known_empty)}
                    break
                except StepError as error:
                    message = str(error)
                yield {"type": "failed", "id": step.id, "error": message}
                if not can_fix or repairs == MAX_REPAIRS:
                    yield {"type": "gave_up", "id": step.id, "reason": "tries" if can_fix else "no_ai"}
                    return
                yield {"type": "fixing", "id": step.id}
                reads = [f"step_{f}" for f in step.from_] or [t.name for t in tables]
                later = "\n---\n".join(code[s.id] for s in steps if step.id in s.from_) or "(none)"
                answer = repair(step.text, code[step.id], message, engine.describe(db, reads), later)
                code[step.id], repairs = answer["sql"], repairs + 1
                yield {"type": "fixed", "id": step.id, "sql": answer["sql"], "why": str(answer.get("why") or "Wrote a repair")}


def numbers(text):
    return [n.replace(",", "") for n in re.findall(r"\d[\d,]*(?:\.\d+)?", str(text))]


def figures_hold(sentence, result, extra=""):
    """True only if every figure in the sentence appears in the result it describes."""
    known = [float(result["n"])] + [float(n) for n in numbers(extra)]
    for value in (v for row in result["rows"] for v in row):
        known += [abs(value)] if isinstance(value, (int, float)) else [float(n) for n in numbers(value or "")]
    for text in numbers(sentence):
        places = len(text.partition(".")[2])
        small = not places and float(text) <= result["n"]
        if not small and not any(abs(k - float(text)) <= 0.5 * 10**-places + 1e-9 for k in known):
            return False
    return True


def answer(tables, questions):
    """The Analyst. Run each question, explain the result, and drop sentences with wrong figures."""
    good = []
    with engine.open_database(tables) as db:
        schema = engine.describe(db, [t.name for t in tables])
        for q in questions:
            sql = q["sql"]
            for attempt in range(2):
                try:
                    good.append({"question": q["question"], "sql": sql, **engine.run_query(db, sql)})
                    break
                except StepError as error:
                    if attempt == 0:
                        try:
                            sql = repair(q["question"], sql, str(error), schema)["sql"]
                        except ModelError:
                            break
    if not good:
        raise ModelError("None of the questions could be answered from this data.")
    results = "\n".join(json.dumps({"question": g["question"], "columns": g["cols"], "rows": g["rows"]}) for g in good)
    told = ask("explain", results=results).get("insights") or []
    for i, g in enumerate(good):
        said = told[i] if i < len(told) and isinstance(told[i], dict) else {}
        headline, action = said.get("headline"), str(said.get("action") or "")
        g["checked"] = isinstance(headline, str) and figures_hold(f"{headline} {action}", g, g["question"])
        g["headline"], g["action"] = (headline, action) if g["checked"] else (g["question"], "")
    return good


def _schema(tables):
    with engine.open_database(tables) as db:
        return engine.describe(db, [t.name for t in tables])


def insights(tables, business):
    found = ask("questions", business=business or "(nothing said)", schema=_schema(tables)).get("questions") or []
    found = [q for q in found if isinstance(q, dict) and isinstance(q.get("sql"), str) and q.get("question")]
    return answer(tables, found[:4])


def ask_data(tables, question):
    reply = ask("question", question=question, schema=_schema(tables))
    if not reply.get("can") or not isinstance(reply.get("sql"), str):
        return {"cannot": str(reply.get("why") or "This data cannot answer that.")}
    return answer(tables, [{"question": question, "sql": reply["sql"]}])[0]


def plan(words, tables):
    if tables:
        return ask("plan_mine", words=words or "(nothing said)", schema=_schema(tables))
    return ask("plan_new", words=words)


def pitch(business, steps, findings):
    lines = lambda items: "\n".join(f"- {x}" for x in items)
    return ask("pitch", business=business or "(nothing said)", steps=lines(steps), findings=lines(findings) or "(none yet)")
