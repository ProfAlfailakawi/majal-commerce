#!/usr/bin/env bash
# One-time setup of the Live Activity wake-ups: `bash scripts/setup-live-activity-events.sh`, after the merged server is
# deployed. Safe to run again: it creates only what is missing. Free tier only: Cloud Tasks' first million operations a
# month are free; there is no Scheduler job, no min-instance and no always-on CPU.
#   - Cloud Tasks: the server books one wake-up at the next moment that matters (a sale opening, an hour before a
#     followed launch, every few minutes while a counted card is up). Each call is signed with the trigger account's
#     OIDC token; /api/v1/live-activity/wake accepts that account only.
# It touches no payment, cart, checkout or order code and reads no data.
set -euo pipefail
PROJECT="${PROJECT:-tebyan-clean-2026-5f13b}"
REGION="${REGION:-europe-west2}"
SERVICE="${SERVICE:-majal-app}"
ACCOUNT_FLAG=()
[ -n "${GCLOUD_ACCOUNT:-}" ] && ACCOUNT_FLAG=(--account="$GCLOUD_ACCOUNT")
QUEUE=majal-live-wake
SA_NAME=majal-live-trigger
SA="$SA_NAME@$PROJECT.iam.gserviceaccount.com"
G=(gcloud ${ACCOUNT_FLAG[@]+"${ACCOUNT_FLAG[@]}"})

CURRENT="$("${G[@]}" run services describe "$SERVICE" --project="$PROJECT" --region="$REGION" --format=json)"
RUNTIME_SA="$(python3 -c 'import json,sys; print(json.load(sys.stdin)["spec"]["template"]["spec"].get("serviceAccountName",""))' <<<"$CURRENT")"
[ -n "$RUNTIME_SA" ] || RUNTIME_SA="$("${G[@]}" projects describe "$PROJECT" --format='value(projectNumber)')-compute@developer.gserviceaccount.com"

"${G[@]}" services enable cloudtasks.googleapis.com --project="$PROJECT"

# Its own identity; the server accepts no other. It may call this service.
"${G[@]}" iam service-accounts describe "$SA" --project="$PROJECT" >/dev/null 2>&1 || {
  "${G[@]}" iam service-accounts create "$SA_NAME" --project="$PROJECT" --display-name="Majal Live Activity wake-ups"
  sleep 20 # a new account takes a moment to be known to IAM
}
# The public site accepts unauthenticated calls, so no invoker binding is needed; the route checks the token itself.

"${G[@]}" tasks queues describe "$QUEUE" --project="$PROJECT" --location="$REGION" >/dev/null 2>&1 ||
  "${G[@]}" tasks queues create "$QUEUE" --project="$PROJECT" --location="$REGION" --max-attempts=3 \
    --max-concurrent-dispatches=1 --max-dispatches-per-second=1

# The server books the task: it may add to this queue only, and sign the task as the trigger account.
"${G[@]}" tasks queues add-iam-policy-binding "$QUEUE" --project="$PROJECT" --location="$REGION" \
  --member="serviceAccount:$RUNTIME_SA" --role=roles/cloudtasks.enqueuer >/dev/null
"${G[@]}" iam service-accounts add-iam-policy-binding "$SA" --project="$PROJECT" \
  --member="serviceAccount:$RUNTIME_SA" --role=roles/iam.serviceAccountUser >/dev/null

WAKE_QUEUE="projects/$PROJECT/locations/$REGION/queues/$QUEUE"
# The wake-up goes to the service's own *.run.app address, not the Hosting URL: Hosting's rewrite times out at 60 seconds and
# its header forwarding is unverified. That host is part of LIVE_EVENTS_HOSTS below, and is the token's audience.
SITE="$(python3 -c '
import json, sys
d = json.load(sys.stdin)
env = {e["name"]: e.get("value") for c in d["spec"]["template"]["spec"]["containers"] for e in c.get("env", [])}
print((env.get("APP_URL") or d["status"]["url"]).rstrip("/"))
' <<<"$CURRENT")"
RUN_URL="$(python3 -c 'import json,sys; print(json.load(sys.stdin)["status"]["url"].rstrip("/"))' <<<"$CURRENT")"
WAKE_URL="$RUN_URL/api/v1/live-activity/wake"
# Every host the service answers on: the token's audience must be on one of them.
HOSTS="$(python3 -c '
import json, sys
from urllib.parse import urlparse
d = json.load(sys.stdin)
urls = [d["status"]["url"], sys.argv[1]] + json.loads(d["metadata"].get("annotations", {}).get("run.googleapis.com/urls", "[]"))
print("|".join(sorted({urlparse(u).netloc for u in urls})))
' "$SITE" <<<"$CURRENT")"
WANTED=("LIVE_TASKS_QUEUE=$WAKE_QUEUE" "LIVE_WAKE_URL=$WAKE_URL" "LIVE_TRIGGER_SA=$SA" "LIVE_EVENTS_HOSTS=$HOSTS")
# An update makes a new revision, so it is skipped when the values are all there. Traffic is not moved by hand here.
if ! python3 -c '
import json, sys
env = {e["name"]: e.get("value") for c in json.load(sys.stdin)["spec"]["template"]["spec"]["containers"] for e in c.get("env", [])}
sys.exit(0 if all(env.get(k) == v for k, v in (a.split("=", 1) for a in sys.argv[1:])) else 1)
' "${WANTED[@]}" <<<"$CURRENT"; then
  "${G[@]}" run services update "$SERVICE" --project="$PROJECT" --region="$REGION" \
    --update-env-vars="^;^$(IFS=';'; echo "${WANTED[*]}")"
fi
echo "Done. Undo with: gcloud tasks queues delete $QUEUE --location=$REGION; gcloud iam service-accounts delete $SA"
