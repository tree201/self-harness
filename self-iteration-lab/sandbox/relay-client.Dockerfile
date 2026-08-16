FROM python:3.12.11-slim-bookworm

RUN useradd --create-home --uid 10003 client

WORKDIR /client
COPY relay-client.py /client/relay-client.py

USER 10003:10003

ENTRYPOINT ["python", "/client/relay-client.py"]
