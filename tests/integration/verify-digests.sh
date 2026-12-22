#!/bin/sh
# verify-digests.sh [lock]: independent check of every digest in the image lock, by TWO separate methods:
#   1. docker buildx imagetools inspect (Docker's client), and
#   2. the registry's own HTTP API (anonymous token + HEAD on the manifest; Docker-Content-Digest header).
# Read-only: nothing is pulled, started or written. Prints MATCH or MISMATCH per image; exits non-zero on any problem.
# Run it on a machine other than the one that filled the lock, by a different person, for independent verification.
set -eu
LOCK=${1:-.github/workflow-drafts/supabase-images.lock}
ACCEPT='application/vnd.oci.image.index.v1+json,application/vnd.docker.distribution.manifest.list.v2+json,application/vnd.oci.image.manifest.v1+json,application/vnd.docker.distribution.manifest.v2+json'
node tests/integration/image-lock.mjs check "$LOCK"
rows=$(mktemp)
trap 'rm -f "$rows"' EXIT
fail=0; n=0
grep -v '^\s*#' "$LOCK" | grep -v '^\s*$' > "$rows"
while read -r name tag want; do
  n=$((n+1))
  case "$want" in sha256:[0-9a-f]*) [ ${#want} -eq 71 ] || { echo "BAD   $name $tag: malformed digest"; fail=1; continue; } ;;
    *) echo "BAD   $name $tag: $want"; fail=1; continue ;; esac
  tries=0
  until manifest=$(docker buildx imagetools inspect "public.ecr.aws/supabase/$name:$tag" --format '{{json .Manifest.Digest}}'); do
    tries=$((tries+1))
    [ "$tries" -lt 4 ] || exit 1
    sleep 10
  done
  a=$(printf '%s' "$manifest" | tr -d '"')
  sleep 4
  tok=$(curl --retry 4 -fsS "https://public.ecr.aws/token/?scope=repository:supabase/$name:pull" | sed -E 's/.*"token":"([^"]+)".*/\1/')
  b=$(curl --retry 4 -fsSI -H "Authorization: Bearer $tok" -H "Accept: $ACCEPT" "https://public.ecr.aws/v2/supabase/$name/manifests/$tag" \
      | tr -d '\r' | awk -F': ' 'tolower($1)=="docker-content-digest"{print $2}')
  if [ "$a" = "$want" ] && [ "$b" = "$want" ]; then echo "MATCH $name $tag $want"
  else echo "MISMATCH $name $tag lock=$want buildx=$a registry-api=$b"; fail=1; fi
  sleep 4
done < "$rows"
[ "$n" -eq 7 ] || { echo "Expected 7 images, found $n"; fail=1; }
[ $fail -eq 0 ] && echo "All $n digests verified by both methods." || { echo "Verification FAILED"; exit 1; }
