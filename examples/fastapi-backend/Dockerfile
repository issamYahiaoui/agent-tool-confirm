# Build context: repository root.  docker build -f examples/fastapi-backend/Dockerfile .
FROM python:3.12-slim
RUN pip install --no-cache-dir "uv>=0.11,<0.12"
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
WORKDIR /repo
COPY python python
COPY examples/fastapi-backend examples/fastapi-backend
WORKDIR /repo/examples/fastapi-backend
RUN uv sync --frozen --no-dev
RUN useradd --create-home app
USER app
ENV PATH="/repo/examples/fastapi-backend/.venv/bin:$PATH"
EXPOSE 3002
HEALTHCHECK --interval=5s --timeout=3s --retries=10 CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:3002/health')"
CMD ["uvicorn", "countersign_example.main:app", "--host", "0.0.0.0", "--port", "3002"]
