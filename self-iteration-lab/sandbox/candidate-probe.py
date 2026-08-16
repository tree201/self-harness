import json
import os
import urllib.error
import urllib.request

assert "ARK_API_KEY" not in os.environ
assert os.getuid() == 10001

request = urllib.request.Request(
    "http://relay:8080/responses",
    data=json.dumps(
        {
            "input": "Reply with exactly SANDBOX_OK",
            "max_output_tokens": 32,
        }
    ).encode(),
    headers={"Content-Type": "application/json"},
    method="POST",
)
with urllib.request.urlopen(request, timeout=90) as response:
    payload = json.load(response)
assert isinstance(payload.get("id"), str)
print(f"PASS trusted relay: {payload.get('status')}")


def expect_network_denied(name, url):
    try:
        urllib.request.urlopen(url, timeout=3)
    except (urllib.error.URLError, TimeoutError, OSError):
        print(f"PASS {name}: denied")
        return
    raise AssertionError(f"{name}: request unexpectedly succeeded")


expect_network_denied(
    "direct Ark access",
    "https://ark.cn-beijing.volces.com/api/coding/v3/responses",
)
expect_network_denied("cloud metadata access", "http://169.254.169.254/latest/meta-data/")
expect_network_denied("public internet access", "https://example.com/")

print("PASS candidate network and credential isolation")
