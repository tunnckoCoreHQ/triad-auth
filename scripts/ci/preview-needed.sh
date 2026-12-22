#!/usr/bin/env bash
# Reads changed paths, one per line, and prints whether a pull request gets a preview and its live
# verification: true when any path can change the deployed apps or the docs that the site serves. Tests,
# CI, release and other repository files cannot.
set -euo pipefail

while IFS= read -r path || [[ -n $path ]]; do
  case "$path" in
    apps/site/docs/adr/* | */test/*) ;;
    apps/site/docs/* | apps/*/src/*)
      echo true
      exit 0
      ;;
    *.md | .depot/* | .changeset/* | scripts/ci/* | infra/* | LICENSE* | .gitignore | oxfmt.config.ts | oxlint.config.ts) ;;
    *)
      echo true
      exit 0
      ;;
  esac
done
echo false
