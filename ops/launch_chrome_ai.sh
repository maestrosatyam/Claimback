#!/usr/bin/env bash
# Opens Chrome with a clean, separate profile and the command-line switches that enable the built-in on-device model
# (Prompt API / Gemini Nano), then loads the Claimback device check. This does NOT touch your normal Chrome profile.
# A web page cannot change Chrome flags or settings itself; this is the closest to "one click".
# Usage: ops/launch_chrome_ai.sh URL   (the address of your deployed /probe.html)
set -euo pipefail
URL=${1:?usage: ops/launch_chrome_ai.sh URL}
CHROME=$(command -v google-chrome-stable || command -v google-chrome || command -v chrome || true)
[ -n "$CHROME" ] || { echo "Chrome not found on PATH. Install Google Chrome (not Chromium) 139+ first." >&2; exit 1; }
PROFILE=${CLAIMBACK_CHROME_PROFILE:-$HOME/.claimback-chrome-profile}
mkdir -p "$PROFILE"
echo "Using $("$CHROME" --version) with profile $PROFILE"
echo "Needs ~22 GB free disk on this drive: $(df -h "$PROFILE" | tail -1 | awk '{print $4 " free"}')"
exec "$CHROME" --user-data-dir="$PROFILE" --no-first-run --no-default-browser-check \
  --enable-features="PromptAPIForGeminiNano,PromptAPIForGeminiNanoMultimodalInput,OptimizationGuideOnDeviceModel:BypassPerfRequirement/true" \
  "$URL" "chrome://on-device-internals"
