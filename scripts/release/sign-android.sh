#!/usr/bin/env bash
# Signs the release bundle that Gradle built (Gradle itself knows no key: tests/android-config.test.js). Used by android-release.yml, and on
# your own computer from the repository's root, in Git Bash or a terminal:
#   ANDROID_KEYSTORE_FILE=/keys/tableverse-upload.jks ANDROID_KEY_ALIAS=upload bash scripts/release/sign-android.sh
# It asks for the password unless ANDROID_KEYSTORE_PASSWORD (and ANDROID_KEY_PASSWORD, when it differs) is set. Keep the keystore outside Git.
set -euo pipefail
in="android/app/build/outputs/bundle/release/app-release.aab"
out="android/app/build/outputs/bundle/release/tableverse-signed.aab"
for v in ANDROID_KEYSTORE_FILE ANDROID_KEY_ALIAS; do
  if [ -z "${!v:-}" ]; then echo "::error::$v is not set"; exit 1; fi
done
[ -f "$in" ] || { echo "::error::Build it first: (cd android && ./gradlew bundleRelease)"; exit 1; }
pass=()
if [ -n "${ANDROID_KEYSTORE_PASSWORD:-}" ]; then
  export ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_PASSWORD="${ANDROID_KEY_PASSWORD:-$ANDROID_KEYSTORE_PASSWORD}"
  pass=(-storepass:env ANDROID_KEYSTORE_PASSWORD -keypass:env ANDROID_KEY_PASSWORD) # by name, so they never show in the process list
fi
jarsigner -sigalg SHA256withRSA -digestalg SHA-256 -keystore "$ANDROID_KEYSTORE_FILE" "${pass[@]}" -signedjar "$out" "$in" "$ANDROID_KEY_ALIAS" > /dev/null
jarsigner -verify "$out" | grep -q 'jar verified' || { echo '::error::The signature could not be verified'; exit 1; }
echo "Signed: $out"
