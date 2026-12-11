# Advanced RAG technical guide

## Services and storage

The browser sends same-origin requests to `/api/v1`. In development, Vite proxies those requests to FastAPI. The private macOS launcher serves the production frontend from FastAPI and enables single-owner sign-in. The API owns local Qdrant and its indexing thread. The separate worker claims queued PDF jobs from SQLite, runs extraction with a deadline, and records status and extraction metadata. Run one API and one worker per workspace.

The path in `ADVANCED_RAG_DATA_DIR` contains `omnirag.sqlite3`, the `qdrant/` collection, original PDFs in `uploads/`, and an `auth/` directory when enabled. SQLite holds document metadata, indexed text, page extraction records, vector jobs, document summaries, conversation titles, and completed question/response payloads. Non-PDF file and URL ingestion persist extracted text and metadata. A ready text or web source opens its indexed passage text in the citation viewer.

Schema 6 assigns existing saved runs to individual conversations and keeps their response payloads. New follow-ups reference the original conversation. The UI restores the recent exchanges when reopening a thread. A confirmed delete cascades to all its saved runs in one SQLite transaction. A request still generating when its chat is deleted cannot recreate it. Document removal is separate and removes stored PDF data, text, page metadata, summaries, search entries, and local vector points.

## General AI

General AI accepts text questions and up to two recent question/answer pairs from the current chat. The API builds a general assistant prompt and sends those fields to the configured text provider. With Ollama it uses `ADVANCED_RAG_OLLAMA_CODE_MODEL` if configured, otherwise `ADVANCED_RAG_OLLAMA_MODEL` (default `qwen3-vl:2b-instruct`). General AI uses pretrained model knowledge. It has no document retrieval, live web search, tool execution, or real-time data feed. It returns plain text to the browser after generation and saves the submitted question and response in SQLite.

```mermaid
flowchart LR
    Question["Text question and recent exchanges"] --> Prompt["General assistant prompt"]
    Prompt --> TextModel["Configured text provider"]
    TextModel --> Save["Save the completed exchange in SQLite"]
    Save --> UI["Display the answer"]
```

## Knowledge Assistant

1. **Ingest.** Upload PDF, DOCX, TXT, Markdown, CSV, or JSON, or import a public HTTP(S) web page. PDF jobs run through the worker. The extractor reads native text and can run English Tesseract OCR on scanned pages or sparse pages with a large image. Text files and imported pages get synthetic page numbers. The HTTP import checks public destinations and redirects and applies size and time limits.
2. **Index.** The app normalizes whitespace and saves page-linked chunks with character overlap. SQLite FTS5 stores the keyword index. The API indexes tokenizer-bounded windows in local Qdrant using the pinned embedding model. `models/retrieval.lock.json` records the model files and checksums. The source of record for text and provenance is SQLite.
3. **Retrieve.** Keyword search uses BM25. Semantic search uses embedded similarity and maps window hits to current SQLite chunks. Hybrid search fuses BM25 and semantic ranks. Hybrid + reranking applies a local cross-encoder to candidate windows. The API reuses its loaded ONNX sessions, caches a bounded number of query embeddings and content-keyed reranker scores, and rechecks live document scope and source hashes. Whole-document overview questions sample in reading order. Section summaries use targeted retrieval.
4. **Generate and verify.** `ADVANCED_RAG_OLLAMA_MODEL` receives the question, retrieved passages, and relevant recent exchanges where applicable. Brief overview and section-summary answers select exact excerpts by short IDs. The server resolves those IDs to indexed text and the original page. Factual answers use structured claims and copied quotes. Verification checks quote provenance, lexical support, numbers, and subject and record constraints. Unsupported claims can be discarded individually. Answers are returned only after verification. There is no public stream of unverified tokens.
5. **Show results.** The UI displays verified claims, citation quotes, and the original PDF page or indexed text. The API distinguishes no passage, an unsupported question, a document choice, and a generation or validation failure. The separate summary feature saves an overview and optional section notes, links key points to pages, and reports partial coverage.

```mermaid
flowchart LR
    Sources["Files or imported web page"] --> Ingest["Extract, normalize and chunk"]
    Ingest --> SQLite["SQLite, FTS5 and source metadata"]
    Ingest --> Qdrant["Local embeddings and Qdrant"]
    Question["Question, selected scope and recent exchanges"] --> Retrieve["Retrieve or sample in reading order"]
    SQLite --> Retrieve
    Qdrant --> Retrieve
    Retrieve --> Ollama["Ollama document model"]
    Ollama --> Validate["Verify claims and citations"]
    Validate --> Answer["Save run and return answer or status"]
```

Lexical verification is not semantic entailment. A citation can still require human interpretation, especially after OCR. The pipeline treats tables, CSV, and multi-column layouts as text for retrieval. It does not interpret charts or images or execute numerical queries. The extractive answer mode remains available through `ADVANCED_RAG_ANSWER_MODE=extractive`.

## Coding Assistant

Coding Assistant accepts text requests with an optional pasted code snippet, language, and error output or traceback. It can generate, explain, debug, improve, or review code and can infer a task. The API builds a task-specific prompt with up to two recent exchanges. With document scope, it also retrieves BM25 passages and lists the sections supplied to the model. That source list describes model context. It does not certify individual lines of generated code.

The model follows the same provider settings as General AI. With no retrieved passages it answers from pretrained knowledge. The server saves the completed run in SQLite and the UI renders text and fenced code with a copy action. Generated and submitted code are treated as text and never executed by this application.

```mermaid
flowchart LR
    Request["Question, optional code/error and recent exchanges"] --> Prompt["Coding task prompt"]
    Scope["Optional document scope"] --> BM25["Retrieve project references"]
    BM25 --> Prompt
    Prompt --> TextModel["Configured text provider"]
    TextModel --> Answer["Save run and return answer with source list"]
```

## Privacy, configuration and verification

- Ollama and the embedding and reranking models run locally with the documented defaults. Installing pinned retrieval models downloads model files. Importing a web page makes an outbound request to its public URL and accepted redirects.
- If you explicitly configure OpenRouter with `ADVANCED_RAG_CODE_PROVIDER=openrouter`, General AI and Coding Assistant send their prompt, recent exchanges, and any included code, errors, and retrieved coding excerpts to that provider. Knowledge Assistant still uses its configured Ollama endpoint. Keep that endpoint on loopback to keep document generation local.
- The installed owner mode protects private API routes with a session cookie and requires CSRF protection for writes. Development mode relies on loopback binding. Keep local database and backup files private.
- The project separates `backend/omnirag/`, `frontend/src/`, `tests/` (Python), `frontend/tests/` (browser), `scripts/` (setup and maintenance), and `data/` (ignored runtime files). Historical evaluations, fixtures, and deployment details remain in [docs](docs/) and [evaluation](evaluation/).

From the repository root, run:

```sh
uv run --locked ruff check backend scripts tests
uv run --locked pytest -q
npm --prefix frontend run build
npm --prefix frontend exec -- playwright install chromium
uv run --locked python scripts/browser_tests.py
```

The browser harness uses temporary storage. It tests against the configured local Ollama by default. Pass `--no-model` to skip inference cases. On Windows, use `npm.cmd` or the Python executable in `.venv` as shown in [README.md](README.md).
