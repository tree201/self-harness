import json
import sys
import urllib.request

payload = json.load(sys.stdin)
request = urllib.request.Request(
    "http://relay:8080/responses",
    data=json.dumps(payload).encode(),
    headers={"Content-Type": "application/json"},
    method="POST",
)
with urllib.request.urlopen(request, timeout=150) as response:
    sys.stdout.buffer.write(response.read())
