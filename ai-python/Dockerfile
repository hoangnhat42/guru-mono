# Stage 1: Build dependencies
FROM python:3.13-slim AS builder
WORKDIR /build
COPY pyproject.toml ./
RUN pip install --no-cache-dir --prefix=/install .

# Stage 2: Runtime
FROM python:3.13-slim
RUN apt-get update && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=builder /install /usr/local
COPY src/ ./src/
COPY instructions/ ./instructions/

ENV MODEL_FAST=""
ENV MODEL_DEFAULT=""
ENV MODEL_PREMIUM=""
ENV OPENROUTER_API_KEY=""

EXPOSE 8000
CMD ["uvicorn", "src.main:app", "--host", "0.0.0.0", "--port", "8000", "--log-level", "info"]
