import json
import os
import threading
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ARK_API_KEY = os.environ["ARK_API_KEY"]
ARK_URL = "https://ark.cn-beijing.volces.com/api/coding/v3/responses"
MODEL = os.environ.get("ARK_MODEL", "doubao-seed-2-1-turbo")
MAX_BODY_BYTES = 64 * 1024
MAX_OUTPUT_TOKENS = 4096
REQUEST_TIMEOUT_SECONDS = 120
concurrency = threading.BoundedSemaphore(2)


class RelayHandler(BaseHTTPRequestHandler):
    server_version = "self-iteration-relay"

    def do_GET(self):
        if self.path == "/health":
            self.send_json(200, {"status": "ok", "model": MODEL})
            return
        self.send_json(404, {"error": "not found"})

    def do_POST(self):
        if self.path != "/responses":
            self.send_json(404, {"error": "not found"})
            return
        length = int(self.headers.get("content-length", "0"))
        if length <= 0 or length > MAX_BODY_BYTES:
            self.send_json(413, {"error": "request body rejected"})
            return
        try:
            payload = json.loads(self.rfile.read(length))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self.send_json(400, {"error": "invalid JSON"})
            return
        if not isinstance(payload, dict) or "input" not in payload:
            self.send_json(400, {"error": "input is required"})
            return
        max_output_tokens = payload.get("max_output_tokens", MAX_OUTPUT_TOKENS)
        if (
            isinstance(max_output_tokens, bool)
            or not isinstance(max_output_tokens, int)
            or max_output_tokens <= 0
        ):
            self.send_json(400, {"error": "max_output_tokens must be a positive integer"})
            return
        request_payload = {
            "model": MODEL,
            "input": payload["input"],
            "max_output_tokens": min(max_output_tokens, MAX_OUTPUT_TOKENS),
            "reasoning": {"effort": "minimal"},
        }
        if "instructions" in payload:
            request_payload["instructions"] = payload["instructions"]
        if not concurrency.acquire(blocking=False):
            self.send_json(429, {"error": "relay concurrency limit reached"})
            return
        try:
            request = urllib.request.Request(
                ARK_URL,
                data=json.dumps(request_payload).encode(),
                headers={
                    "Authorization": f"Bearer {ARK_API_KEY}",
                    "Content-Type": "application/json",
                },
                method="POST",
            )
            try:
                with urllib.request.urlopen(request, timeout=REQUEST_TIMEOUT_SECONDS) as response:
                    body = response.read()
                    self.send_response(response.status)
                    self.send_header("content-type", "application/json")
                    self.send_header("content-length", str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)
            except urllib.error.HTTPError as error:
                body = error.read()
                self.send_response(error.code)
                self.send_header("content-type", "application/json")
                self.send_header("content-length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            except (TimeoutError, urllib.error.URLError):
                self.send_json(502, {"error": "model upstream unavailable"})
        finally:
            concurrency.release()

    def log_message(self, format, *args):
        print(f"relay {self.address_string()} {format % args}", flush=True)

    def send_json(self, status, payload):
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


ThreadingHTTPServer(("0.0.0.0", 8080), RelayHandler).serve_forever()
