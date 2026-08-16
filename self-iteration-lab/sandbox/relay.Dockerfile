FROM python:3.12.11-slim-bookworm

RUN useradd --create-home --uid 10002 relay

WORKDIR /relay
COPY relay.py /relay/relay.py

USER 10002:10002

ENTRYPOINT ["python", "/relay/relay.py"]
