FROM python:3.11-slim-bookworm
COPY --from=ghcr.io/astral-sh/uv:0.9.18 /uv /usr/local/bin/uv
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr-eng tesseract-ocr \
    && rm -rf /var/lib/apt/lists/*
COPY pyproject.toml uv.lock ./
COPY backend ./backend
COPY models ./models
RUN uv sync --locked --no-dev --no-editable
COPY scripts/start-render.sh ./scripts/start-render.sh
ENV PATH="/app/.venv/bin:$PATH" PYTHONUNBUFFERED=1
CMD ["bash", "scripts/start-render.sh"]
