"""The web server: serves the page and gives the agents an address each."""
import json
from pathlib import Path
from typing import Annotated, Any, Literal

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, model_validator

from . import agents, engine, llm

Name = Annotated[str, Field(pattern=r"^[a-z]\w{0,60}$")]
StepId = Annotated[str, Field(pattern=r"^\w{1,20}$")]
Words = Annotated[str, Field(max_length=6000)]


class Table(BaseModel):
    name: Name
    cols: list[Name] = Field(min_length=1, max_length=200)
    types: list[Literal["TEXT", "INTEGER", "REAL"]]
    rows: list[list[Any]] = Field(max_length=20000)

    @model_validator(mode="after")
    def same_width(self):
        width = len(self.cols)
        if len(self.types) != width or any(len(r) != width for r in self.rows):
            raise ValueError("every row needs one value for each column")
        return self


class Step(BaseModel):
    id: StepId
    text: str = Field(max_length=240)
    from_: list[StepId] = Field(alias="from")


Tables = Annotated[list[Table], Field(max_length=14)]
Steps = Annotated[list[Step], Field(max_length=12)]


class Described(BaseModel):
    words: Words = ""
    tables: Tables | None = None


class Drawing(BaseModel):
    steps: Steps
    tables: Tables


class Run(Drawing):
    code: dict[str, str]
    can_fix: bool = True


class Code(BaseModel):
    code: dict[StepId, Words]


class Question(BaseModel):
    tables: Tables
    question: Words = ""
    business: Words = ""


class Pitch(BaseModel):
    business: Words = ""
    steps: list[Words]
    findings: list[Words] = []


app = FastAPI(title="Sketch to pipeline")
NO_MODEL = {"code": "not_granted", "message": "No model is set up."}


@app.exception_handler(llm.NoModel)
def no_model(request: Request, error):
    return JSONResponse({"detail": NO_MODEL}, status_code=503)


@app.exception_handler(llm.ModelError)
def model_error(request: Request, error):
    return JSONResponse({"detail": str(error)}, status_code=502)


@app.exception_handler(ValueError)
def bad_drawing(request: Request, error):
    return JSONResponse({"detail": str(error)}, status_code=400)


@app.get("/api/config")
def config():
    s = llm.settings()
    return {"engine": "DuckDB", "model": s["model"] if s["url"] else ""}


@app.post("/api/invent")
def invent(body: Described):
    return llm.ask("invent", words=body.words)


@app.post("/api/plan")
def plan(body: Described):
    return agents.plan(body.words, body.tables)


@app.post("/api/build")
def build(body: Drawing):
    return {"steps": agents.write(body.steps, body.tables)}


@app.post("/api/run")
def run(body: Run):
    if any(s.id not in body.code for s in body.steps):
        raise HTTPException(400, "Every step needs code.")
    agents.in_order(body.steps)

    def lines():
        try:
            for event in agents.run(body.steps, body.code, body.tables, body.can_fix):
                yield json.dumps(event) + "\n"
        except llm.NoModel:
            yield json.dumps({"type": "error", **NO_MODEL}) + "\n"
        except Exception as error:  # the stream has started, so report it as an event
            yield json.dumps({"type": "error", "message": str(error)}) + "\n"

    return StreamingResponse(lines(), media_type="application/x-ndjson")


@app.post("/api/port")
def port(body: Code):
    """Translate the pipeline's SQL for a Databricks notebook."""
    return {"code": {k: engine.for_databricks(sql) for k, sql in body.code.items()}}


@app.post("/api/insights")
def insights(body: Question):
    return {"insights": agents.insights(body.tables, body.business)}


@app.post("/api/ask")
def ask(body: Question):
    return agents.ask_data(body.tables, body.question)


@app.post("/api/pitch")
def pitch(body: Pitch):
    return agents.pitch(body.business, body.steps, body.findings)


app.mount("/", StaticFiles(directory=Path(__file__).parent.parent / "web", html=True))
