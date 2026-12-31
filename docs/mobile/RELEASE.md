# Releasing the phone apps

The apps are shells around https://playtableverse.com, so most changes reach players with the web release. A new app version is needed only when
something in `android/`, `ios/`, `mobile/` or `capacitor.config.json` changes.

| Workflow | Starts | Does |
|---|---|---|
| Mobile apps (`mobile-ci.yml`) | by itself when the apps change | builds both without signing, opens the iPhone app in a simulator |
| Android release (`android-release.yml`) | by hand, from `main` | builds and signs the bundle; with **upload** on, puts it in Google Play as a draft |
| iPhone release (`ios-release.yml`) | by hand, from `main` | builds, signs and sends to TestFlight |

Both release workflows stop unless their environment has a required reviewer, and then wait for that person. Nothing reaches players until you
send it out in the Play Console or App Store Connect.

## Every release

1. Raise `version` in `mobile/version.json` (for example `1.0.1`) and merge it to `main`. The build number counts up by itself; leave it alone.
2. Actions, **Android release** or **iPhone release**, **Run workflow**, then approve it.
3. Play Console: check the draft and send it out. App Store Connect: test the build in TestFlight, then send it to review.

The tags `app-android-v1.0.1-…` and `app-ios-v1.0.1-…` say which commit was sent.

**Android version code.** The number of the workflow run, shown in the run's summary: run 4 is 4. Google Play wants a higher number for every
update and refuses a big jump (263651913, a date, was refused on 2026-12-31 and never released). Start a **new** run for every upload, not
"Re-run", and do not upload bundles built anywhere else. "Already used" means that this file is in Google Play: choose it with **Add from library**.

## Set up once: Google Play

1. **Upload key.** Use the release keystore you already made. For a new one:
   `keytool -genkeypair -v -keystore tableverse-upload.jks -alias upload -keyalg RSA -keysize 4096 -validity 10000`.
   Keep the file and its password in a password manager, never in the repository.
2. **Play Console:** create the app with the package name `com.playtableverse.app` and turn on Play App Signing.
3. **First bundle by hand.** Google's API works only after the first upload. Run the workflow with **upload** off, download `tableverse-release-aab`
   from the run and upload it to Internal testing.
4. **Links into the app.** Play Console, App integrity: copy the SHA-256 of the *app signing key* and of the *upload key*. Set both in Render as
   `ANDROID_APP_SHA256`, with a comma between them. Invite links and Google sign-in in the app need this.
5. **Uploads from GitHub.** Google Cloud: a service account with a JSON key and the Google Play Android Developer API turned on. Play Console,
   Users and permissions: invite its address with the right to release to testing tracks.
6. **GitHub, Settings, Environments, `google-play`:** add yourself as required reviewer and allow only `main`. Secrets:

| Secret | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | `base64 -w0 tableverse-upload.jks` |
| `ANDROID_KEYSTORE_PASSWORD` | the keystore's password |
| `ANDROID_KEY_ALIAS` | `upload`, or the alias you chose |
| `ANDROID_KEY_PASSWORD` | only when it differs from the keystore's |
| `PLAY_SERVICE_ACCOUNT_JSON` | the whole JSON key file, for uploads |
| `GOOGLE_SERVICES_JSON` | the whole `google-services.json`, for notifications in the app ([NOTIFICATIONS.md](../NOTIFICATIONS.md)) |

A personal developer account made after 13 November 2023 must run a closed test with at least 12 testers for 14 days in a row before it may
publish to everybody ([Google](https://support.google.com/googleplay/android-developer/answer/14151465)). Start it early.

## Set up once: Apple

1. Join the Apple Developer Program. The **Team ID** is under Membership details.
2. Certificates, Identifiers and Profiles: register the App ID `com.playtableverse.app` with **Associated Domains**.
3. App Store Connect: create the app with that bundle ID.
4. App Store Connect, Users and Access, Integrations: make an API key with the role **Admin** (Apple needs it to make the signing certificate by
   itself). The `.p8` file can be downloaded once.
5. **GitHub, Settings, Environments, `app-store`:** required reviewer and only `main`, as above. Variable `APPLE_TEAM_ID`; secrets `ASC_KEY_ID`,
   `ASC_ISSUER_ID` and `ASC_KEY_P8` (the text of the file).
6. Set `APPLE_TEAM_ID` in Render too, so invite links open in the iPhone app.

**From a MacBook instead** (Xcode 26 or newer, Node 22), from the repository's root:

```
npm ci && npx cap sync ios
APPLE_TEAM_ID=... ASC_KEY_ID=... ASC_ISSUER_ID=... ASC_KEY_P8="$(cat AuthKey_XXXX.p8)" bash scripts/release/ios-build.sh
```

Or open `ios/App/App.xcodeproj` in Xcode, choose your team under Signing & Capabilities, then Product, Archive, Distribute App.

## Check on a real phone before the first release

- Sign in, log out, close and open the app: you stay signed in.
- An invite link from a message opens the app at that table.
- Nothing is under the status bar, the notch or the bottom bar; the keyboard does not cover the chat box.
- Airplane mode: the offline page appears, and Try again works.
- The Back button or gesture on Android.
- Ten minutes in the background during a game, then return: the table is there.
- Delete the account from the profile.
