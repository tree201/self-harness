FROM python:3.12.11-slim-bookworm

RUN useradd --create-home --uid 10001 candidate

WORKDIR /runtime
COPY candidate-runtime.py /runtime/candidate-runtime.py

USER 10001:10001

ENTRYPOINT ["python", "/runtime/candidate-runtime.py"]
