#!/usr/bin/env bash
# Archives, signs and uploads the iPhone app to TestFlight. Used by ios-release.yml; it also runs on your MacBook from the repository's root:
#   APPLE_TEAM_ID=... ASC_KEY_ID=... ASC_ISSUER_ID=... ASC_KEY_P8="$(cat AuthKey_XXXX.p8)" bash scripts/release/ios-build.sh
# Apple makes the certificate and the profile by itself (automatic signing through the App Store Connect key), so there are none to keep.
set -euo pipefail
for v in APPLE_TEAM_ID ASC_KEY_ID ASC_ISSUER_ID ASC_KEY_P8; do
  if [ -z "${!v:-}" ]; then echo "::error::$v is not set"; exit 1; fi
done
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
key="$work/AuthKey_${ASC_KEY_ID}.p8"
(umask 077; printf '%s\n' "$ASC_KEY_P8" > "$key")
auth=(-allowProvisioningUpdates -authenticationKeyPath "$key" -authenticationKeyID "$ASC_KEY_ID" -authenticationKeyIssuerID "$ASC_ISSUER_ID")
version="$(node -p "require('./mobile/version.json').version")"
build="${TV_BUILD_NUMBER:-$(date -u +%y%j%H%M)}"
echo "Tableverse $version ($build)"

xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Release -destination 'generic/platform=iOS' \
  -archivePath "$work/App.xcarchive" "${auth[@]}" DEVELOPMENT_TEAM="$APPLE_TEAM_ID" MARKETING_VERSION="$version" CURRENT_PROJECT_VERSION="$build" archive

cat > "$work/export.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>upload</string>
  <key>teamID</key><string>${APPLE_TEAM_ID}</string>
  <key>signingStyle</key><string>automatic</string>
  <key>manageAppVersionAndBuildNumber</key><false/>
</dict></plist>
PLIST
xcodebuild -exportArchive -archivePath "$work/App.xcarchive" -exportOptionsPlist "$work/export.plist" -exportPath "$work/out" "${auth[@]}"
echo 'Sent to App Store Connect. It appears in TestFlight after Apple has processed it.'
