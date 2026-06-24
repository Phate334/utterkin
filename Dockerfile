FROM node:24-bookworm-slim

COPY --from=ghcr.io/astral-sh/uv:0.11.24 /uv /uvx /bin/

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_NO_DEV=1 \
    UV_PYTHON_DOWNLOADS=auto \
    PYTHONUNBUFFERED=1 \
    PATH="/app/.venv/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

WORKDIR /app

RUN npm install -g --ignore-scripts @earendil-works/pi-coding-agent

COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv \
    uv python install 3.13 \
    && uv sync --locked --no-install-project

COPY src ./src
COPY pi-models.json /root/.pi/agent/models.json
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --locked

EXPOSE 8080
CMD ["uvicorn", "src.main:app", "--host", "0.0.0.0", "--port", "8080"]
