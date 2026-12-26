"""Runs the pipeline on DuckDB and checks every step."""
import threading
from contextlib import contextmanager
from decimal import Decimal

import duckdb
import sqlglot

SAMPLE_ROWS = 12
TIME_LIMIT_SECONDS = 20
TYPES = {"TEXT": "VARCHAR", "INTEGER": "BIGINT", "REAL": "DOUBLE"}


class StepError(Exception):
    """A step failed in a way the Fixer can read and repair."""


def one_select(sql: str) -> str:
    """Accept a single SELECT and nothing else. The SQL is written by a model."""
    sql = str(sql).strip().rstrip(";").strip()
    try:
        found = duckdb.extract_statements(sql)
    except duckdb.Error as error:
        raise StepError(str(error)) from error
    if len(found) != 1 or found[0].type != duckdb.StatementType.SELECT:
        raise StepError("only a single SELECT is allowed")
    return sql


def plain(value):
    """Turn database values into something JSON can carry."""
    if value is None or isinstance(value, (bool, int, str)):
        return value
    if isinstance(value, (float, Decimal)):
        number = float(value)
        return number if number == number and abs(number) != float("inf") else None
    return str(value)


@contextmanager
def open_database(tables):
    """A private in-memory database that can't touch files or the network."""
    db = duckdb.connect(":memory:", config={"memory_limit": "512MB", "threads": 2})
    try:
        for t in tables:
            columns = ", ".join(f"{c} {TYPES[k]}" for c, k in zip(t.cols, t.types))
            db.execute(f"CREATE TABLE {t.name} ({columns})")
            if t.rows:
                lists = [list(values) for values in zip(*t.rows)]
                picks = ", ".join(f"unnest(CAST(? AS {TYPES[k]}[]))" for k in t.types)
                db.execute(f"INSERT INTO {t.name} SELECT {picks}", lists)
        db.execute("SET enable_external_access = false")
        db.execute("SET lock_configuration = true")
        yield db
    finally:
        db.close()


def _execute(db, sql):
    timer = threading.Timer(TIME_LIMIT_SECONDS, db.interrupt)
    timer.start()
    try:
        return db.execute(sql)
    except duckdb.InterruptException as error:
        raise StepError(f"the step took longer than {TIME_LIMIT_SECONDS} seconds") from error
    except duckdb.Error as error:
        raise StepError(str(error)) from error
    finally:
        timer.cancel()


def empty_columns(tables):
    return {c for t in tables for i, c in enumerate(t.cols) if all(r[i] is None for r in t.rows)}


def run_step(db, step_id, sql, known_empty=frozenset()):
    """The Tester. Save the step as a table, then check what came out."""
    table = f"step_{step_id}"
    sql = one_select(sql)
    _execute(db, f"CREATE OR REPLACE TABLE {table} AS {sql}")
    count = db.execute(f"SELECT count(*) FROM {table}").fetchone()[0]
    if not count:
        raise StepError("the step ran but returned no rows")
    cursor = db.execute(f"SELECT * FROM {table} LIMIT {SAMPLE_ROWS}")
    columns = [d[0] for d in cursor.description]
    rows = [[plain(v) for v in row] for row in cursor.fetchall()]
    for column in columns:
        quoted = '"' + column.replace('"', '""') + '"'
        if column not in known_empty and not db.execute(f"SELECT count({quoted}) FROM {table}").fetchone()[0]:
            raise StepError(f"the column {column} came out completely empty")
    return {"n": count, "cols": columns, "rows": rows}


def run_query(db, sql, limit=60):
    cursor = _execute(db, f"SELECT * FROM ({one_select(sql)}) LIMIT {limit}")
    columns = [d[0] for d in cursor.description]
    rows = [[plain(v) for v in row] for row in cursor.fetchall()]
    if not rows:
        raise StepError("the query returned no rows")
    return {"n": len(rows), "cols": columns, "rows": rows}


def describe(db, names):
    """Column names and three sample rows of each table, for a prompt."""
    lines = []
    for name in names:
        cursor = db.execute(f"SELECT * FROM {name} LIMIT 3")
        columns = [d[0] for d in cursor.description]
        rows = [[v[:60] if isinstance(v, str) else plain(v) for v in row] for row in cursor.fetchall()]
        lines.append(f"{name}({', '.join(columns)}) sample rows: {rows}")
    return "\n".join(lines)


def for_databricks(sql):
    """Translate one DuckDB query to Databricks SQL with a parser, not a model."""
    try:
        return sqlglot.transpile(one_select(sql), read="duckdb", write="databricks", pretty=True)[0]
    except (StepError, sqlglot.errors.SqlglotError) as error:
        raise ValueError(f"This step can't be translated for Databricks: {error}") from error
