#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
root=$PWD
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
sed -e "s|<head>|<head><base href=\"https://$(cat CNAME)/press/\">|" \
    -e "s|href=\"../assets/style.css\"|href=\"file://$root/assets/style.css\"|" \
    -e "s|src=\"../assets/|src=\"file://$root/assets/|" \
    press/index.html > "$tmp/index.html"
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless --disable-gpu \
  --allow-file-access-from-files --no-pdf-header-footer \
  --print-to-pdf="$root/press/luke-palmer-press.pdf" "file://$tmp/index.html" 2>/dev/null
