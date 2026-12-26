# Sketch to pipeline

**[Try the live demo](https://YOUR-USERNAME.github.io/sketch-to-pipeline/)**. It runs the café example in your browser, with AI turned off.

Data pipelines for people who are new in business and don't write code. Describe the business, or bring your own data. Draw boxes and arrows, and the drawing becomes a pipeline that really runs, explains what it found, and repairs itself when the data changes.

![The café example after a run](docs/screenshot.png)

## What it does

- **Draw:** a rough rectangle becomes a step, and a line between two boxes connects them.
- **Suggest:** while you draw, it offers next steps based on the real columns in your data, and says plainly when a step isn't possible.
- **Describe:** say what your business is, and it draws a pipeline with sample data to start from.
- **Bring your data:** CSV or SQLite files, up to 20,000 rows for each table.
- **Insights:** it picks useful questions, answers them from the data, and explains the answers in plain words. You can also ask your own.
- **Explore results:** in Insights, switch between bars, columns, line, pie, dots or a table, save results in the browser, and download a graph (PNG), the numbers (CSV) or one report (HTML). Only graphs that suit the result are offered, so an average never becomes a pie.
- **Catch mistakes:** it marks boxes and arrows that won't work, such as a step with no data, two lists with nothing in common, or an arrow that brings back rows you cleaned out.
- **Pitch:** it writes a one-page explanation of your data system for a partner, a bank or a client.

## How it works

| Agent | Job | AI or plain code |
|---|---|---|
| Adviser | Suggests steps and says what isn't possible | Plain code, in `web/suggest.js` |
| Reader | Puts the steps in order and refuses loops | Plain code |
| Writer | Turns the words in each box into SQL | AI |
| Tester | Runs each step and checks the result | Plain code |
| Fixer | Reads the error and repairs the SQL, at most twice | AI |
| Analyst | Chooses questions and explains the answers | AI, checked by plain code |

The AI writes, and plain code decides. Three rules follow from that:

1. **The database is closed off.** Model-written SQL must be a single `SELECT`. It runs in an in-memory DuckDB with no file or network access, limited memory and a time limit.
2. **Every step is tested.** A step fails if it errors, returns no rows, or gives a column that is completely empty.
3. **Figures must be real.** If an insight mentions a number that isn't in the query result, the sentence is dropped and only the result is shown.

To see a repair, build the café example with a model set up, then press **Break the data**. It renames a column, the way real data changes without warning.

## Run a pipeline on Databricks

After a run, press **Run it on Databricks** to get a SQL notebook. It loads the data, builds each step as a bronze, silver or gold table, and checks each one. In a Databricks workspace, choose **Import**, pick the file, then **Run all**. It runs in your own account, so the app never asks for a token. The free edition is for learning and other non-commercial use.

To use a model hosted on Databricks for the agents, set these in `.env`:

```
LLM_BASE_URL=https://<your-workspace>/ai-gateway/mlflow/v1
LLM_MODEL=<a chat model from your workspace>
LLM_API_KEY=<your access token>
```

The notebook format is tested on Apache Spark. The model settings follow the Databricks documentation and have not been tried on a live workspace.

## Run it

You need Python 3.13.

```bash
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp env.example .env
uvicorn app.main:app --env-file .env
```

Open http://localhost:8000. The café example runs without an AI model. For everything else, set a model in `.env`. The example settings use [Ollama](https://ollama.com), which is free and runs on your own computer. Any service with an OpenAI-style chat API works.

## Put the demo online with GitHub Pages

The page also runs without the Python server, so GitHub Pages can host it for free.

1. In the repository, open **Settings**, then **Pages**.
2. Under **Source**, choose **Deploy from a branch**. Choose **main** and **/ (root)**, then **Save**.
3. Wait a few minutes, then open `https://YOUR-USERNAME.github.io/sketch-to-pipeline/`.

There is no AI key in the public demo. The café example uses SQL, questions, a repair and a pitch saved in `web/demo.js` and `web/app.js`. The database in the browser still runs and checks every query.

## Tests

```bash
pip install -r requirements-dev.txt
python -m pytest
node --test tests/*.test.js
```

The tests use a stand-in for the AI model. They check the code around the model, not how good a model's SQL is.

## Limits

- It is built to run on your own computer. It has no sign-in or usage limits, so add those before putting it on the public internet.
- It can't connect to a live database, run on a schedule, send messages or predict.
- The model is sent table names, column names, a few sample rows and query results. Don't use private data with a hosted model.

## Files

- `app/engine.py` runs and tests the SQL
- `app/agents.py` holds the agents
- `app/llm.py` talks to the model
- `app/main.py` is the web server
- `web/databricks.js` writes the Databricks notebook
- `web/demo.js` holds the saved café answers for the public demo
- `index.html` sends visitors to `web/`
- `web/charts.js` picks and draws the graphs, and writes the CSV and the report
- `web/` is the page. `web/engine.js` can also run everything in the browser with SQLite
- `web/prompts.json` holds every prompt, shared by both versions

Uses [sql.js](https://github.com/sql-js/sql.js) (MIT), included in `web/vendor`.
