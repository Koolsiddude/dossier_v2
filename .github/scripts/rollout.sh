#!/usr/bin/env bash
set -euo pipefail

app=(--name "$APP" --resource-group "$RG" --only-show-errors)
target="$ACR.azurecr.io/dossier@$DIGEST"
suffix="r${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
green="$APP--$suffix"

current_main() {
  test "$(gh api "repos/$GITHUB_REPOSITORY/commits/main" --jq .sha)" = "$GITHUB_SHA"
}

ingress() {
  az containerapp show "${app[@]}" --query properties.configuration -o json |
    jq -e 'select(.activeRevisionsMode == "Multiple" and .ingress.external == true and
                  .ingress.targetPort == 3000 and .ingress.allowInsecure == false) | .ingress'
}

serving() {
  jq -er 'select(all(.traffic[]; .latestRevision != true)) |
    [.traffic[] | select(.weight > 0)] | select(length == 1 and .[0].weight == 100) | .[0].revisionName'
}

revision() {
  az containerapp revision show "${app[@]}" --revision "$1" --query properties -o json
}

smoke() {
  local host=$1
  [[ $host =~ ^[a-z0-9.-]+\.azurecontainerapps\.io$ ]] || return 1
  curl --fail --silent --show-error --max-time 10 --retry 4 --retry-all-errors --retry-max-time 45 \
    "https://$host/api/health" | jq -e '.status == "ok" and .db == "ok"' >/dev/null
}

route() {
  az containerapp ingress traffic set "${app[@]}" --revision-weight "$1=100" "$2=0" -o none || return 1
  test "$(ingress | serving)" = "$1"
}

retire() {
  az containerapp revision deactivate "${app[@]}" --revision "$1" -o none
}

rollback() {
  local code=$? live
  trap - EXIT
  set +e
  live=$(ingress | serving)
  if [[ $live == "$green" ]]; then
    echo "::warning::Restoring $blue"
    if ! route "$blue" "$green" || ! smoke "$host"; then
      echo '::error::Rollback not verified. Both revisions left active for recovery.'
      exit 1
    fi
  elif [[ $live != "$blue" ]]; then
    echo '::error::Unexpected traffic state. Check Azure before retiring either revision.'
    exit 1
  fi
  if revision "$green" >/dev/null 2>&1; then
    retire "$green" || echo "::warning::Check inactive candidate $green"
  fi
  exit "$code"
}

[[ $DIGEST =~ ^sha256:[0-9a-f]{64}$ ]]
current_main
test "$(az acr repository show -n "$ACR" --image "dossier:$GITHUB_SHA" --query digest -o tsv)" = "$DIGEST"
if ! state=$(ingress); then
  echo '::error::First activation requires full Bicep configuration and private smoke checks. No traffic changed.'
  exit 1
fi
blue=$(serving <<< "$state")
host=$(jq -er '.fqdn' <<< "$state")
source=$(revision "$blue")
jq -e '.active and .healthState == "Healthy" and
  any(.template.containers[0].env[]; .name == "DOSSIER_BLUE_GREEN" and .value == "true")' <<< "$source" >/dev/null
if [[ $(jq -r '.template.containers[0].image' <<< "$source") == "$target" ]]; then
  smoke "$host"
  exit 0
fi
smoke "$host"
trap rollback EXIT
trap 'exit 1' INT TERM
az containerapp revision copy "${app[@]}" --from-revision "$blue" --revision-suffix "$suffix" --image "$target" -o none
for attempt in {1..40}; do
  candidate=$(revision "$green")
  if jq -e --arg image "$target" '.active and .healthState == "Healthy" and .template.containers[0].image == $image' <<< "$candidate" >/dev/null; then
    break
  fi
  echo "Waiting for $green ($attempt/40)"
  sleep 10
done
candidate_host=$(jq -er --arg image "$target" 'select(.active and .healthState == "Healthy" and .template.containers[0].image == $image) | .fqdn' <<< "$candidate")
[[ $candidate_host == "$green."* ]]
test "$(ingress | serving)" = "$blue"
smoke "$candidate_host"
current_main
test "$(ingress | serving)" = "$blue"
route "$green" "$blue"
smoke "$host"
trap - EXIT INT TERM
retire "$blue" || { echo "::error::Traffic is on $green but $blue must be deactivated to hand off background jobs"; exit 1; }
printf 'Promoted %s to %s. Previous revision: %s.\n' "$target" "$green" "$blue" >> "$GITHUB_STEP_SUMMARY"