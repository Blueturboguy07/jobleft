#!/usr/bin/env bash
# Cut one jobleft release, for every system it ships (macOS: one universal app for Apple silicon and Intel; Windows
# x64), with one command.
# docs/updates.md, "Cut a release".
#
# Usage: scripts/publik-release.sh <version> [--summary "one sentence"] [--notes-file notes.md] [--no-publish]
#                                  [--skip-clean-mac-check] [--no-wait-windows]
#
#   --summary       the first line of the release notes and the "notes" of latest.json
#                   (default: "A maintenance release. Nothing in the app changed.")
#   --notes-file    the whole release body instead of the generated one
#   --no-publish    stop with a checked DRAFT
#   --skip-clean-mac-check  do not run clean-mac-check.yml on the draft
#   --no-wait-windows       after publishing, do not wait for the windows workflow that publishing starts
#
# Steps (run it again after any stop: every step skips what is already done, and a half-done draft is resumed):
#   1. Checks: on main, clean tree, in step with origin/main; the tag v<version> is free; <version> is above the
#      latest release; this Mac has the Developer ID identity, the notary profile and enough free disk.
#   2. The version in the six files a bump changes (apps/shell/scripts/release-version.mjs); one commit, pushed to
#      main (never forced). Set PUBLIK_RELEASE_TRAILER to add a trailer line to that commit.
#   3. A DRAFT release v<version> on that commit.
#   4. The CI build: publik-build.yml on that commit (the universal macOS app, not signed; the Windows installer and its
#      update signature, made with the repo's update key secret; the installer is code-signed with Azure Artifact
#      Signing only when the repo has the AZURE_* secrets). A run that fails only in its test steps (known flaky
#      tests) is started again, up to 3 runs in all. ci.yml must be green on the commit.
#   5. Windows: the installer and its .sig from that run, checked against the app's public key, on the draft.
#      The Chrome extension zip from the same run, on the draft (Settings, Extension links to it).
#   6. macOS: the universal app from that run (every Mach-O for arm64 and x86_64: check-macos-archs.sh), signed on this
#      Mac with the Developer ID (inner binaries first, every architecture, hardened runtime, Entitlements.plist),
#      notarized and stapled, the dmg around it (signed, notarized, stapled) and the update bundle (.app.tar.gz + .sig,
#      signed with the update key from the keychain): build-macos.sh --app. On the draft.
#   7. Every file is downloaded back from the draft and checked: sha256 = GitHub's digest; the update signatures with
#      the app's public key and version; Info.plist and installer versions; codesign, spctl ("Notarized Developer
#      ID") and stapler for the dmg and both copies of the app; lipo: the shell and the Node sidecar are x86_64 +
#      arm64, every other Mach-O runs on both, and both architectures carry the Developer ID signature; one designated
#      requirement; the publik app token as in the last release. Then latest.json (absolute GitHub URLs; darwin-aarch64
#      and darwin-x86_64 both name the universal update bundle), its signature latest.json.sig and SHA256SUMS.txt are
#      written, uploaded, downloaded back and checked again. One large file is on disk at a time (peak: the update
#      bundle and the app in it, about 320 MB for the Apple-silicon-only jobleft 0.1.10; more for a universal app).
#   8. clean-mac-check.yml on the draft: a clean runner downloads the dmg with quarantine on and opens the app.
#   9. Publish. Then: the tag is on the release commit, every asset URL answers, latest.json is byte for byte the
#      checked one, and the windows workflow that publishing starts leaves every asset as it was.
# It stops before publishing on any failed check. It starts no app on this Mac and prints no secret (the update key
# is read by apps/shell/scripts/updater-pack-macos.sh and updater-sign-file.sh, never by this script).
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"

APP=jobleft
BUNDLE_ID=com.publik.jobleft
TEAM=R5R3ZS54LV
IDENTITY="${APPLE_SIGNING_IDENTITY:-Developer ID Application: Mann Bellani (R5R3ZS54LV)}"
NOTARY_PROFILE="${NOTARY_PROFILE:-publik}"
MIN_FREE_MB="${MIN_FREE_MB:-1536}"
DEFAULT_SUMMARY="A maintenance release. Nothing in the app changed."
VERSION=""; SUMMARY=""; NOTES_FILE=""; PUBLISH=1; CLEAN_CHECK=1; WAIT_WINDOWS=1
DRAFT_NOTE=""

say() { printf '\n==> %s\n' "$*"; }
ok() { printf 'ok    %s\n' "$*"; }
info() { printf 'info  %s\n' "$*"; }
die() { printf '\nSTOP  %s\n' "$*" >&2; printf '%s\n' "${DRAFT_NOTE:-Nothing was published.}" >&2; exit 1; }
usage() { sed -n '2,/^set -euo pipefail/p' "$0" | sed '$d' | sed 's/^# \{0,1\}//'; }

while [ $# -gt 0 ]; do
  case "$1" in
    --summary) SUMMARY="${2:?--summary needs a sentence}"; shift 2 ;;
    --notes-file) NOTES_FILE="${2:?--notes-file needs a file}"; shift 2 ;;
    --no-publish) PUBLISH=0; shift ;;
    --skip-clean-mac-check) CLEAN_CHECK=0; shift ;;
    --no-wait-windows) WAIT_WINDOWS=0; shift ;;
    -h|--help) usage; exit 0 ;;
    -*) die "unknown option $1 (see --help)" ;;
    *) [ -z "$VERSION" ] || die "give one version"; VERSION="${1#v}"; shift ;;
  esac
done
[ -n "$VERSION" ] || { usage; exit 1; }
printf '%s' "$VERSION" | grep -qE '^[0-9]+\.[0-9]+\.[0-9]+$' || die "the version must be x.y.z, not $VERSION"
SUMMARY="${SUMMARY:-$DEFAULT_SUMMARY}"
[ -z "$NOTES_FILE" ] || [ -s "$NOTES_FILE" ] || die "no such notes file: $NOTES_FILE"

TAG="v$VERSION"
# One universal macOS app (arm64 + x86_64): the file names say "universal" (publik reads the architecture from the
# name, docs/updates.md). Releases up to 0.1.11 were Apple silicon only (_aarch64).
DMG="${APP}_${VERSION}_universal.dmg"
TGZ="${APP}_${VERSION}_universal.app.tar.gz"
EXE="${APP}_${VERSION}_x64-setup.exe"
# The Chrome extension. Its name has no version: the app links to releases/latest/download/<name>.
EXT="jobleft-chrome-extension.zip"
BINARIES=("$DMG" "$TGZ" "$TGZ.sig" "$EXE" "$EXE.sig" "$EXT")
WORK="$ROOT/.cache/publik-release/$TAG"
mkdir -p "$WORK"

# ---------- helpers ----------
plist() { /usr/libexec/PlistBuddy -c "Print :$2" "$1/Contents/Info.plist"; }
cdhash() { codesign -dvvv "$1" 2>&1 | sed -n 's/^CDHash=//p'; }
sha() { shasum -a 256 "$1" | cut -d' ' -f1; }
# Deletes a folder this script made under $WORK (never anything else).
purge() { case "$1" in "$WORK"/?*) [ ! -e "$1" ] || find "$1" -depth -delete ;; *) die "purge outside $WORK: $1" ;; esac; }
free_mb() { df -m "$ROOT" | awk 'NR==2 {print $4}'; }
need_disk() {
  local free; free="$(free_mb)"
  [ "$free" -ge "$MIN_FREE_MB" ] || die "only ${free} MB free on this disk; this step needs ${MIN_FREE_MB} MB (MIN_FREE_MB). Free some space and run the script again."
}
release_json() { gh release view "$TAG" -R "$REPO" --json "$1" -q "$2" 2>/dev/null; }
has_asset() { printf '%s\n' "$ASSETS" | grep -qxF "$1"; }
refresh_assets() { ASSETS="$(release_json assets '.assets[].name' || true)"; }
digests() { release_json assets '.assets[] | "\(.name) \(.digest)"'; }
assert_draft() { [ "$(release_json isDraft .isDraft)" = true ] || die "$TAG is not a draft any more; nothing is uploaded to a published release"; }
upload() { assert_draft; gh release upload "$TAG" -R "$REPO" --clobber "$@" >/dev/null; for f in "$@"; do ok "uploaded $(basename "$f") ($(du -h "$f" | cut -f1 | tr -d ' '))"; done; }
download() { gh release download "$TAG" -R "$REPO" -p "$1" -D "$2" --clobber; }
# The shell and the Node sidecar are universal (x86_64 + arm64), and every Mach-O of the app runs on both processors.
check_archs() {  # <app> <what>
  local f a out
  for f in jobleft node; do
    a="$(lipo -archs "$1/Contents/MacOS/$f" 2>/dev/null | tr ' ' '\n' | sort | tr '\n' ' ' | sed 's/ $//')"
    [ "$a" = "arm64 x86_64" ] || die "$2: Contents/MacOS/$f is '$a', not x86_64 + arm64"
  done
  out="$(apps/shell/scripts/check-macos-archs.sh "$1" 2>&1)" || { printf '%s\n' "$out" | grep FAIL >&2; die "$2: not every Mach-O runs on both Apple silicon and Intel"; }
  ok "$2: lipo: the shell and the Node sidecar are x86_64 + arm64; $(printf '%s\n' "$out" | tail -1 | sed 's/^ok *//')"
}
# Both architectures of the shell and the Node sidecar carry the Developer ID signature of the team.
check_slices() {  # <app> <what>
  local f a d
  for f in jobleft node; do
    codesign --verify --all-architectures "$1/Contents/MacOS/$f" 2>/dev/null || die "$2: codesign --verify --all-architectures fails for Contents/MacOS/$f"
    for a in arm64 x86_64; do
      d="$(codesign -dvv --arch "$a" "$1/Contents/MacOS/$f" 2>&1)"
      printf '%s\n' "$d" | grep -q "^Authority=Developer ID Application:" && printf '%s\n' "$d" | grep -qx "TeamIdentifier=$TEAM" \
        || die "$2: the $a code of Contents/MacOS/$f is not signed with the Developer ID of $TEAM"
    done
  done
  ok "$2: the arm64 and the x86_64 code of the shell and of the Node sidecar carry the Developer ID signature ($TEAM)"
}
# The newest run of a workflow for a commit and event: "<id> <status> <conclusion>".
run_for() {
  gh run list -R "$REPO" -w "$1" -c "$2" -e "$3" -L 20 --json databaseId,status,conclusion,createdAt \
    -q 'sort_by(.createdAt) | reverse | .[0] | select(. != null) | "\(.databaseId) \(.status) \(.conclusion)"'
}
# Waits for a run to finish; prints its conclusion.
wait_run() {
  local id="$1" waited=0 st
  while :; do
    st="$(gh run view "$id" -R "$REPO" --json status,conclusion -q '"\(.status) \(.conclusion)"' 2>/dev/null || echo "unknown ")"
    case "$st" in completed*) printf '%s\n' "${st#completed }"; return 0 ;; esac
    [ "$waited" -lt "${2:-7200}" ] || { echo timeout; return 0; }
    # One API call each 90 s: the GitHub API limit (5,000 calls an hour) is shared by every tool of this account.
    sleep 90; waited=$((waited + 90))
  done
}
# True when every failed step of a run is a test step (the known flaky tests), so a new run is worth it.
only_tests_failed() {
  local bad
  bad="$(gh run view "$1" -R "$REPO" --json jobs -q '.jobs[] | select(.conclusion == "failure") | .steps[] | select(.conclusion == "failure") | .name')"
  [ -n "$bad" ] && ! printf '%s\n' "$bad" | grep -qvE '^(Test|Test result|Tests on Windows)$'
}
# The Tauri CLI signs the update files (apps/shell/scripts/updater-pack-macos.sh, updater-sign-file.sh). Without the
# workspace install (node_modules), the version locked in pnpm-lock.yaml runs through npx.
ensure_tauri_cli() {
  [ -z "${TAURI_CLI:-}" ] || return 0
  (cd apps/shell && node -p "require.resolve('@tauri-apps/cli/tauri.js', { paths: ['.'] })" >/dev/null 2>&1) && return 0
  local v
  v="$(sed -n "s/^  '@tauri-apps\/cli@\([0-9][0-9.]*\)':.*/\1/p" pnpm-lock.yaml | head -1)"
  [ -n "$v" ] || die "no @tauri-apps/cli version in pnpm-lock.yaml"
  mkdir -p "$WORK/bin"
  printf '#!/bin/sh\ncd "%s" || exit 1\nexec npx --yes "@tauri-apps/cli@%s" "$@"\n' "$WORK/bin" "$v" > "$WORK/bin/tauri"
  chmod 755 "$WORK/bin/tauri"
  export TAURI_CLI="$WORK/bin/tauri"
  info "Tauri CLI: @tauri-apps/cli@$v through npx"
}
# A run started now by workflow_dispatch: waits until it is listed and prints its id.
dispatched_run() {
  local wf="$1" since="$2" id="" i
  sleep 15
  for i in $(seq 1 10); do
    id="$(gh run list -R "$REPO" -w "$wf" -e workflow_dispatch -L 10 --json databaseId,createdAt \
      -q "map(select(.createdAt >= \"$since\")) | sort_by(.createdAt) | .[0].databaseId // empty")"
    [ -z "$id" ] || break
    sleep 90
  done
  [ -n "$id" ] || die "the $wf run that was just started does not show up"
  printf '%s\n' "$id"
}

# ---------- 1. checks ----------
say "1. Checks"
for tool in gh git node python3 shasum xcrun codesign spctl hdiutil ditto lipo file; do
  command -v "$tool" >/dev/null || die "$tool is missing"
done
gh auth status >/dev/null 2>&1 || die "gh is not logged in"
REPO="$(gh repo view --json nameWithOwner -q .nameWithOwner)"
BASE_URL="https://github.com/$REPO/releases/download/$TAG/"
[ "$(git rev-parse --abbrev-ref HEAD)" = main ] || die "check out main first (the release branch)"
[ -z "$(git status --porcelain)" ] || die "the working tree is not clean (git status)"
git fetch -q origin main --tags
case "$IDENTITY" in "Developer ID Application:"*) ;; *) die "$IDENTITY is not a Developer ID Application identity" ;; esac
security find-identity -v -p codesigning | grep -qF "$IDENTITY" || die "no signing identity \"$IDENTITY\" in the keychain"
ok "signing identity: $IDENTITY"
xcrun notarytool history --keychain-profile "$NOTARY_PROFILE" >/dev/null 2>&1 || die "the notary profile \"$NOTARY_PROFILE\" does not work (xcrun notarytool store-credentials)"
ok "notary profile: $NOTARY_PROFILE"
ok "free disk: $(free_mb) MB (a step that downloads needs $MIN_FREE_MB MB)"

STATE="none"
if gh release view "$TAG" -R "$REPO" >/dev/null 2>&1; then
  if [ "$(release_json isDraft .isDraft)" = true ]; then STATE=draft; else STATE=published; fi
fi
PREV_TAG="$(gh release list -R "$REPO" --exclude-drafts -L 20 --json tagName,isLatest -q 'map(select(.isLatest)) | .[0].tagName // empty')"
[ -n "$PREV_TAG" ] || PREV_TAG="$(gh release list -R "$REPO" --exclude-drafts -L 1 --json tagName -q '.[0].tagName')"
PREV="${PREV_TAG#v}"
if [ "$STATE" = published ]; then
  info "$TAG is already published: only the checks after publishing run"
else
  [ "$PREV_TAG" != "$TAG" ] || die "$TAG is already the latest release"
  node apps/shell/scripts/release-version.mjs --newer "$VERSION" "$PREV" || die "$VERSION is not above the latest release $PREV_TAG"
  ok "$VERSION is above the latest release $PREV_TAG"
  if git ls-remote --exit-code --tags origin "refs/tags/$TAG" >/dev/null 2>&1; then
    die "the tag $TAG exists on origin but has no release; this script never moves a tag"
  fi
  git rev-parse -q --verify "refs/tags/$TAG" >/dev/null && die "the tag $TAG exists in this clone only; delete it (git tag -d $TAG) and run again"
  ok "the tag $TAG is free (state of the release: $STATE)"
fi

# ---------- 2. version bump ----------
if [ "$STATE" = published ]; then
  SHA="$(git rev-parse "refs/tags/$TAG^{commit}" 2>/dev/null || true)"
elif [ "$STATE" = draft ]; then
  SHA="$(release_json targetCommitish .targetCommitish)"
  printf '%s' "$SHA" | grep -qE '^[0-9a-f]{40}$' || die "the draft $TAG targets \"$SHA\", not a commit"
  git merge-base --is-ancestor "$SHA" origin/main || die "the draft's commit $SHA is not on origin/main"
  [ "$(git show "$SHA:apps/shell/src-tauri/tauri.conf.json" | python3 -c 'import json,sys; print(json.load(sys.stdin)["version"])')" = "$VERSION" ] \
    || die "the draft's commit $SHA does not carry version $VERSION"
  ok "resuming the draft $TAG on $SHA"
else
  say "2. Version bump"
  [ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] || die "main is not in step with origin/main (pull or push first)"
  if CUR="$(node apps/shell/scripts/release-version.mjs | sed -n 's/^version //p')" && [ -n "$CUR" ]; then :; else
    node apps/shell/scripts/release-version.mjs >&2 || true
    die "the six version files do not agree"
  fi
  if [ "$CUR" = "$VERSION" ]; then
    ok "the six version files already say $VERSION (HEAD $(git rev-parse --short HEAD))"
  else
    node apps/shell/scripts/release-version.mjs --newer "$VERSION" "$CUR" || die "$VERSION is not above $CUR in the version files"
    node apps/shell/scripts/release-version.mjs --set "$VERSION" | sed 's/^/      /'
    git add package.json apps/server/package.json apps/shell/package.json apps/shell/src-tauri/tauri.conf.json \
      apps/shell/src-tauri/Cargo.toml apps/shell/src-tauri/Cargo.lock
    MSG_FILE="$WORK/commit-message.txt"
    { printf '%s: version bump for the release\n\n' "$VERSION"
      printf 'The version is %s in the six files of every bump (scripts/publik-release.sh).\n' "$VERSION"
      [ -z "${PUBLIK_RELEASE_TRAILER:-}" ] || printf '\n%s\n' "$PUBLIK_RELEASE_TRAILER"; } > "$MSG_FILE"
    git commit -q -F "$MSG_FILE"
    git push -q origin HEAD:main
    ok "committed and pushed the bump: $(git rev-parse --short HEAD)"
  fi
  SHA="$(git rev-parse HEAD)"
  [ "$SHA" = "$(git rev-parse origin/main)" ] || { git fetch -q origin main; [ "$SHA" = "$(git rev-parse origin/main)" ] || die "origin/main is not the release commit $SHA"; }
fi

# ---------- notes ----------
NOTES="$WORK/notes.md"
# The Windows line says "Code-signed" only after the CI run proved it (step 4 writes the notes again then).
EXE_SIGNING="Not code-signed."
write_notes() {
if [ -n "$NOTES_FILE" ]; then cp "$NOTES_FILE" "$NOTES"; else
  cat > "$NOTES" <<EOF
$SUMMARY

Installed copies of $APP 0.1.9 or later update to this version by themselves: the app asks before it installs.

## Files

- \`$DMG\`: macOS, Apple silicon and Intel (one universal app). Signed with the publik Developer ID, notarized, stapled (the app and the dmg).
- \`$EXE\`: Windows x64 installer (NSIS). $EXE_SIGNING
- \`$TGZ\` and \`.sig\`: the macOS update package (the stapled app) and its update signature.
- \`$EXE.sig\`: the update signature of the Windows installer.
- \`$EXT\`: the Chrome extension. Unpack it, then use "Load unpacked" at chrome://extensions.
- \`latest.json\` and \`latest.json.sig\`: the update feed for this version and its signature (the update key).
- \`SHA256SUMS.txt\`: the sha256 of each file.
EOF
fi
}
write_notes
FEED_NOTES="$APP $VERSION: $SUMMARY"

if [ "$STATE" != published ]; then
  # ---------- 3. draft ----------
  say "3. Draft release"
  if [ "$STATE" = none ]; then
    gh release create "$TAG" -R "$REPO" --draft --target "$SHA" --title "$APP $VERSION" --notes-file "$NOTES" >/dev/null
    ok "draft $TAG on $SHA"
  else
    ok "draft $TAG exists"
  fi
  DRAFT_NOTE="Nothing was published: the release $TAG stays a DRAFT. Run the script again to resume."
  refresh_assets

  # ---------- 4. CI build ----------
  say "4. CI build (publik-build.yml on $SHA)"
  RUN=""
  for attempt in 1 2 3; do
    read -r id status conclusion <<< "$(run_for publik-build.yml "$SHA" workflow_dispatch || true)"
    if [ -n "${id:-}" ] && { [ "$status" != completed ] || [ "$conclusion" = success ]; }; then
      RUN="$id"; info "run $RUN ($status${conclusion:+ $conclusion}): https://github.com/$REPO/actions/runs/$RUN"
    else
      [ "$(git rev-parse origin/main)" = "$SHA" ] || die "no successful publik-build run for $SHA, and origin/main has moved on: workflow_dispatch can only build the branch head"
      since="$(date -u -v-30S +%Y-%m-%dT%H:%M:%SZ)"
      gh workflow run publik-build.yml -R "$REPO" --ref main >/dev/null
      RUN="$(dispatched_run publik-build.yml "$since")"
      info "started run $RUN: https://github.com/$REPO/actions/runs/$RUN"
    fi
    c="$(wait_run "$RUN")"
    [ "$c" != success ] || break
    if only_tests_failed "$RUN" && [ "$attempt" -lt 3 ]; then
      info "run $RUN failed in its test steps only (known flaky tests): a new run"
      RUN=""; continue
    fi
    die "publik-build run $RUN ended: $c (https://github.com/$REPO/actions/runs/$RUN)"
  done
  [ -n "$RUN" ] || die "no successful publik-build run"
  [ "$(gh run view "$RUN" -R "$REPO" --json headSha -q .headSha)" = "$SHA" ] || die "run $RUN did not build $SHA"
  ok "publik-build run $RUN built $SHA: success"
  TOKEN_STEPS="$(gh run view "$RUN" -R "$REPO" --json jobs -q '[.jobs[].steps[] | select(.name == "The tree carries the publik app token and the usage-count client") | .conclusion] | join(" ")')"
  [ "$TOKEN_STEPS" = "success success" ] || die "run $RUN: the publik app token step did not pass on both systems ($TOKEN_STEPS)"
  ok "run $RUN: the macOS app and the Windows installer carry the publik app token (its CI step passed on both)"
  WIN_SIGN_STEP="$(gh run view "$RUN" -R "$REPO" --json jobs -q '[.jobs[].steps[] | select(.name == "Windows code signing: the installer and the installed app are signed") | .conclusion] | first // "none"')"
  if [ "$WIN_SIGN_STEP" = success ]; then
    EXE_SIGNING="Code-signed (Authenticode, Azure Artifact Signing)."
    ok "run $RUN: the Windows installer and the installed app carry valid Authenticode signatures"
    if [ -z "$NOTES_FILE" ]; then
      write_notes
      assert_draft
      gh release edit "$TAG" -R "$REPO" --notes-file "$NOTES" >/dev/null
      ok "release notes: the Windows installer is code-signed"
    fi
  else
    info "run $RUN: the Windows installer is not code-signed (no AZURE_* secrets; its check step: $WIN_SIGN_STEP)"
  fi
  read -r cid cstatus cconclusion <<< "$(run_for ci.yml "$SHA" push || true)"
  if [ -n "${cid:-}" ]; then
    [ "$cstatus" = completed ] || cconclusion="$(wait_run "$cid")"
    [ "$cconclusion" = success ] || die "ci.yml on $SHA: $cconclusion (https://github.com/$REPO/actions/runs/$cid); keep CI green before a release"
    ok "ci.yml on $SHA: success (run $cid)"
  else
    info "no ci.yml push run for $SHA (the commit was not pushed by itself)"
  fi

  # ---------- 5. Windows ----------
  say "5. Windows installer"
  if has_asset "$EXE" && has_asset "$EXE.sig"; then
    ok "$EXE and its .sig are on the draft"
  else
    need_disk
    W="$WORK/windows"; purge "$W"; mkdir -p "$W"
    gh run download "$RUN" -R "$REPO" -n jobleft-windows-setup -D "$W"
    [ -s "$W/$EXE" ] && [ -s "$W/$EXE.sig" ] || die "the run's jobleft-windows-setup artifact has no $EXE and $EXE.sig"
    node apps/shell/scripts/updater-latest-json.mjs --version "$VERSION" --base-url "$BASE_URL" \
      --platform "windows-x86_64=$W/$EXE" --out "$W/check.json" 2>&1 | sed 's/^/      /' \
      || die "$EXE.sig does not verify with the app's public key or does not name $VERSION"
    upload "$W/$EXE" "$W/$EXE.sig"
    purge "$W"
  fi

  if has_asset "$EXT"; then
    ok "$EXT is on the draft"
  else
    need_disk
    W="$WORK/extension"; purge "$W"; mkdir -p "$W"
    gh run download "$RUN" -R "$REPO" -n jobleft-chrome-extension -D "$W"
    unzip -p "$W/$EXT" manifest.json | grep -q '"manifest_version": 3' || die "the run's $EXT has no extension manifest"
    upload "$W/$EXT"
    purge "$W"
  fi

  # ---------- 6. macOS ----------
  say "6. macOS app: Developer ID, notarization, dmg, update bundle"
  refresh_assets
  if has_asset "$DMG" && has_asset "$TGZ" && has_asset "$TGZ.sig"; then
    ok "$DMG, $TGZ and its .sig are on the draft"
  else
    need_disk
    M="$WORK/macos"; purge "$M"; mkdir -p "$M/in" "$M/out"
    gh run download "$RUN" -R "$REPO" -n jobleft-macos-universal-app -D "$M/in"
    /usr/bin/ditto -x -k "$M/in/jobleft-macos-universal.app.zip" "$M/in"
    rm -f "$M/in/jobleft-macos-universal.app.zip"
    A="$M/in/jobleft.app"
    [ "$(plist "$A" CFBundleShortVersionString)" = "$VERSION" ] || die "the built app says $(plist "$A" CFBundleShortVersionString), not $VERSION"
    check_archs "$A" "the built app"
    ensure_tauri_cli
    NOTARY_PROFILE="$NOTARY_PROFILE" APPLE_SIGNING_IDENTITY="$IDENTITY" apps/shell/scripts/build-macos.sh --app "$A" --out "$M/out" \
      || die "build-macos.sh --app failed (signing, notarization, dmg or update bundle); see above"
    for f in "$DMG" "$TGZ" "$TGZ.sig"; do [ -s "$M/out/$f" ] || die "build-macos.sh did not write $f"; done
    upload "$M/out/$DMG" "$M/out/$TGZ" "$M/out/$TGZ.sig"
    purge "$M"
  fi

  # ---------- 7. download back, check, feed ----------
  # One large file on disk at a time: each is checked, its sha256 kept, and it is deleted before the next one comes,
  # except the two the feed is made from (the update bundle and the installer). Peak: the update bundle and its app.
  say "7. Download back and check every file; the feed"
  need_disk
  V="$WORK/verify"; purge "$V"; mkdir -p "$V"
  SUMS="$V/sums.txt"; : > "$SUMS"
  digest_of() { digests | awk -v n="$1" '$1 == n { print $2 }'; }
  fetch_checked() {  # <file>: downloads it into $V, checks GitHub's sha256 digest, records it for SHA256SUMS.txt
    download "$1" "$V"
    local d; d="$(digest_of "$1")"
    [ -n "$d" ] && [ "sha256:$(sha "$V/$1")" = "$d" ] || die "$1: the downloaded file does not match GitHub's digest ${d:-(none)}"
    printf '%s  %s\n' "$(sha "$V/$1")" "$1" >> "$SUMS"
    ok "$1: downloaded back, sha256 = GitHub's digest"
  }

  # The previous release's app token, read from its update bundle as a stream (nothing written to disk).
  # Up to 0.1.11 the update bundle was _aarch64; from the first universal release on it is _universal.
  PREV_TGZ="$(gh release view "$PREV_TAG" -R "$REPO" --json assets -q '.assets[].name' \
    | grep -xE "${APP}_${PREV}_(universal|aarch64)\\.app\\.tar\\.gz" | sort -r | head -1 || true)"
  [ -n "$PREV_TGZ" ] || die "$PREV_TAG has no ${APP}_${PREV}_universal.app.tar.gz or _aarch64.app.tar.gz"
  PREV_TOKEN_SHA="$(gh release download "$PREV_TAG" -R "$REPO" -p "$PREV_TGZ" -O - 2>/dev/null \
    | tar -xzOf - jobleft.app/Contents/Resources/publik-app-token.txt 2>/dev/null | shasum -a 256 | cut -d' ' -f1 || true)"
  EMPTY_SHA="e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
  [ -n "$PREV_TOKEN_SHA" ] && [ "$PREV_TOKEN_SHA" != "$EMPTY_SHA" ] || die "could not read the app token of $PREV_TAG to compare"

  check_app() {  # <app> <what>: every check of a released app; sets APP_CDHASH
    local a="$1" what="$2" out dr tok
    [ "$(plist "$a" CFBundleShortVersionString)" = "$VERSION" ] || die "$what: Info.plist says $(plist "$a" CFBundleShortVersionString), not $VERSION"
    [ "$(plist "$a" CFBundleIdentifier)" = "$BUNDLE_ID" ] || die "$what: bundle id $(plist "$a" CFBundleIdentifier)"
    codesign --verify --deep --strict "$a" 2>/dev/null || die "$what: codesign --verify --deep --strict fails"
    check_archs "$a" "$what"
    check_slices "$a" "$what"
    out="$(spctl -a -t exec -vv "$a" 2>&1)" || die "$what: Gatekeeper refuses it: $out"
    case "$out" in *"source=Notarized Developer ID"*) ;; *) die "$what: Gatekeeper source is not Notarized Developer ID: $out" ;; esac
    xcrun stapler validate "$a" >/dev/null 2>&1 || die "$what: no valid stapled ticket"
    dr="$(codesign -d -r- "$a" 2>&1 | sed -n 's/^designated => //p')"
    case "$dr" in "identifier \"$BUNDLE_ID\" and anchor apple generic and "*"certificate leaf[subject.OU] = $TEAM") ;;
      *) die "$what: unexpected designated requirement: $dr" ;; esac
    tok="$a/Contents/Resources/publik-app-token.txt"
    grep -qE '^pat_jobleft_[A-Za-z0-9]+$' "$tok" || die "$what: no publik app token in Contents/Resources"
    [ "$(sha "$tok")" = "$PREV_TOKEN_SHA" ] || die "$what: the publik app token is not the one $PREV_TAG ships"
    APP_CDHASH="$(cdhash "$a")"
    ok "$what: version $VERSION, $BUNDLE_ID, codesign valid, spctl: accepted, Notarized Developer ID, stapled, cdhash $APP_CDHASH"
    ok "$what: designated requirement: $dr"
    ok "$what: publik app token present, the same as in $PREV_TAG"
  }

  # 7a. The dmg and the app inside it (mounting starts nothing and writes nothing). Deleted when checked.
  fetch_checked "$DMG"
  out="$(spctl -a -t open --context context:primary-signature -vv "$V/$DMG" 2>&1)" || die "$DMG: Gatekeeper refuses it: $out"
  case "$out" in *"source=Notarized Developer ID"*) ;; *) die "$DMG: Gatekeeper source is not Notarized Developer ID: $out" ;; esac
  xcrun stapler validate "$V/$DMG" >/dev/null 2>&1 || die "$DMG: no valid stapled ticket"
  codesign --verify "$V/$DMG" 2>/dev/null || die "$DMG: its signature does not verify"
  ok "$DMG: spctl: accepted, Notarized Developer ID; stapled; signed"
  MNT="$V/mnt"; mkdir -p "$MNT"
  hdiutil attach -nobrowse -readonly -noautoopen -mountpoint "$MNT" "$V/$DMG" >/dev/null || die "$DMG does not mount"
  [ -L "$MNT/Applications" ] || { hdiutil detach "$MNT" -force -quiet; die "$DMG has no Applications link"; }
  ( check_app "$MNT/jobleft.app" "the app in $DMG"; printf '%s' "$APP_CDHASH" > "$V/dmg-cdhash" ) || { hdiutil detach "$MNT" -force -quiet; exit 1; }
  hdiutil detach "$MNT" -quiet || hdiutil detach "$MNT" -force -quiet
  DMG_CDHASH="$(cat "$V/dmg-cdhash")"
  rm -f "$V/$DMG"

  # 7b. The update bundle: the same signed app, no AppleDouble files. The bundle stays (the feed is made from it).
  fetch_checked "$TGZ"; fetch_checked "$TGZ.sig"
  ! tar -tzf "$V/$TGZ" | grep -q '/\._' || die "$TGZ carries AppleDouble files"
  [ "$(tar -tzf "$V/$TGZ" | head -1)" = "jobleft.app/" ] || die "$TGZ does not start with jobleft.app/"
  mkdir -p "$V/x"; tar -xzf "$V/$TGZ" -C "$V/x"
  check_app "$V/x/jobleft.app" "the app in $TGZ"
  [ "$APP_CDHASH" = "$DMG_CDHASH" ] || die "the app in $TGZ is not the app in $DMG (cdhash $APP_CDHASH vs $DMG_CDHASH)"
  ok "the update bundle and the dmg carry the same app (cdhash $APP_CDHASH)"
  purge "$V/x"

  # 7c. The Windows installer's own version resource.
  fetch_checked "$EXE"; fetch_checked "$EXE.sig"
  PV="$(node apps/shell/scripts/pe-version.mjs "$V/$EXE")" || die "$EXE has no version resource"
  printf '%s\n' "$PV" | grep -qxF "ProductVersion=$VERSION" || die "$EXE: $(printf '%s' "$PV" | tr '\n' ' ')"
  printf '%s\n' "$PV" | grep -qxF "FileVersion=$VERSION.0" || die "$EXE: $(printf '%s' "$PV" | tr '\n' ' ')"
  ok "$EXE: ProductVersion $VERSION, FileVersion $VERSION.0"

  fetch_checked "$EXT"; rm -f "$V/$EXT"

  # 7d. The feed, from the files as they are on the release; then its own signature and the sums.
  node apps/shell/scripts/updater-latest-json.mjs --version "$VERSION" --base-url "$BASE_URL" \
    --platform "darwin-aarch64=$V/$TGZ" --platform "darwin-x86_64=$V/$TGZ" --platform "windows-x86_64=$V/$EXE" \
    --notes "$FEED_NOTES" --out "$V/latest.json" 2>&1 \
    | sed 's/^/      /' || die "the update signatures on the draft do not verify"
  [ -s "$V/latest.json" ] || die "no latest.json was written"
  ensure_tauri_cli
  apps/shell/scripts/updater-sign-file.sh "$V/latest.json" "$VERSION" >/dev/null || die "could not sign latest.json"
  for f in latest.json latest.json.sig; do printf '%s  %s\n' "$(sha "$V/$f")" "$f" >> "$SUMS"; done
  for f in "$DMG" "$EXE" "$EXE.sig" "$TGZ" "$TGZ.sig" "$EXT" latest.json latest.json.sig; do grep -E "  $f\$" "$SUMS" | head -1; done > "$V/SHA256SUMS.txt"
  [ "$(wc -l < "$V/SHA256SUMS.txt" | tr -d ' ')" = 8 ] || die "SHA256SUMS.txt does not have 8 lines"
  node apps/shell/scripts/updater-verify-feed.mjs --feed "$V/latest.json" --feed-sig "$V/latest.json.sig" --dir "$V" \
    --base-url "$BASE_URL" --expect-platforms darwin-aarch64,darwin-x86_64,windows-x86_64 | sed 's/^/      /' || die "the feed does not verify"
  upload "$V/latest.json" "$V/latest.json.sig" "$V/SHA256SUMS.txt"

  # Downloaded back: byte for byte what was checked, and every line of the sums is GitHub's digest of that file.
  B="$V/back"; mkdir -p "$B"
  for f in latest.json latest.json.sig SHA256SUMS.txt; do
    download "$f" "$B"
    cmp -s "$V/$f" "$B/$f" || die "$f on the release is not the file that was checked"
  done
  while read -r hash name; do
    [ "$(digest_of "$name")" = "sha256:$hash" ] || die "SHA256SUMS.txt: $name is $hash, GitHub's digest is $(digest_of "$name")"
  done < "$B/SHA256SUMS.txt"
  ( cd "$V" && shasum -a 256 -c "$B/SHA256SUMS.txt" --ignore-missing >/dev/null ) || die "SHA256SUMS.txt does not hold for the files here"
  node apps/shell/scripts/updater-verify-feed.mjs --feed "$B/latest.json" --feed-sig "$B/latest.json.sig" --dir "$V" \
    --base-url "$BASE_URL" --expect-platforms darwin-aarch64,darwin-x86_64,windows-x86_64 >/dev/null || die "the feed on the release does not verify"
  ok "latest.json, latest.json.sig and SHA256SUMS.txt on the draft are the checked files; each of the 8 lines of SHA256SUMS.txt is GitHub's digest of that file"
  cp "$V/latest.json" "$WORK/latest.json"
  digests > "$WORK/digests.checked"
  purge "$V"

  # ---------- 8. clean Mac check ----------
  say "8. Clean Mac check of the draft dmg (clean-mac-check.yml)"
  if [ "$CLEAN_CHECK" = 1 ]; then
    DMG_DIGEST="$(grep "^$DMG " "$WORK/digests.checked" | cut -d' ' -f2)"
    if [ -f "$WORK/clean-mac-check.ok" ] && [ "$(cut -d' ' -f2 "$WORK/clean-mac-check.ok")" = "$DMG_DIGEST" ]; then
      ok "clean-mac-check passed for this dmg before (run $(cut -d' ' -f1 "$WORK/clean-mac-check.ok"))"
    else
      since="$(date -u -v-30S +%Y-%m-%dT%H:%M:%SZ)"
      gh workflow run clean-mac-check.yml -R "$REPO" --ref main -f tag="$TAG" -f version="$VERSION" >/dev/null
      CM="$(dispatched_run clean-mac-check.yml "$since")"
      info "run $CM: https://github.com/$REPO/actions/runs/$CM"
      c="$(wait_run "$CM" 3600)"
      [ "$c" = success ] || die "clean-mac-check run $CM: $c (https://github.com/$REPO/actions/runs/$CM)"
      printf '%s %s\n' "$CM" "$DMG_DIGEST" > "$WORK/clean-mac-check.ok"
      ok "clean-mac-check run $CM: success (download with quarantine, Gatekeeper, install, launch)"
    fi
  else
    info "skipped (--skip-clean-mac-check)"
  fi

  # ---------- 9. publish ----------
  if [ "$PUBLISH" = 0 ]; then
    say "Checked DRAFT, not published (--no-publish): https://github.com/$REPO/releases (tag $TAG)"
    exit 0
  fi
  say "9. Publish"
  digests > "$WORK/digests.before"
  cmp -s "$WORK/digests.before" "$WORK/digests.checked" || die "the draft's files changed since they were checked; run the script again"
  gh release edit "$TAG" -R "$REPO" --draft=false --latest >/dev/null
  DRAFT_NOTE="The release $TAG IS published. Fix forward with a new version; do not change its files."
  ok "published $TAG"
fi

# ---------- after publishing ----------
say "Checks of the published release"
[ -f "$WORK/digests.before" ] || digests > "$WORK/digests.before"
git fetch -q origin --tags
TAG_SHA="$(git rev-parse "refs/tags/$TAG^{commit}" 2>/dev/null || true)"
[ -n "$TAG_SHA" ] || die "the tag $TAG does not exist on origin"
[ -z "${SHA:-}" ] || [ "$TAG_SHA" = "$SHA" ] || die "the tag $TAG is on $TAG_SHA, not on the release commit $SHA"
ok "tag $TAG is on $TAG_SHA"
[ "$(release_json isDraft .isDraft)" = false ] || die "$TAG is still a draft"
for f in "${BINARIES[@]}" latest.json latest.json.sig SHA256SUMS.txt; do
  code="$(curl -sS -L -r 0-0 -o /dev/null -w '%{http_code}' "$BASE_URL$f")" \
    || code="no answer"
  case "$code" in 200|206) ;; *) die "$BASE_URL$f answers HTTP $code" ;; esac
done
ok "all ${#BINARIES[@]} files and the 3 feed files answer at $BASE_URL"
if [ -f "$WORK/latest.json" ]; then
  curl -sS -L -o "$WORK/latest.public.json" "${BASE_URL}latest.json"
  cmp -s "$WORK/latest.json" "$WORK/latest.public.json" || die "the public latest.json is not the checked one"
  ok "the public latest.json is byte for byte the checked one (version $VERSION)"
fi
if [ "$WAIT_WINDOWS" = 1 ]; then
  WR=""
  for i in $(seq 1 6); do
    WR="$(gh run list -R "$REPO" -w windows.yml -e release -L 10 --json databaseId,headBranch -q "map(select(.headBranch == \"$TAG\")) | .[0].databaseId // empty")"
    [ -z "$WR" ] || break
    sleep 90
  done
  if [ -n "$WR" ]; then
    info "windows workflow started by publishing: run $WR; waiting for its \"Attach to the release\" step"
    waited=0
    while :; do
      st="$(gh run view "$WR" -R "$REPO" --json status,jobs -q '[.status, ([.jobs[].steps[]? | select(.name == "Attach to the release") | .status] | first // "none")] | join(" ")')"
      case "$st" in completed*|*" completed") break ;; esac
      [ "$waited" -lt 5400 ] || { info "gave up waiting after 90 minutes"; break; }
      sleep 90; waited=$((waited + 90))
    done
    digests > "$WORK/digests.after"
    cmp -s "$WORK/digests.before" "$WORK/digests.after" || die "the release's files changed after publishing (see $WORK/digests.before and .after)"
    ok "after the windows run $WR: every file on $TAG is unchanged ($(wc -l < "$WORK/digests.after" | tr -d ' ') files, same digests)"
  else
    info "no windows workflow run for $TAG showed up"
  fi
fi
say "Released: https://github.com/$REPO/releases/tag/$TAG"
echo "publik takes in new releases at 10:00 UTC; after its scan, https://publikhq.com/api/updates/$APP/latest.json announces $VERSION."
