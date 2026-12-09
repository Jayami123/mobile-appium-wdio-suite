#!/usr/bin/env bash
# Builds the P3 test fixture app (fixture-app/, our own source, never a product APK) once per package id.
# Usage: build-fixture.sh <out-dir> <package-name>...
#   Writes <out-dir>/<package-name>.apk for each package id and <out-dir>/manifest.json (package, file, size, sha256).
# The same source is compiled once. Each APK gets its own package id through aapt2 link --rename-manifest-package.
# The code uses no R class, so the rename needs no resource rewrite.
# The platform jar is pinned to android-34. A missing platform is an error, never a fallback to another one.
# Build tools: the newest directory that has aapt2, d8, apksigner and zipalign.
# The throwaway keystore lives under .cache/ and is never committed. Its password is generated, masked before first
# use and passed by environment variable only; it is never printed or written to a file.
# Every command is bounded by timeout. The script exits non-zero on the first failed step.
set -uo pipefail

PLATFORM="android-34"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SRC="$ROOT/fixture-app"
WORK="$ROOT/.cache/fixture-build"

fail() {
  echo "build-fixture: FAILED: $*" >&2
  exit 1
}

# step <label> <seconds> <argv...>: runs one bounded command with stdin closed; a failure stops the script.
step() {
  local label="$1" secs="$2"
  shift 2
  echo "build-fixture: $label"
  timeout "$secs" "$@" </dev/null || fail "$label (exit $?)"
}

if [ "$#" -lt 2 ]; then
  fail "usage: build-fixture.sh <out-dir> <package-name>..."
fi
OUT="$1"
shift
PACKAGES=("$@")

for pkg in "${PACKAGES[@]}"; do
  if ! [[ "$pkg" =~ ^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$ ]]; then
    fail "package id '$pkg' is not a valid Android package name"
  fi
done

if [ -n "${ANDROID_HOME:-}" ]; then
  SDK="$ANDROID_HOME"
elif [ -n "${ANDROID_SDK_ROOT:-}" ]; then
  SDK="$ANDROID_SDK_ROOT"
else
  SDK=/usr/local/lib/android/sdk
fi
[ -d "$SDK" ] || fail "sdk root not found: $SDK"

JAR="$SDK/platforms/$PLATFORM/android.jar"
[ -f "$JAR" ] || fail "platform $PLATFORM not installed (expected $JAR); no other platform is used"

BT=""
while IFS= read -r name; do
  dir="$SDK/build-tools/$name"
  if [ -f "$dir/aapt2" ] && [ -f "$dir/d8" ] && [ -f "$dir/apksigner" ] && [ -f "$dir/zipalign" ]; then
    BT="$dir"
    break
  fi
done < <(ls -1 "$SDK/build-tools" 2>/dev/null | sort -V -r)
[ -n "$BT" ] || fail "no build-tools directory under $SDK/build-tools has aapt2, d8, apksigner and zipalign"
echo "build-fixture: build tools $BT"
echo "build-fixture: platform $JAR"

for tool in javac keytool zip unzip openssl sha256sum stat; do
  command -v "$tool" >/dev/null 2>&1 || fail "required tool not found: $tool"
done

rm -rf "$WORK"
mkdir -p "$WORK/classes" "$WORK/dex" "$OUT"
rm -f "$OUT/dex-check.txt"

step "aapt2 compile" 60 "$BT/aapt2" compile --dir "$SRC/res" -o "$WORK/res.zip"

# Two source roots: src/ (the fixture activities) and parcel/ (byte-compatible stand-ins for Bitwarden's parcel classes,
# used only by the Bitwarden lane 3 intent shapes; see the Java headers there). Both are our own source.
find "$SRC/src" "$SRC/parcel" -name '*.java' | sort > "$WORK/sources.txt"
[ -s "$WORK/sources.txt" ] || fail "no Java sources under $SRC/src or $SRC/parcel"
step "javac" 120 javac --release 17 -classpath "$JAR" -d "$WORK/classes" @"$WORK/sources.txt"

CLASSES=()
while IFS= read -r file; do
  CLASSES+=("$file")
done < <(find "$WORK/classes" -name '*.class' | sort)
[ "${#CLASSES[@]}" -gt 0 ] || fail "javac produced no class files"
step "d8" 120 "$BT/d8" --release --min-api 26 --lib "$JAR" --output "$WORK/dex" "${CLASSES[@]}"
[ -f "$WORK/dex/classes.dex" ] || fail "d8 produced no classes.dex"

# The password is generated and masked before its first use. keytool and apksigner read it by environment name.
P3_KS_PASS="$(openssl rand -hex 12 2>/dev/null || true)"
[ -n "$P3_KS_PASS" ] || fail "no keystore password (openssl rand failed)"
echo "::add-mask::$P3_KS_PASS"
export P3_KS_PASS
echo "build-fixture: keystore password generated and masked (value not printed)"

step "keytool" 60 keytool -genkeypair -keystore "$WORK/fixture.jks" -storetype PKCS12 -alias p3fixture \
  -keyalg RSA -keysize 2048 -validity 2 -dname "CN=p3 fixture" \
  -storepass:env P3_KS_PASS -keypass:env P3_KS_PASS

ENTRIES=()
for pkg in "${PACKAGES[@]}"; do
  base="$WORK/$pkg.base.apk"
  aligned="$WORK/$pkg.aligned.apk"
  apk="$OUT/$pkg.apk"
  rm -f "$base" "$aligned" "$apk"
  # The names provider has one fixed authority, so only the control package may declare it. A second package with the
  # same authority fails to install (INSTALL_FAILED_CONFLICTING_PROVIDER). The class stays in every dex, unused.
  manifest="$SRC/AndroidManifest.xml"
  if [ "$pkg" != "com.p3probe.control" ]; then
    manifest="$WORK/$pkg.AndroidManifest.xml"
    perl -0pe 's/<provider\b.*?\/>\s*//s' "$SRC/AndroidManifest.xml" > "$manifest"
    if grep -q '<provider' "$manifest"; then fail "provider element still in the manifest of $pkg"; fi
  fi
  step "aapt2 link ($pkg)" 60 "$BT/aapt2" link -o "$base" -I "$JAR" --manifest "$manifest" \
    --rename-manifest-package "$pkg" --min-sdk-version 26 --target-sdk-version 34 \
    --version-code 1 --version-name 0.1 "$WORK/res.zip"
  step "zip dex ($pkg)" 60 zip -j -q "$base" "$WORK/dex/classes.dex"
  step "zipalign ($pkg)" 60 "$BT/zipalign" -f -p 4 "$base" "$aligned"
  step "apksigner sign ($pkg)" 120 "$BT/apksigner" sign --ks "$WORK/fixture.jks" --ks-key-alias p3fixture \
    --ks-pass env:P3_KS_PASS --key-pass env:P3_KS_PASS --out "$apk" "$aligned"
  step "apksigner verify ($pkg)" 60 "$BT/apksigner" verify "$apk"

  # Proof that every compiled class is in this APK's classes.dex. A class missing from the dex is START_CLASS_NOT_FOUND
  # (-92) on the device, so the build fails here instead. The probes copy this file into the artifacts (dex-check.txt).
  unzip -p "$apk" classes.dex > "$WORK/$pkg.dex" || fail "cannot read classes.dex of $pkg"
  {
    printf 'apk %s size %s\n' "$pkg" "$(stat -c %s "$apk")"
    unzip -l "$apk" | grep -a 'classes.dex' || true
  } >> "$OUT/dex-check.txt"
  while IFS= read -r cls; do
    rel="${cls#"$WORK/classes/"}"
    rel="${rel%.class}"
    if grep -a -F -q "L${rel};" "$WORK/$pkg.dex"; then
      printf '  ok %s\n' "L${rel};" >> "$OUT/dex-check.txt"
    else
      printf '  MISSING %s\n' "L${rel};" >> "$OUT/dex-check.txt"
      fail "class L${rel}; is missing from classes.dex of $pkg"
    fi
  done < <(find "$WORK/classes" -name '*.class' | sort)

  size="$(stat -c %s "$apk")" || fail "stat failed for $apk"
  sha="$(sha256sum "$apk" | cut -d' ' -f1)"
  [[ "$sha" =~ ^[0-9a-f]{64}$ ]] || fail "sha256 of $apk is malformed"
  ENTRIES+=("{\"package\":\"$pkg\",\"file\":\"$pkg.apk\",\"size\":$size,\"sha256\":\"$sha\"}")
  echo "build-fixture: $pkg.apk $size bytes sha256 $sha"
done

{
  printf '{"apks":['
  sep=""
  for entry in "${ENTRIES[@]}"; do
    printf '%s%s' "$sep" "$entry"
    sep=","
  done
  printf ']}\n'
} > "$OUT/manifest.json" || fail "could not write $OUT/manifest.json"

rm -f "$WORK/fixture.jks"
echo "build-fixture: done, ${#PACKAGES[@]} APK(s) in $OUT"
