#!/usr/bin/env bash
# Checks that a universal jobleft.app runs on Apple silicon AND on Intel: every Mach-O file in the bundle has code
# for arm64 and x86_64. The shell (Contents/MacOS/jobleft) and the Node sidecar (Contents/MacOS/node) must each be
# one universal file (lipo -archs: x86_64 arm64). A file in a folder of one architecture (onnxruntime-node's
# bin/napi-v6/darwin/arm64 and darwin/x64, where Node picks the folder of process.arch) needs only that architecture,
# and both folders must be there. Reads only; changes nothing.
#
# Usage: apps/shell/scripts/check-macos-archs.sh <jobleft.app>
set -euo pipefail
APP="${1:?jobleft.app}"
[ -d "$APP/Contents/MacOS" ] || { echo "Not an app bundle: $APP" >&2; exit 1; }
archs() { lipo -archs "$1" 2>/dev/null | tr ' ' '\n' | sort | tr '\n' ' ' | sed 's/ $//'; }
fail=0
bad() { echo "FAIL  $*" >&2; fail=1; }

for f in jobleft node; do
  a="$(archs "$APP/Contents/MacOS/$f")"
  if [ "$a" = "arm64 x86_64" ]; then echo "ok    Contents/MacOS/$f: $a"; else bad "Contents/MacOS/$f: '${a:-not Mach-O}', expected arm64 x86_64"; fi
done

ORT="$APP/Contents/Resources/server/node_modules/onnxruntime-node/bin/napi-v6/darwin"
for d in arm64 x64; do
  [ -f "$ORT/$d/onnxruntime_binding.node" ] || bad "no onnxruntime binding in .../onnxruntime-node/bin/napi-v6/darwin/$d"
done

n=0
while IFS= read -r -d '' f; do
  file -b "$f" | grep -q "Mach-O" || continue
  n=$((n + 1))
  rel="${f#"$APP"/}"
  a="$(archs "$f")"
  case "$rel" in
    */darwin/arm64/*) want="arm64" ;;
    */darwin/x64/*) want="x86_64" ;;
    *) want="arm64 x86_64" ;;
  esac
  miss=""
  for w in $want; do
    case " $a " in *" $w "*) ;; *) miss="$miss $w" ;; esac
  done
  if [ -n "$miss" ]; then bad "$rel: '$a' has no code for$miss"; else echo "ok    $rel: $a"; fi
done < <(find "$APP/Contents" -type f -print0)
[ "$n" -ge 2 ] || bad "only $n Mach-O files found"
[ "$fail" = 0 ] || { echo "The app does not run on both Apple silicon and Intel (see FAIL above)." >&2; exit 1; }
echo "ok    $n Mach-O files: every one runs on Apple silicon and on Intel"
