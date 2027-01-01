FROM python:3.12-slim AS deps
WORKDIR /app
COPY requirements.txt .
RUN --mount=type=secret,id=corp_ca if [ -f /run/secrets/corp_ca ]; then export PIP_CERT=/run/secrets/corp_ca; fi; \
    pip install --prefix=/install --no-cache-dir --only-binary=:all: -r requirements.txt
FROM python:3.12-slim
WORKDIR /app
COPY --from=deps /install/ /usr/local/
COPY --chmod=0444 *.py ./
USER 10001
CMD ["python","-B","-m","uvicorn","app:app","--host","0.0.0.0","--port","8081","--no-access-log","--limit-concurrency","64","--timeout-keep-alive","5"]
