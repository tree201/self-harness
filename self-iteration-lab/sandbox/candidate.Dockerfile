FROM python:3.12.11-slim-bookworm

RUN useradd --create-home --uid 10001 candidate

WORKDIR /candidate
COPY candidate-probe.py /candidate/candidate-probe.py

USER 10001:10001

ENTRYPOINT ["python", "/candidate/candidate-probe.py"]
