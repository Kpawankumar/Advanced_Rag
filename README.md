# Advanced RAG

A private, local workspace for document Q&A, coding assistance, and general chat.

- **Knowledge Assistant** searches PDFs, DOCX, text, Markdown, CSV, JSON, and imported web pages. It supports English OCR, document summaries, and page-linked citations.
- **Coding Assistant** generates, explains, debugs, improves, and reviews code. Select a document to include project references.
- **General AI** handles everyday questions. Chat history is saved locally and supports deleting individual chats.

The application uses React, TypeScript, and Vite on the frontend, FastAPI on the backend, SQLite FTS5 and local Qdrant for retrieval, and Ollama for local generation.

## Requirements

Python 3.11–3.13, Node.js 22.12+, and Ollama. Install Tesseract with the English language data and put it on your PATH if you need scanned PDF OCR. Use one local API process and one ingestion worker.

## Setup

Run from the repository root. The commands below use [uv](https://docs.astral.sh/uv/) and the project lockfiles.

**Windows PowerShell**

```powershell
uv sync --locked --python 3.11
npm.cmd --prefix frontend ci
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

With an existing Python installation and no uv, use `python -m venv .venv` and `./.venv/Scripts/python.exe -m pip install -e .` in place of `uv sync`.

**macOS**

```bash
uv sync --locked --python 3.11
npm --prefix frontend ci
test -e .env || cp .env.example .env
```

Start Ollama if it is stopped. Pull the document model if it is missing, then install the pinned retrieval model files once.

```sh
ollama pull qwen3-vl:2b-instruct
uv run --locked python scripts/prepare_retrieval.py
```

Without uv, run `scripts/prepare_retrieval.py` with the Python executable from `.venv`.

## Configuration

Edit your existing `.env` or refer to [.env.example](.env.example). `ADVANCED_RAG_DATA_DIR` defaults to `data/local` and contains the SQLite database, index, and uploads. `ADVANCED_RAG_OLLAMA_MODEL` selects the document model. `ADVANCED_RAG_OLLAMA_CODE_MODEL` optionally selects a separate pulled Ollama model for General AI and Coding Assistant. If you skip preparing the retrieval models, set `ADVANCED_RAG_RETRIEVAL_ENABLED=false` and `ADVANCED_RAG_DEFAULT_RETRIEVAL_MODE=bm25`.

The development launch binds to localhost and ships with sign-in disabled. The private macOS launcher enables owner authentication. Keep either setup on localhost.

## Run

On Windows, run `& '.\Open Advanced Rag.bat'` from PowerShell. On macOS, run the commands below for development or use [Open Advanced Rag.command](Open%20Advanced%20Rag.command) for the [private installation](docs/PHASE10.md).

In separate terminals, with Ollama running:

```sh
uv run --locked uvicorn omnirag.main:app --host 127.0.0.1 --port 8000
uv run --locked python -m omnirag.worker
npm --prefix frontend run dev
```

In PowerShell, use `npm.cmd` in place of `npm`. For a manual Windows launch without uv, use `./.venv/Scripts/python.exe -m uvicorn omnirag.main:app --host 127.0.0.1 --port 8000` and `./.venv/Scripts/python.exe -m omnirag.worker`.

Open [the workspace](http://127.0.0.1:5173). The private macOS installation serves the built workspace at [port 8000](http://127.0.0.1:8000). Check the [readiness endpoint](http://127.0.0.1:8000/api/v1/readiness) if a service or model is unavailable.

## Use

Choose **Documents** on narrow screens, upload a source, and wait for indexing. In **Knowledge Assistant**, choose a document or search the whole index, then open a citation to inspect the source. Switch modes from the header. Use **New chat** to begin a separate conversation. Open **Chat history** to resume or delete a saved thread.

See [README1.md](README1.md) for architecture, data flow, verification commands, and limitations.



# basic setup for individual server to run
Terminal 1 — Ollama
ollama serve

If Ollama is already running, skip this step.
Terminal 2 — Backend (FastAPI)
uv run --locked uvicorn omnirag.main:app --host 127.0.0.1 --port 8000

Terminal 3 — Ingestion Worker
uv run --locked python -m omnirag.worker

This handles document processing and indexing.
Terminal 4 — Frontend (React)
npm.cmd --prefix frontend run dev

# direct run
& ".\Open Advanced Rag.bat"