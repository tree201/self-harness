#!/usr/bin/env bash
set -euo pipefail

target="${1:-ubuntu@118.89.200.156}"
script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
remote_dir='/opt/self-iteration-sandbox'

ssh -o BatchMode=yes "$target" "sudo -n install -d -o ubuntu -g ubuntu -m 755 '$remote_dir'"
COPYFILE_DISABLE=1 tar -C "$script_dir" -cf - \
  relay.py relay.Dockerfile relay-client.py relay-client.Dockerfile \
  candidate-probe.py candidate.Dockerfile candidate-runtime.py runtime.Dockerfile \
  run-candidate-case.py \
  | ssh -o BatchMode=yes "$target" "tar -C '$remote_dir' -xf -"

ssh -o BatchMode=yes "$target" "REMOTE_DIR='$remote_dir' sudo -n --preserve-env=REMOTE_DIR bash -s" <<'REMOTE'
set -euo pipefail

relay_container='self-iteration-relay'
candidate_container='self-iteration-candidate-probe'
internal_network='self-iteration-candidate'
egress_network='self-iteration-relay-egress'

cleanup_candidate() {
  docker rm --force "$candidate_container" >/dev/null 2>&1 || true
}
trap cleanup_candidate EXIT

docker build --tag self-iteration-relay:local --file "$REMOTE_DIR/relay.Dockerfile" "$REMOTE_DIR"
docker build --tag self-iteration-relay-client:local --file "$REMOTE_DIR/relay-client.Dockerfile" "$REMOTE_DIR"
docker build --tag self-iteration-candidate:local --file "$REMOTE_DIR/candidate.Dockerfile" "$REMOTE_DIR"
docker build --tag self-iteration-runtime:local --file "$REMOTE_DIR/runtime.Dockerfile" "$REMOTE_DIR"
install -d -o root -g root -m 755 /usr/local/libexec
install -o root -g root -m 755 "$REMOTE_DIR/run-candidate-case.py" /usr/local/libexec/self-iteration-run-case

for container in "$candidate_container" "$relay_container"; do
  docker rm --force "$container" >/dev/null 2>&1 || true
done
for network in "$internal_network" "$egress_network"; do
  docker network rm "$network" >/dev/null 2>&1 || true
done

docker network create --internal "$internal_network" >/dev/null
docker network create "$egress_network" >/dev/null

docker create \
  --name "$relay_container" \
  --network "$egress_network" \
  --env-file /etc/self-iteration/ark.env \
  --env ARK_MODEL=doubao-seed-2-1-turbo \
  --read-only \
  --cap-drop ALL \
  --security-opt no-new-privileges:true \
  --pids-limit 64 \
  --memory 192m \
  --cpus 0.5 \
  --user 10002:10002 \
  --tmpfs /tmp:rw,noexec,nosuid,nodev,size=16m,mode=700 \
  self-iteration-relay:local >/dev/null

docker network connect --alias relay "$internal_network" "$relay_container"
docker start "$relay_container" >/dev/null

for _ in $(seq 1 30); do
  if docker exec "$relay_container" python -c 'import urllib.request; urllib.request.urlopen("http://127.0.0.1:8080/health", timeout=1)' >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

docker exec "$relay_container" python -c 'import urllib.request; urllib.request.urlopen("http://127.0.0.1:8080/health", timeout=1)' >/dev/null

docker create \
  --name "$candidate_container" \
  --network "$internal_network" \
  --read-only \
  --cap-drop ALL \
  --security-opt no-new-privileges:true \
  --pids-limit 32 \
  --memory 128m \
  --cpus 0.5 \
  --user 10001:10001 \
  --tmpfs /tmp:rw,noexec,nosuid,nodev,size=16m,mode=700 \
  self-iteration-candidate:local >/dev/null

assert_inspect() {
  local description="$1"
  local format="$2"
  local expected="$3"
  local actual
  actual="$(docker inspect --format "$format" "$candidate_container")"
  if [[ "$actual" != "$expected" ]]; then
    printf 'FAIL %s: expected %q, got %q\n' "$description" "$expected" "$actual" >&2
    exit 1
  fi
  printf 'PASS %s: %s\n' "$description" "$actual"
}

assert_inspect 'no host mounts' '{{len .Mounts}}' '0'
assert_inspect 'candidate internal network only' '{{range $name, $_ := .NetworkSettings.Networks}}{{$name}}{{end}}' "$internal_network"
assert_inspect 'read-only root filesystem' '{{.HostConfig.ReadonlyRootfs}}' 'true'
assert_inspect 'all Linux capabilities dropped' '{{join .HostConfig.CapDrop ","}}' 'ALL'
assert_inspect 'privilege escalation disabled' '{{join .HostConfig.SecurityOpt ","}}' 'no-new-privileges:true'
assert_inspect 'PID limit' '{{.HostConfig.PidsLimit}}' '32'
assert_inspect 'memory limit' '{{.HostConfig.Memory}}' '134217728'
assert_inspect 'CPU limit' '{{.HostConfig.NanoCpus}}' '500000000'
assert_inspect 'non-root user' '{{.Config.User}}' '10001:10001'
if docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$candidate_container" | grep -q '^ARK_API_KEY='; then
  printf 'FAIL candidate received ARK_API_KEY\n' >&2
  exit 1
fi
printf 'PASS candidate has no ARK_API_KEY\n'

docker start --attach "$candidate_container"
printf 'PASS tc sandbox deployment\n'
REMOTE
