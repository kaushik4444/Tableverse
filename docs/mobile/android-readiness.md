# Android readiness audit (Capacitor prototype)

Status of the Android prototype introduced by the Capacitor setup. Read this with
[ANDROID_BUILD.md](ANDROID_BUILD.md), which has the Windows build and test steps.

## How to read the status column

- **Tested here**: run in this environment (for example, the Node test suites and the config test).
- **Source-checked**: confirmed by reading the code of Capacitor 7.6.11 or Tableverse. Not run on a device.
- **Unverified**: an assumption. It needs a test on a real phone before it is relied on.

## Architecture in this prototype

The app is a Capacitor shell that loads `https://playtableverse.com` in a WebView
(`server.url` in `capacitor.config.json`, option A). The website, server, authentication,
cookies, CSRF, CORS, API and WebSocket code are unchanged. The Android project only adds a
shell, permissions, back navigation and assets.

## Audit

Classifications: **Blocking** (must be fixed before a store release), **Needs improvement**
(should be fixed before wider use), **Compatible** (works as designed, subject to the status
shown), **Future enhancement** (not needed for the prototype).

| Area | Classification | Status | Notes |
| --- | --- | --- | --- |
| Remote-hosted WebView (option A) | Blocking for a store release; accepted for the prototype | Source-checked | The app has no offline content and is effectively a website in a shell. Store review may reject a site-only wrapper (see "Store risk" below). See "Migration to a bundled frontend". |
| WebView without DOCUMENT_START_SCRIPT | Blocking until verified | Source-checked, unverified on device | Capacitor fetches the site HTML natively on such WebViews and drops its Content-Security-Policy and Permissions-Policy headers. `MainActivity` refuses to load the site there and asks the user to update Android System WebView (fail closed). Test on an old WebView. |
| Release signing (keystore) | Blocking for a store release | Done (2026-12-16, developer-reported) | A release keystore was generated and a signed release APK installed on a device. The keystore is not in the repository. This row was "Not done" in the original 2026-12-14 audit. |
| Privacy notice URL | Blocking for store submission | Source-checked | `/privacy` is served only when the owner switches the notice on (`server.js`). Confirm it is live before submitting. |
| Account deletion | Compatible | Source-checked | The "Delete account" dialog exists in `public/app.js` and the server route is in `lib/accountRoutes.js`. Confirm it works inside the WebView, and check the store's deletion-link requirement. |
| Store listing, data-safety form, content rating | Blocking for store submission | Not done | Owner tasks. |
| Target SDK, API level and Java | Blocking for Play until verified | Source-checked, not built here | `minSdk 23`, `targetSdk 36` (Google Play requires 36 for new apps and updates from 31 August 2026, extension to 1 November 2026), `compileSdk 36`, Android Gradle Plugin 8.11.1, Gradle 8.13, Java 21. Raised from targetSdk 35. The toolchain is upgraded in this PR, but it has not yet been built in Android Studio. See "Android 16 (API 36) release" below. |
| Edge-to-edge (enforced for targetSdk 36) | Blocking for Play until verified | Unverified | Android 16 apps targeting 36 cannot opt out of edge-to-edge. The viewport already uses `viewport-fit=cover`, and some CSS uses `env(safe-area-inset-*)`, but the WebView is not given explicit window insets. The top bar or bottom controls may sit under the status or navigation bar on some phones. Check on an Android 16 device. |
| Back button | Compatible (after fix) | Source-checked, unverified on device | Capacitor 7 has no default back handling here, and the App plugin is not installed, so Android's default would close the app. For targetSdk 36 `onBackPressed()` is no longer called and predictive back is on by default, so `MainActivity` now handles back in an `OnBackPressedCallback`: it goes back in the WebView history first, and otherwise runs the normal back action. Check on Android 16 with predictive back on, and check that back during a live table does not end the game by accident. |
| Keyboard and chat input | Needs improvement | Unverified | `windowSoftInputMode="adjustResize"` is set. Check that the chat box and game inputs stay visible. |
| Orientation and tablets | Needs improvement | Unverified | Orientation is not locked, so phones and tablets rotate. The web layout is responsive, but it has not been checked in landscape on a device. |
| Cookies (session and device) | Compatible | Unverified in WebView | Same-origin navigation should keep `ct_session` and `ct_device` as they are on the web. Check login, a relaunch, and log-out. |
| WebSocket (`wss://playtableverse.com/ws`) | Compatible | Unverified in WebView | Same-origin, so the existing client code should connect. Check table play with two devices. |
| Lifecycle (background, resume, network change) | Needs improvement | Unverified | No App plugin is installed, so the page gets no resume event. The existing client reconnect logic has to recover the socket. Check after 1 minute in the background and after toggling airplane mode. |
| Microphone and voice chat | Compatible, with follow-ups | Source-checked, unverified on device | `RECORD_AUDIO` and `MODIFY_AUDIO_SETTINGS` are declared. Capacitor's `BridgeWebChromeClient` requests them when a page asks for audio, then grants or denies the page's request. Voice (`public/voice.js`) shows a message when the microphone is denied. See "Microphone review" below. |
| Cleartext traffic and mixed content | Compatible | Source-checked | `cleartext: false`, `allowMixedContent: false`, no `usesCleartextTraffic`. |
| App backups and device transfer | Compatible (fixed) | Source-checked | `allowBackup="false"` for older Android, and `dataExtractionRules` on Android 12+ exclude all app data from cloud backup and device-to-device transfer. Both are needed: `allowBackup` alone does not cover device transfer. Confirm on Android 12+ before release. |
| WebView debugging | Compatible | Source-checked | `webContentsDebuggingEnabled: false` in the config. Enable it only in a local, uncommitted change when you need `chrome://inspect`. |
| Built-in native plugins (CapacitorHttp, CapacitorCookies, WebView) | Mitigated in the security PR; compile and device test pending | Source-checked; stub-compiled | Three page-visible JavaScript objects are removed after load (`androidBridge`, `CapacitorHttpAndroidInterface`, `CapacitorCookiesAndroidInterface`). See "Native bridge exposure". |
| Text input in the WebView | Compatible | Source-checked | `captureInput` is `false`. Setting it to `true` replaces the WebView's input connection and breaks normal text entry (login, chat). |
| File sharing (FileProvider) | Compatible | Source-checked | Only the app cache is shared. The site has no file inputs, so external storage is not exposed. |
| External links | Compatible | Source-checked | Links to hosts outside the app origin open in the system browser (`Bridge.java`, `ACTION_VIEW`). Not tested on a device. |
| Invite links (`https://playtableverse.com/...`) | Future enhancement | Not done | Without App Links, invite links open in the browser. This needs `assetlinks.json` on the production site and intent filters in the manifest. It is outside this prototype. |
| Offline and no-network state | Needs improvement | Unverified | The app needs a network connection. Decide what the user sees when the site cannot load. |
| Google sign-in | Implemented, not verified | Off until configured | The app opens Google in the system browser (Google blocks OAuth in WebViews) and returns through a verified App Link (`https://playtableverse.com/api/auth/google/app-return`) with PKCE and a browser-bound one-time ticket. Needs the client secret, the release certificate fingerprint in `ANDROID_APP_SHA256`, a live privacy notice, and a release-build device test. See [GOOGLE_SIGNIN.md](../GOOGLE_SIGNIN.md). |
| Icons and splash | Compatible | Generated, not visually checked | Generated from `public/brand` by `scripts/mobile/generate-android-assets.py`. The adaptive icon background reads `@color/ic_launcher_background` (`#143F2E`). Check the icon and splash on a device. |
| Push notifications | Future enhancement | Not done | Not needed for the prototype. |
| iOS | Not in scope | Not done | Only Android was requested. |

### Store risk

Google Play has policies on minimum functionality and on apps that only wrap a website. This
game is interactive and multiplayer, which helps, but a review could still reject a remote
WebView app. Plan for this before any store submission.

### Native bridge exposure

Capacitor 7.6.11 registers three built-in plugins for every page (`Bridge.registerAllPlugins()`):
`CapacitorHttp`, `CapacitorCookies` and `WebView`. The registration is private and has no
configuration switch, so it cannot be removed from the app. Their exposure to page script is
through three JavaScript objects, not only one:

| Object | Added by | Page-callable surface | Note |
| --- | --- | --- | --- |
| `androidBridge` | `MessageHandler` | `postMessage`, which dispatches to any registered plugin | A `WebMessageListener` restricted to the site's origin, or a `JavascriptInterface` on the fallback path. |
| `CapacitorHttpAndroidInterface` | `CapacitorHttp.load()` | `isEnabled()` and its other `@JavascriptInterface` methods | `enabled: false` only stops the injected runtime from patching `fetch`. The native `@PluginMethod`s stay reachable through `androidBridge`, which does not check the flag. |
| `CapacitorCookiesAndroidInterface` | `CapacitorCookies.load()` | `setCookie(domain, action)`, written through `CookieManager` with `ACCEPT_ALL` | Lets page script set cookies for domains it does not own. |

The injected runtime uses the two plugin objects only when their `enabled` flag is true, which it
is not (checked in `native-bridge.js`). Plugin `load()` methods run during bridge construction, so
all three objects exist by the time `MainActivity.load()` returns.

**Mitigation (security PR #608):** `MainActivity.load()` removes all three objects after Capacitor
creates the WebView: the `androidBridge` WebMessageListener (`WebViewCompat.removeWebMessageListener`,
guarded by `WEB_MESSAGE_LISTENER`) and the three JavaScript interfaces (`removeJavascriptInterface`).
If removal throws, or a method is missing at runtime (`LinkageError`), the app blanks the page and
shows the update dialog (fail closed). The plugin classes stay registered natively, but no page
script can reach them.

What this relies on, and what is not yet verified:

- **Verified here:** the `WebViewCompat.removeWebMessageListener(WebView, String)` signature, its
  `@UiThread` and `@RequiresFeature(WEB_MESSAGE_LISTENER)` annotations, from the official AndroidX
  reference. `MainActivity` compiles with JDK 21 against stub classes that carry those documented
  signatures. The stubs are not the real library.
- **Not verified:** that androidx.webkit 1.12.1 (the version pinned in `variables.gradle`) contains
  `removeWebMessageListener`. The release notes do not say which version added it, and the library
  could not be downloaded here. The Windows build must compile against 1.12.1, or the version must be
  raised to one that has it.
- **Tests:** `tests/android-config.test.js` derives the expected interface names from Capacitor's own
  source, so an upgrade that adds an interface fails the test. The guard is only as good as its regex,
  which matches the literal `addJavascriptInterface(this, "name")` form used in Capacitor 7.6.11.
- **Not verified on a device:** that the three objects are `undefined` on the site, that a
  CapacitorHttp call from the page fails, and that removal covers later same-origin navigations. The
  removal runs synchronously after the page load starts, before any page script can run; this ordering
  is from the source and has not been observed on a device.
- **Not closed:** the plugin classes stay registered, so native code added later could call them. An
  XSS that bypasses the CSP can still act as the logged-in user on the website. The bridge removal only
  closes the native route.

## Android 16 (API 36) release

Status of the targetSdk 36 change on branch `feat/android-api36`. Nothing here is built or run yet.

- **Requirement.** Google Play requires new apps and app updates to target Android 16 (API 36) from 31 August 2026. Eligible developers can request an extension to 1 November 2026 (Play Console, App requirements). Apps below targetSdk 35 are hidden from new users on newer Android versions.
- **Changed.** `targetSdkVersion` and `compileSdk` are 36 in `android/variables.gradle`. The Android Gradle Plugin is 8.11.1 and the Gradle wrapper is 8.13 (`android/build.gradle`, `android/gradle/wrapper/gradle-wrapper.properties`). The wrapper has no `distributionSha256Sum` yet, because the official checksum could not be verified from the preparing environment. Add it from Gradle's release checksums before relying on the wrapper in CI.
- **Back.** Android 16 turns predictive back on for targetSdk 36 and stops calling `onBackPressed()`. `MainActivity` uses an `OnBackPressedCallback` instead (checked by `tests/android-config.test.js`).
- **Edge-to-edge.** Targeting 36 cannot opt out of edge-to-edge. The layout on phones is unverified (see the audit row).
- **Large screens.** On Android 16 targets, orientation, resizability and aspect-ratio limits are ignored on screens 600dp wide or more. The app does not lock orientation, so no code changes were needed for that.
- **Version code.** `versionCode` is 1 in `android/app/build.gradle`. It is right for the first upload only if the Play Console has never received a bundle for `com.playtableverse.app`. Check this before uploading; the repository cannot show it.
- **Not verified here.** Gradle build, `assembleDebug`, a signed release AAB, and every device check (predictive back, edge-to-edge, keyboard, rotation). The sandbox used for this PR cannot reach Google's Maven and SDK hosts.

Manual steps before upload are in [ANDROID_BUILD.md](ANDROID_BUILD.md), section 6.

## Microphone review

- **Permission flow.** Capacitor asks Android for `RECORD_AUDIO` (and `MODIFY_AUDIO_SETTINGS`) only when the page requests audio, then grants or denies that request. Denying the request makes `getUserMedia` fail with `NotAllowedError`, which `voice.js` handles.
- **Permanently denied.** After "don't ask again", Android returns the denial without showing a prompt. The message `voice.js` shows says "Allow it in your browser". Inside the app the user needs to open the app's permission settings instead. This copy is shared web code, so it is a follow-up and is not changed in this PR.
- **Origin.** Capacitor grants the request without checking its origin. This is safe today because the WebView only loads `playtableverse.com`, and external links open in the system browser. The site has no third-party iframes (checked). Any future third-party frame would receive the microphone grant, so adding one needs a review of this grant.
- **Additional native handling.** None is added. Audio routing, Bluetooth and phone-call interruptions are handled by Android and the WebView. Whether voice survives them is unverified.

## Migration to a bundled frontend

Moving to a locally bundled frontend (the frontend files shipped inside the APK, with the API
on the server) is not a one-line change. The current design assumes same-origin requests.
Before this migration, the following are needed. None of them is in place today.

1. **Cookies become cross-site.** A bundled app runs at `https://localhost` (Capacitor's
   `androidScheme`), while the API is at `https://playtableverse.com`. Requests from the app
   are then cross-site, and `SameSite=Lax` cookies would not be sent. `ct_session` would need
   `SameSite=None; Secure`, and `ct_device`, which is currently `SameSite=Strict` and scoped to
   `/api/auth`, would need the same review. Each change weakens a protection, so it needs a
   security review.
2. **CSRF.** The CSRF token flow has to accept the app origin, with no weakening of the check
   for the website.
3. **CORS.** The API needs an explicit allow-list for the app origin, with credentials, and no
   wildcard origins.
4. **WebSocket origin check.** The server must accept the app origin for `wss://` and still
   reject other origins.
5. **API base URL.** The client needs a configurable base URL, and the website must keep
   working with a relative base.
6. **Third-party cookie behaviour in the WebView.** To verify on device for the chosen WebView
   version.
7. **Security review and tests.** Auth, CSRF, CORS and WebSocket changes need tests on
   several accounts, and an independent review.

Until these are done and reviewed, option A stays in place.

## Other review notes

- **External links.** Links to other hosts go to `ACTION_VIEW`. An `intent:` or custom-scheme URL from page content would also be handed to Android. The site is not known to use such links. Restricting schemes is a possible hardening step.
- **Live reload.** `npx cap run android --live-reload` serves the app from a development server URL for that run only. It is not in the committed config, and `assembleDebug` does not use it. Never use it to build an APK for others.

## Verified in this change

- `capacitor.config.json` and the Android XML files parse, and the Capacitor sync succeeds.
- `tests/android-config.test.js` checks the app ID, the HTTPS-only server URL, the manifest
  permissions and backup setting, the back handler, the colour resources, the generated
  assets, and the pinned Capacitor version.
- `npm run build`, `npm run test:unit:core` and `npm run test:unit:table` pass, which covers
  the desktop and server code that was not changed.
- `MainActivity.java` has no syntax errors (javac reports only missing Android and Capacitor classes,
  because the SDK is not present). Its types are not checked.

## Not verified

- The Gradle build and the APK. These need Android Studio and the Android SDK on the
  developer's Windows machine. They could not be run in this environment.
- Behaviour on a physical device or emulator: cookies, WebSocket, microphone, voice chat,
  navigation, lifecycle, keyboard, edge-to-edge and orientation.

## Startup order and bridge isolation (PR #608)

Source-verified order in `MainActivity.load()`:
1. Refuse to load unless both `DOCUMENT_START_SCRIPT` and `WEB_MESSAGE_LISTENER` are supported. Without the listener, Capacitor falls back to a JavascriptInterface, which is injected into every frame, including cross-origin iframes.
2. `super.load()`. Capacitor's Bridge constructor calls `webView.loadUrl(appUrl)` here, so a navigation starts.
3. `webView.stopLoading()` cancels that navigation before any document commits.
4. Remove the message listener and the three JavaScript interfaces. The objects are removed from the WebView, but a document that already exists can keep them, which is why step 5 is needed.
5. `webView.loadUrl(getBridge().getAppUrl())`. The site is loaded only after removal, so its document is created without the interfaces.
6. If removal throws, load `about:blank` and show the update dialog.

Limits:
- The order is checked from source only (`tests/android-config.test.js`). Device behaviour is not verified.
- `WebViewCompat.removeWebMessageListener` is not compiled here. The API was checked against the AndroidX reference page only, and it must compile against androidx.webkit 1.12.1 in Android Studio.
- A WebMessageListener is not removed from the page. Its JavaScript object can still exist, but messages no longer reach native code. This must be checked on a device.
- The site's iframes and redirects are not tested. Iframes of other origins don't receive the listener, because it is restricted to the allowed origin. Redirects and external links are not tested on a device.
- The bridge removal does not stop a script that already runs on the site (XSS) from acting as the logged-in user.

## Device results (debug APK, Android phone, 2026-12-14)

Reported by the developer from a physical phone. Not run by CI.
- **Verified on device:** install and launch; login; guest play; cookies after restarting the app; microphone prompt for voice chat; external links open in the system browser; Back on URL-changing screens (Profile, Friends) returns to the previous screen; reconnect after switching apps.
- **Known limitation, accepted for the prototype:** Back on lobby and spectate screens closes the app. These screens don't change the URL, so there is no history entry to return to. A fix needs a website change (push history on room entry, handle `popstate`), which is out of scope for this PR.
- **Verified on a debug APK with Chrome DevTools (2026-12-14):** `typeof window.CapacitorHttpAndroidInterface` and `typeof window.CapacitorCookiesAndroidInterface` are `"undefined"`; `typeof window.androidBridge` is `"undefined"`; `window.Capacitor` is an object (Capacitor's injected JavaScript API). A call to `window.Capacitor.Plugins.CapacitorHttp.get` logs `implementation unavailable for: CapacitorHttp`, its Promise stays pending, and no request to `example.com` appears in the Network log. The page cannot reach native HTTP.
- **Not verified:** a release APK (WebView debugging is off there, so DevTools cannot run; the code path is the same apart from the debugging flag). Old WebViews without the listener feature. The pending Promise means a blocked plugin call gets no answer rather than a rejection, which is fail-closed but may need handling if the site ever relies on plugins.
- **Gradle compile:** the Gradle compile in Android Studio succeeded (`assembleDebug`), so `WebViewCompat.removeWebMessageListener` compiles against the resolved androidx.webkit. Runtime behaviour of the removal is still pending the DevTools checks above. Old WebViews are not tested.

## Release APK device results (2026-12-16)

Reported by the developer on a Realme 15 Pro, using a release APK signed with the release keystore generated for this project. The keystore is not in the repository.
- **Verified on the release APK:** functional checks (login, guest play, cookies after restart, microphone prompt, external links, Back on Profile/Friends); Back on lobby and spectate screens still closes the app (accepted limitation); reconnect after switching apps.
- **Not verified on the release APK:** bridge isolation. The developer did not confirm the DevTools checks, and WebView debugging is off in release builds, so the debug-build result (see above) is the only evidence. Repeat the check with a method that works on a release build before treating isolation as verified there.
- **Not verified:** Android version of the test device, old WebViews without the message-listener feature.
