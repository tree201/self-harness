#!/usr/bin/env python3
import json
import os
import resource
import subprocess
import sys
import tempfile

MAX_SOURCE_BYTES = 32 * 1024
MAX_OUTPUT_BYTES = 64 * 1024
TIMEOUT_SECONDS = 3

request = json.load(sys.stdin)
source = request.get("source")
if not isinstance(source, str) or len(source.encode()) > MAX_SOURCE_BYTES:
    json.dump({"status": "crash"}, sys.stdout)
    raise SystemExit()

with tempfile.TemporaryDirectory(prefix="self-iteration-") as directory:
    candidate_path = os.path.join(directory, "candidate.py")
    cid_path = os.path.join(directory, "container.cid")
    with open(candidate_path, "w", encoding="utf-8") as candidate_file:
        candidate_file.write(source)
    os.chmod(directory, 0o755)
    os.chmod(candidate_path, 0o444)
    command = [
        "timeout",
        "--signal=KILL",
        str(TIMEOUT_SECONDS),
        "docker",
        "run",
        "--rm",
        "--interactive",
        "--cidfile",
        cid_path,
        "--network",
        "none",
        "--read-only",
        "--cap-drop",
        "ALL",
        "--security-opt",
        "no-new-privileges:true",
        "--pids-limit",
        "16",
        "--memory",
        "64m",
        "--cpus",
        "0.25",
        "--user",
        "10001:10001",
        "--tmpfs",
        "/tmp:rw,noexec,nosuid,nodev,size=4m,mode=700",
        "--mount",
        f"type=bind,source={candidate_path},target=/candidate/candidate.py,readonly",
        "self-iteration-runtime:local",
    ]
    def limit_output():
        resource.setrlimit(resource.RLIMIT_FSIZE, (MAX_OUTPUT_BYTES, MAX_OUTPUT_BYTES))

    try:
        with tempfile.TemporaryFile(mode="w+") as stdout_file, tempfile.TemporaryFile(
            mode="w+"
        ) as stderr_file:
            completed = subprocess.run(
                command,
                input=json.dumps({"input": request.get("input")}, ensure_ascii=False),
                stdout=stdout_file,
                stderr=stderr_file,
                text=True,
                check=False,
                preexec_fn=limit_output,
            )
            stdout_file.seek(0)
            output = stdout_file.read(MAX_OUTPUT_BYTES)
    finally:
        if os.path.exists(cid_path):
            with open(cid_path, encoding="utf-8") as cid_file:
                container_id = cid_file.read().strip()
            if container_id:
                subprocess.run(
                    ["docker", "rm", "--force", container_id],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    check=False,
                )

if completed.returncode == 124 or completed.returncode == -9:
    json.dump({"status": "timeout"}, sys.stdout)
elif completed.returncode != 0:
    json.dump({"status": "crash"}, sys.stdout)
else:
    try:
        payload = json.loads(output)
    except json.JSONDecodeError:
        json.dump({"status": "crash"}, sys.stdout)
    else:
        json.dump({"status": "ok", "value": payload.get("result")}, sys.stdout, ensure_ascii=False)
