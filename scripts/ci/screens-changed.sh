#!/usr/bin/env bash
# Reads changed paths, one per line, and prints whether the screenshots run: true when any path
# can change a screen of the Accounts app or the site, or the screenshots themselves.
set -euo pipefail

while IFS= read -r path || [[ -n $path ]]; do
  case "$path" in
    apps/accounts/test/* | apps/accounts/*.md | apps/site/docs/adr/*) ;;
    apps/accounts/* | apps/site/src/pages/* | apps/site/src/components/* | apps/site/src/styles/* | \
      apps/site/src/scripts/* | apps/site/public/* | apps/site/docs/* | apps/site/theme.css | \
      apps/site/blume.config.ts | packages/verify/src/screens.ts | .depot/actions/verify-ui/*)
      echo true
      exit 0
      ;;
  esac
done
echo false
