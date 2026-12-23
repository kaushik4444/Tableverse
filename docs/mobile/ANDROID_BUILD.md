# Build and test the Android prototype on Windows

This builds a **debug APK** on your Windows PC with Android Studio. The app loads
`https://playtableverse.com`, so it needs an internet connection. It does not use a
separate test server.

> **Test accounts only.** The app talks to the live site and its production database. Test with
> a guest session or a dedicated test account, never with a personal account. Do not change
> production data on purpose.

## 1. Install the tools

1. **Node.js 20 or 22 LTS** (the versions CI tests; the Capacitor CLI needs Node 20 or later). Check with `node -v`.
2. **Git for Windows.**
3. **Android Studio** (latest stable). Its first-run wizard installs the Android SDK.
   The project compiles for **Java 21** (Capacitor's Android library sets `VERSION_21`), so Gradle
   must run on JDK 21 or later. Check it in Android Studio: **Settings > Build, Execution,
   Deployment > Build Tools > Gradle > Gradle JDK**. If the bundled JDK is older than 21, install
   a JDK 21 (for example Temurin 21 or Microsoft OpenJDK 21) and select it there.
4. In Android Studio, open **Settings > Languages & Frameworks > Android SDK > SDK Platforms**
   and tick **Android 16.0 (API 36)**. The project compiles and targets API 36 and needs the
   Android Gradle Plugin 8.11.1 and Gradle 8.13, which the Gradle wrapper downloads by itself. In **SDK Tools**, tick **Android SDK Build-Tools** and
   **Android SDK Platform-Tools**. Click **Apply** and accept the licences.

## 2. Get the code

Open PowerShell and run. Use `main` once the release is merged; before that, check out `development`, which already contains the Android work and the bridge hardening:

```powershell
git clone https://github.com/kaushik4444/Tableverse.git
cd Tableverse
git checkout main
npm ci
npx cap sync android
```

`npm ci` installs the pinned Capacitor 7.6.11 packages. `npx cap sync android` copies the
configuration into the Android project. Run it again after any change to
`capacitor.config.json`.

## 3. Open the project and build the debug APK

**Option A: Android Studio**

1. **File > Open**, then select the `android` folder inside the repository. Do not select the
   repository root.
2. Wait for Gradle sync to finish. If Android Studio offers to upgrade the Gradle plugin, decline
   it for this prototype.
3. **Build > Build Bundle(s) / APK(s) > Build APK(s)**.
4. The APK is at `android\app\build\outputs\apk\debug\app-debug.apk`.

Release App Bundle (for Google Play): see section 3a.

**Option B: command line** (from the repository root, after step 2):

Gradle uses `JAVA_HOME` here, so point it at a JDK 21 install first. Check the JDK Gradle will actually run (not whichever `java` is first on PATH):

```powershell
# Replace the path with your JDK 21 folder (Android Studio's bundled JDK, or a separately installed one)
$env:JAVA_HOME = 'C:\Program Files\Eclipse Adoptium\jdk-21.0.5.11-hotspot'
& "$env:JAVA_HOME\bin\java.exe" -version   # the JDK Gradle uses; must report version 21 or later
cd android
.\gradlew.bat assembleDebug
```

## 3a. Build the release App Bundle (AAB)

Google Play takes an Android App Bundle (`.aab`), not an APK. The release build type is
configured in `android/app/build.gradle` and has no signing configuration in Git, so it must be signed
where the keystore is kept.

- **Recommended: Android Studio.** **Build > Generate Signed App Bundle / APK > Android App Bundle**,
  then choose **Release** and your keystore in the wizard. Android Studio stores the keystore path and
  passwords in your local, uncommitted settings. Never type them into a tracked file.
- **Command line, unsigned:** `.\gradlew.bat bundleRelease` (from `android`) produces
  `app\build\outputs\bundle\release\app-release.aab`. Without a signing configuration, it is
  unsigned and Google Play will not accept it. Use it only to check that the release task builds.

Before every upload, increase `versionCode` in `android/app/build.gradle`. It is `1` in the repository,
and Google Play rejects an upload whose version code it has already seen. Do not commit the keystore or
its passwords. The readiness checks are in [android-readiness.md](android-readiness.md).

`$env:JAVA_HOME` only lasts for the current PowerShell window. The example path is only an example:
use the folder that actually exists on your PC.

If the build fails with "SDK location not found", create `android\local.properties` with one
line, `sdk.dir=C\:\\Users\\<you>\\AppData\\Local\\Android\\Sdk`. The file is ignored by git.
If it fails with "Failed to find target with hash string 'android-36'", install the API 36 SDK
platform from step 1.

## 4. Install on a phone

1. On the phone, open **Settings > About phone** and tap **Build number** seven times to enable
   developer options. Then, in **Developer options**, turn on **USB debugging**.
2. Connect the phone by USB and accept the debugging prompt.
3. Install the APK:

```powershell
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" install -r "C:\path\to\app-debug.apk"
```

Replace the APK path with where you saved it, for example the `app\build\outputs\apk\debug` folder of the repository. Alternatively, copy the APK to the
phone and open it (this requires allowing installs from that source).

## 5. Test checklist

Mark each line with the result you saw. Anything you have not run stays unverified.

- [ ] App opens and shows the Tableverse home page (no blank screen, no error page).
- [ ] Guest play: start a guest session and reach a table.
- [ ] Email sign-in and log-out, then close the app and reopen it. The session should persist
      according to the normal website rules.
- [ ] Two devices (or a phone and a browser on a test account): play a turn, and check that moves
      appear on both sides without a reload.
- [ ] Background the app for about 1 minute, return, and check that the table reconnects.
- [ ] Turn airplane mode on for 10 seconds, then off. Check the reconnect and the message shown.
- [ ] Back button: on a page inside the site, back goes to the previous page. On the home page,
      back closes the app. Check that back during a live table does not end the game
      unexpectedly.
- [ ] Chat: type a message with the keyboard open. The input must stay visible.
- [ ] Voice chat: join a voice table. Android should ask for the microphone permission the first
      time. Check that audio goes both ways between two devices (Metered TURN).
- [ ] Rotate the phone to landscape and back. Nothing should be cut off.
- [ ] Top and bottom bars: content should not sit under the status bar or the navigation bar. The app
      targets API 36, so on Android 16 the system draws it edge to edge and it cannot opt out. Check the
      top and bottom controls on Android 16.
- [ ] Back on Android 16 (targetSdk 36 uses predictive back): back still goes through the site history,
      and on the first page it leaves the app. Use an Android 16 device, not only an older one.
- [ ] Links to other websites open in the system browser.
- [ ] Icon and splash screen look right.
- [ ] Security (needs remote DevTools, so enable `webContentsDebuggingEnabled` in a local, uncommitted
      change first, then revert it). In the site's console, all of these must be `"undefined"`:
      `typeof window.androidBridge`, `typeof window.CapacitorHttpAndroidInterface`,
      `typeof window.CapacitorCookiesAndroidInterface`. Then `window.Capacitor?.Plugins?.CapacitorHttp?.get`
      (if present) must fail with an error. Do not commit any of these checks.
- [ ] Security, fail-closed: on a WebView without `DOCUMENT_START_SCRIPT` or `WEB_MESSAGE_LISTENER` (an
      old Android System WebView, if you can get one), the app must show "Update required" and must not
      show the site. Record which WebView version you used.

Record the device model, Android version, the commit SHA and the test account type in the PR
description.

## If the app shows "Update required"

The Android System WebView on the phone is too old for the app's security requirements. Update
"Android System WebView" (or "Google Chrome", which provides it) from Google Play, then open the app
again. Do not work around this by changing the code.

## Known limits of this prototype

- It loads the live site, so it shows whatever is deployed. It does not work offline.
- The APK is a **debug** build, signed with the debug key. It is not for the Play Store. Release
  signing and store listing are separate tasks; see
  [android-readiness.md](android-readiness.md).
- Google sign-in is off until the owner configures it. Its return is a verified App Link (`https://playtableverse.com/api/auth/google/app-return`), so it needs `ANDROID_APP_SHA256` set on the server. To test it, follow the Android steps in [GOOGLE_SIGNIN.md](../GOOGLE_SIGNIN.md#manual-checks-before-turning-it-on) on a release build.
- If Gradle reports an unsupported class file version or a Java 21 error, the Gradle JDK is too old: fix it as in step 1.
- The build targets API 36 with Android Gradle Plugin 8.11.1 and Gradle 8.13. The wrapper URL has no
  `distributionSha256Sum` yet: add the SHA-256 for `gradle-8.13-all.zip` from the official Gradle release
  checksums before relying on the wrapper in CI. This build was not run in the environment that
  prepared it, because the Google and Gradle download hosts were unreachable there.
- Do not use `npx cap run android --live-reload` (or any dev server URL) to build an APK for testing or sharing. The committed config loads the production site only.
- To inspect the page in Chrome DevTools (`chrome://inspect`), temporarily set
  `webContentsDebuggingEnabled` to `true` in `capacitor.config.json`, then run `npx cap sync android`.
  Do not commit that change.

## Bridge isolation device checks (PR #608)

These are not verified until run on a phone or emulator:
1. Install the **debug** APK (WebView debugging is enabled only in debuggable builds; release builds keep it off). Launch the app on Android 9+ (WebView with the listener feature). Open the site, then in Chrome remote DevTools (`chrome://inspect`) run `typeof window.CapacitorHttpAndroidInterface` and `typeof window.CapacitorCookiesAndroidInterface`. Both should print `"undefined"`.
2. Run `window.androidBridge && window.androidBridge.postMessage('{"pluginId":"CapacitorHttp","methodName":"get","options":{"url":"https://example.com"}}')`. Nothing should reach native code, so no network request should appear in the logs.
3. Log in, play a guest game, and check that cookies persist after the app is restarted.
4. Start voice chat and grant the microphone permission.
5. Open an external link. It should open the system browser.
6. Press Back after navigating within the site. It should go back through the site history first.
7. On an old WebView without the listener feature, the "Update required" dialog should appear and the site should not load.

## 6. Build the release AAB for Google Play (Android 16, API 36)

The Play upload is an Android App Bundle (AAB). The project targets API 36 (`targetSdkVersion` in
`android/variables.gradle`) and still compiles against API 35, so keep the **Android 15.0 (API 35)**
SDK platform from section 1. The release keystore is not in the repository and must never be
committed. The project has no `signingConfig` in Gradle, so the signing details are entered in Android
Studio each time.

1. Check the Android 16 items in [android-readiness.md](android-readiness.md) (section "Android 16 (API 36) release") and run the test checklist in section 5 on the debug APK first.
2. In Android Studio: **Build > Generate Signed App Bundle / APK > Android App Bundle**.
3. Choose the release keystore from your own machine (keep it outside the repository), enter its passwords, and choose the **release** build variant.
4. The AAB is written to `android\app\release\app-release.aab` (the path Android Studio shows at the end).
5. Before every upload, raise `versionCode` in `android/app/build.gradle` (currently `1`) and `versionName` for each new upload. Play rejects a versionCode that has been uploaded before.
6. Verify the bundle before upload: install a release APK from it on a phone (`bundletool` or Android Studio's device install), then repeat the section 5 checks, including predictive back and the edge-to-edge layout on an Android 16 device.
7. Upload the AAB to the Play Console (internal testing track first). Manual Play Console items that the code cannot do: store listing, content rating, data-safety form, privacy policy URL, and the account-deletion link.

Do not commit the AAB, the keystore, passwords, or `local.properties`.
