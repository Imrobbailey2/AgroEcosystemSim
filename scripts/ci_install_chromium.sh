#!/usr/bin/env bash
# Install Playwright's Chromium in CI without apt, then check that its system
# libraries are present.
#
# Run from a directory whose node_modules has Playwright (game/ or
# spikes/scorm-roundtrip/):
#
#   bash "$GITHUB_WORKSPACE/scripts/ci_install_chromium.sh"
#
# Why not `npx playwright install --with-deps chromium`: on the ubuntu-26.04
# runner (December 2026) apt sees only packages.microsoft.com, so the font
# packages that --with-deps asks for cannot be found and the step fails with
# exit code 100. The libraries Chromium needs are already on the image (it
# ships Google Chrome); only fonts are missing, and the tests do not depend on
# them. See docs/increment-4-farm-season-canvas.md, "Resume here".
#
# Fails, with an error annotation, if a Chromium binary is missing a shared
# library. Fallback: set `runs-on: ubuntu-24.04` for the job.
set -euo pipefail

echo "::group::Runner image and apt sources"
echo "Image: ${ImageOS:-unknown} ${ImageVersion:-unknown}"
grep -E '^(PRETTY_NAME|VERSION_CODENAME)=' /etc/os-release || true
for f in /etc/apt/sources.list /etc/apt/sources.list.d/*; do
  [ -f "$f" ] || continue
  echo "--- $f"
  grep -Ev '^[[:space:]]*(#|$)' "$f" || true
done
echo "::endgroup::"

echo "::group::Install Chromium (no apt)"
npx playwright install chromium
echo "::endgroup::"

cache="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/.cache/ms-playwright}"
mapfile -t bins < <(find "$cache" -type f -perm -u+x \
  \( -name chrome -o -name chrome-headless-shell -o -name headless_shell \) | sort)
if [ "${#bins[@]}" -eq 0 ]; then
  echo "::error title=Chromium not found::No Chromium binary under $cache after playwright install."
  exit 1
fi

status=0
for bin in "${bins[@]}"; do
  if ! deps="$(ldd "$bin" 2>&1)"; then
    echo "$deps"
    echo "::error title=Chromium library check failed::ldd could not read $bin."
    status=1
    continue
  fi
  missing="$(grep 'not found' <<<"$deps" || true)"
  if [ -n "$missing" ]; then
    echo "$missing"
    libs="$(sed -E 's/^[[:space:]]*([^[:space:]]+).*/\1/' <<<"$missing" | tr '\n' ' ')"
    echo "::error title=Chromium is missing system libraries::$bin cannot load: ${libs% }. Fallback: runs-on: ubuntu-24.04."
    status=1
  else
    echo "OK, all shared libraries found: $bin"
  fi
done
exit "$status"
