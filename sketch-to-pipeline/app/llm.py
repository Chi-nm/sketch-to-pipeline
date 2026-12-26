"""Talks to any model behind an OpenAI-style chat API, such as Ollama on your own computer."""
import json
import os
import re
from pathlib import Path

import httpx

PROMPTS = json.loads((Path(__file__).parent.parent / "web" / "prompts.json").read_text())


class NoModel(Exception):
    """No model is set up or running, so only the saved example can run."""


class ModelError(Exception):
    pass


def settings():
    return {
        "url": os.getenv("LLM_BASE_URL", "").rstrip("/"),
        "model": os.getenv("LLM_MODEL", ""),
        "key": os.getenv("LLM_API_KEY", ""),
    }


def fill(name, **values):
    values["rules"] = PROMPTS["rules"]["duckdb"]
    return re.sub(r"\$(\w+)", lambda m: str(values.get(m[1], m[0])), PROMPTS[name])


def read_json(text):
    """Models sometimes wrap JSON in a code fence or a sentence, so find the object."""
    start, end = text.find("{"), text.rfind("}")
    try:
        return json.loads(text[start : end + 1])
    except ValueError as error:
        raise ModelError("The model did not answer in the right format. Try again.") from error


def ask(name, **values):
    config = settings()
    if not config["url"] or not config["model"]:
        raise NoModel()
    headers = {"Authorization": f"Bearer {config['key']}"} if config["key"] else {}
    body = {"model": config["model"], "messages": [{"role": "user", "content": fill(name, **values)}]}
    try:
        reply = httpx.post(f"{config['url']}/chat/completions", json=body, headers=headers, timeout=180)
        reply.raise_for_status()
        return read_json(reply.json()["choices"][0]["message"]["content"] or "")
    except httpx.ConnectError as error:
        raise NoModel() from error
    except httpx.HTTPStatusError as error:
        raise ModelError(f"The model service answered with error {error.response.status_code}.") from error
    except (httpx.HTTPError, KeyError, IndexError, TypeError, ValueError) as error:
        raise ModelError("The model took too long or gave an answer the app can't read. Try again.") from error
