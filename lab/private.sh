#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
exec 9>.vm/dashboard.lock
flock -n 9 || { echo "Lab already running"; exit 1; }
export PATH="$PWD/.tools/bin:$PATH"
if ! .vm/shell true 2>/dev/null; then
  for i in {1..65}; do
    if .vm/shell true 2>/dev/null; then break; fi
    if ! kill -0 "$(cat .vm/lab.pid 2>/dev/null || echo 999999999)" 2>/dev/null; then .vm/start; break; fi
    sleep 2
  done
  for i in {1..60}; do .vm/shell true 2>/dev/null && break; sleep 2; done
fi
for i in {1..60}; do
  addr=$(.vm/shell 'sudo kubectl -n awx get svc command-service -o jsonpath="{.spec.clusterIP}"' 2>/dev/null) && [[ "$addr" == 10.43.* ]] && break
  sleep 2
done
.vm/shell 'sudo kubectl -n awx rollout status deployment command-task --timeout=240s && sudo kubectl -n awx rollout status deployment command-web --timeout=120s'
.vm/shell -N -o ExitOnForwardFailure=yes -L "127.0.0.1:18449:$addr:80" &
tunnel=$!
trap 'kill "$tunnel" 2>/dev/null || true' EXIT
sleep 1
kill -0 "$tunnel"
if [[ ! -s .vm/access ]]; then openssl rand -hex 18 >.vm/access; fi
LAB_PASSWORD=$(cat .vm/access)
AWX_TOKEN=$(.vm/shell 'sudo cat /root/lab-token')
test -n "$LAB_PASSWORD" && test -n "$AWX_TOKEN" || exit 1
for i in {1..60}; do
  if curl -sf --max-time 3 http://127.0.0.1:18449/api/v2/ping/ >/dev/null; then break; fi
  sleep 2
done
export LAB_PASSWORD AWX_TOKEN AWX_URL=http://127.0.0.1:18449 API_PORT=18450 AWX_LAUNCH_ENABLED=1
echo "http://127.0.0.1:18450/automations · admin · password in $PWD/.vm/access"
if [[ -f .vm/alerts ]]; then
  LAB_PERSONAL_SUFFIX=$(cat .vm/alerts)
  LAB_SENDER_SUFFIX=$(cat .vm/sender)
  export LAB_PERSONAL_SUFFIX LAB_SENDER_SUFFIX
  export LAB_ALERTS=1
fi
export SNOW_URL=http://127.0.0.1:18451 DT_LAB_URL=http://127.0.0.1:18451 DT_LAB_TOKEN=simulation
python3 automation-cockpit/lab/fixtures.py &
fixtures=$!
python3 automation-cockpit/lab/events.py &
watcher=$!
(cd automation-cockpit/backend; exec node dist/index.js) &
backend=$!
trap 'kill "$tunnel" "$watcher" "$backend" "$fixtures" 2>/dev/null || true' EXIT
wait "$backend"
.vm/shell 'sudo systemctl poweroff' || true
