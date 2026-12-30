FROM python:3.12-alpine
WORKDIR /app
COPY --chmod=0444 app.py .
USER 10001
CMD ["python3","app.py"]
