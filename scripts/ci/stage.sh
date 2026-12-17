set -euo pipefail

case "$1" in
  prod) host=triad-auth.wgw.lol ;;
  nightly) host=nightly.triad-auth.wgw.lol ;;
  *)
    [[ $1 =~ ^pr-[1-9][0-9]*$ ]] || exit 1
    host="$1.nightly.triad-auth.wgw.lol"
    ;;
esac
{
  echo "STAGE=$1"
  echo "PUBLIC_ACCOUNTS_ORIGIN=https://app.$host"
  echo "VITE_AUTH_ORIGIN=https://$host"
} >> "$GITHUB_ENV"
