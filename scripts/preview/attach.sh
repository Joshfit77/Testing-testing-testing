#!/usr/bin/env bash
# Shown in the codespace's terminal when its page is opened: where the preview is, and how the start-up is going.
# It also prints a line every few minutes for up to three hours, so the codespace is not put to sleep for inactivity
# while its owner is using the preview in another tab; after that the normal sleep timer applies again.
cd "$(dirname "$0")/../.."
if [ -n "${CODESPACE_NAME:-}" ]; then
  ORIGIN="https://${CODESPACE_NAME}-3000.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
else
  ORIGIN="http://localhost:3000"
fi
echo
echo "  Narrow Gate Fitness: private preview"
echo "  Open the app:  ${ORIGIN}"
echo "  (Only your GitHub account can open it. The first start takes about 10 to 15 minutes; the page waits by itself.)"
echo
last=""
for i in $(seq 1 36); do
  now="$(sed -n 's/.*"step":"\([^"]*\)","detail":"\([^"]*\)".*/\1 \2/p' .preview/status.json 2>/dev/null)"
  if grep -q '"failed":true' .preview/status.json 2>/dev/null; then
    echo "  The preview could not start: ${now}. Stop this codespace at github.com/codespaces and start it again."
  elif [ "$now" != "$last" ] || [ $((i % 3)) -eq 0 ]; then
    echo "  $(date +%H:%M)  ${now:-Starting}  ${ORIGIN}"
  fi
  last="$now"
  sleep 300
done
echo "  Still here after three hours: the codespace will now sleep when it is not being used. Wake it at github.com/codespaces."
