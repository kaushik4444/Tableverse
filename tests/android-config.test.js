'use strict';
// Static checks for the Android (Capacitor) prototype. These protect the decisions in docs/mobile:
// the app loads the production site over HTTPS, asks for the microphone, does not allow backups of
// session data, and ships with generated assets. They do not build the APK (that needs Android Studio).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const exists = (p) => fs.existsSync(path.join(root, p));

const config = JSON.parse(read('capacitor.config.json'));
assert.equal(config.appId, 'com.playtableverse.app');
assert.equal(config.appName, 'Tableverse');
assert.equal(config.server.url, 'https://playtableverse.com', 'the prototype must load the production site over HTTPS');
assert.equal(config.server.cleartext, false, 'cleartext HTTP must stay disabled');
assert.equal(config.android.allowMixedContent, false);
assert.equal(config.android.webContentsDebuggingEnabled, false, 'WebView debugging must be off in shipped builds');
assert.ok(exists(config.webDir + '/index.html'), 'webDir placeholder must exist');

const manifest = read('android/app/src/main/AndroidManifest.xml');
assert.match(manifest, /android:allowBackup="false"/, 'backups would copy WebView session data');
assert.match(manifest, /android:windowSoftInputMode="adjustResize"/);
assert.match(manifest, /android\.permission\.INTERNET/);
assert.match(manifest, /android\.permission\.RECORD_AUDIO/, 'voice chat needs the microphone permission');
assert.match(manifest, /android\.permission\.MODIFY_AUDIO_SETTINGS/);
assert.doesNotMatch(manifest, /usesCleartextTraffic="true"/);
for (const p of ['CAMERA', 'ACCESS_FINE_LOCATION', 'READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE']) {
  assert.doesNotMatch(manifest, new RegExp('android\\.permission\\.' + p), `unexpected permission ${p}`);
}

assert.equal(config.android.captureInput, false, 'captureInput replaces the WebView input connection and breaks text entry');
assert.equal(config.server.allowNavigation, undefined, 'do not widen navigation without review');
const raw = read('capacitor.config.json');
assert.doesNotMatch(raw, /http:\/\/|localhost|10\.\d+\.\d+\.\d+|192\.168\./, 'config must not reference HTTP or local development hosts');
assert.doesNotMatch(raw, /livereload|live-reload/i, 'live reload must not be committed');
const fileProviderPaths = read('android/app/src/main/res/xml/file_paths.xml');
assert.doesNotMatch(fileProviderPaths, /external-path/, 'file provider must not share external storage');
const instrumented = read('android/app/src/androidTest/java/com/getcapacitor/myapp/ExampleInstrumentedTest.java');
assert.match(instrumented, /"com\.playtableverse\.app"/, 'instrumented test must expect the real application ID');

assert.match(manifest, /android:dataExtractionRules="@xml\/data_extraction_rules"/, 'Android 12+ device transfer needs data extraction rules');
const extraction = read('android/app/src/main/res/xml/data_extraction_rules.xml');
for (const section of ['cloud-backup', 'device-transfer']) {
  assert.match(extraction, new RegExp('<' + section + '>[\\s\\S]*<exclude domain="root" path="\\."\\s*/>[\\s\\S]*</' + section + '>'), `${section} must exclude app data`);
}
const gradle = read('android/app/build.gradle');
assert.match(gradle, /applicationId "com\.playtableverse\.app"/);
assert.match(read('android/variables.gradle'), /minSdkVersion = 24/);
// Google Play requires targetSdk 36 for new apps and updates from 31 August 2026 (extension to 1 November 2026).
assert.match(read('android/variables.gradle'), /targetSdkVersion = 36/, 'targetSdk must be 36 for Google Play');

// Windows checkouts use CRLF; normalise so the multi-line patterns below match on every platform.
const main = read('android/app/src/main/java/com/playtableverse/app/MainActivity.java').replace(/\r\n/g, '\n');
assert.match(main, /webView\.canGoBack\(\)/, 'back must go through the site history first');
// On targetSdk 36 onBackPressed() is no longer called, so back must be an OnBackPressedCallback.
assert.match(main, /new OnBackPressedCallback\(true\)/, 'back must use OnBackPressedCallback for predictive back');
assert.doesNotMatch(main, /public void onBackPressed\(\)/, 'onBackPressed is not called on Android 16 targets');

assert.match(main, /WebViewFeature\.DOCUMENT_START_SCRIPT/, 'MainActivity must refuse WebViews that would drop the site CSP headers');
assert.match(main, /protected void load\(\)/, 'the WebView check must run before the site is loaded');
assert.match(read('android/app/build.gradle'), /androidx\.webkit:webkit:/, 'app must declare androidx.webkit for WebViewFeature');
// Native bridge: the page must not be able to reach Capacitor's native plugins.
assert.match(main, /WebViewCompat\.removeWebMessageListener\(webView, BRIDGE_OBJECT_NAME\)/, 'remove the modern WebMessageListener');
assert.match(main, /webView\.removeJavascriptInterface\(name\)/, 'remove the page-visible JavaScript interfaces');
assert.match(main, /PAGE_VISIBLE_INTERFACES\s*=\s*\{[\s\S]*"CapacitorHttpAndroidInterface"[\s\S]*"CapacitorCookiesAndroidInterface"/, 'list the plugin interfaces');
assert.match(main, /isFeatureSupported\(WebViewFeature\.WEB_MESSAGE_LISTENER\)[\s\S]*removeWebMessageListener/, 'removeWebMessageListener must be guarded by its @RequiresFeature');
assert.match(main, /BRIDGE_OBJECT_NAME = "androidBridge"/);
assert.match(main, /catch \(RuntimeException \| LinkageError ex\)/, 'a missing method at runtime must fail closed, not escape');
assert.match(main, /about:blank/, 'fail closed by blanking the page when the bridge cannot be removed');
// WebView debugging may only be enabled for debuggable (debug) builds, never unconditionally.
assert.match(main, /FLAG_DEBUGGABLE\) != 0\) \{\s*WebView\.setWebContentsDebuggingEnabled\(true\);/, 'WebView debugging must be gated on FLAG_DEBUGGABLE');
assert.equal((main.match(/setWebContentsDebuggingEnabled\(true\)/g) || []).length, 1, 'WebView debugging must be enabled in exactly one guarded place');
// Startup order: Capacitor's Bridge constructor starts a navigation inside super.load(). The site must be
// cancelled, the objects removed, and only then loaded again. A test on source order is a proxy; the device
// checklist in ANDROID_BUILD.md verifies the behaviour.
const loadBody = (main.match(/protected void load\(\) \{([\s\S]*?)\n    \}\n/) || [])[1] || '';
assert.ok(loadBody, 'load() body not found');
const at = (re) => { const m = loadBody.search(re); assert.ok(m >= 0, 'load() is missing ' + re); return m; };
const guardAt = at(/WebViewFeature\.WEB_MESSAGE_LISTENER\)\)/);
const superAt = at(/super\.load\(\)/);
const stopAt = at(/webView\.stopLoading\(\)/);
const detachAt = at(/detachNativeBridge\(webView\)/);
const siteAt = at(/webView\.loadUrl\(start != null \? start : getBridge\(\)\.getAppUrl\(\)\)/);
assert.ok(guardAt < superAt, 'both WebView features must be checked before Capacitor starts loading');
assert.ok(superAt < stopAt && stopAt < detachAt, 'cancel the navigation, then remove the bridge');
assert.ok(detachAt < siteAt, 'the site must be loaded only after the bridge is removed');
assert.doesNotMatch(loadBody.slice(0, detachAt), /getAppUrl|loadUrl\(getBridge/, 'no site load may happen before removal');
// Every JavaScript object Capacitor's Android sources publish to pages must be removed by MainActivity.
// A Capacitor upgrade that adds one fails here instead of silently reopening the bridge.
const capJavaDir = path.join(root, 'node_modules/@capacitor/android/capacitor/src/main/java');
const capFiles = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name.endsWith('.java')) capFiles.push(full);
  }
})(capJavaDir);
const exposed = new Set();
const listenerNames = new Set();
for (const file of capFiles) {
  const src = fs.readFileSync(file, 'utf8');
  for (const m of src.matchAll(/addJavascriptInterface\(\s*\w+\s*,\s*"([^"]+)"/g)) exposed.add(m[1]);
  for (const m of src.matchAll(/addWebMessageListener\(\s*\w+\s*,\s*"([^"]+)"/g)) listenerNames.add(m[1]);
}
assert.ok(exposed.size >= 3, 'expected Capacitor to publish its JavaScript interfaces (source layout changed?)');
assert.ok(listenerNames.has('androidBridge'), 'Capacitor renamed its message listener');
// Resolve what MainActivity actually removes, so a name that only appears elsewhere in the file cannot satisfy the check.
const constName = (main.match(/BRIDGE_OBJECT_NAME\s*=\s*"([^"]+)"/) || [])[1];
assert.ok(constName, 'BRIDGE_OBJECT_NAME must be a string constant');
const arrayBody = (main.match(/PAGE_VISIBLE_INTERFACES\s*=\s*\{([\s\S]*?)\}/) || [])[1];
assert.ok(arrayBody, 'PAGE_VISIBLE_INTERFACES array not found');
const removedInterfaces = new Set([...arrayBody.matchAll(/"([^"]+)"|\bBRIDGE_OBJECT_NAME\b/g)].map((m) => (m[1] !== undefined ? m[1] : constName)));
assert.ok(/removeWebMessageListener\(\s*webView\s*,\s*BRIDGE_OBJECT_NAME\s*\)/.test(main), 'the message listener must be removed through BRIDGE_OBJECT_NAME');
// Capacitor's exact listener set must equal what MainActivity removes. A new or renamed listener fails here.
assert.deepEqual([...listenerNames], [constName], 'Capacitor added or renamed a message listener; remove it explicitly');
// Every JavaScript interface Capacitor exposes, including the fallback androidBridge, must be in the removal array.
for (const name of exposed) {
  assert.ok(removedInterfaces.has(name), `PAGE_VISIBLE_INTERFACES must remove Capacitor JavaScript interface ${name}`);
}
assert.doesNotMatch(read('public/app.js') + read('public/voice.js'), /androidBridge|window\.Capacitor|Capacitor\.Plugins/, 'the website must not depend on the native bridge');
const colors = read('android/app/src/main/res/values/colors.xml');
for (const c of ['colorPrimary', 'colorPrimaryDark', 'colorAccent']) {
  assert.match(colors, new RegExp('name="' + c + '"'), `styles.xml needs @color/${c}`);
}
assert.match(read('android/app/src/main/res/values/ic_launcher_background.xml'), /name="ic_launcher_background">#2D5A47</, 'adaptive icon background must be the brand colour');
for (const f of ['mipmap-mdpi/ic_launcher.png', 'mipmap-xxxhdpi/ic_launcher_foreground.png', 'drawable-port-xhdpi/splash.png', 'drawable/splash.png']) {
  assert.ok(exists('android/app/src/main/res/' + f), 'missing generated asset ' + f);
}

const pkg = JSON.parse(read('package.json'));
assert.equal(pkg.dependencies['@capacitor/core'], pkg.dependencies['@capacitor/android'], 'Capacitor packages must share one version');
assert.match(pkg.dependencies['@capacitor/core'], /^\d+\.\d+\.\d+$/, 'Capacitor must be pinned to an exact version');
// Google sign-in: the app opens Google in the system browser and returns through a verified App Link (https), never a custom scheme.
assert.equal(config.android.appendUserAgent, 'TableverseApp', 'the website detects the app by this user-agent marker');
assert.doesNotMatch(read('capacitor.config.json'), /client_secret|GOOGLE_CLIENT_SECRET|GOCSPX/i, 'no OAuth secrets in the Capacitor config');
const filter = (manifest.match(/<intent-filter android:autoVerify="true">[\s\S]*?<\/intent-filter>/) || [''])[0];
assert.ok(filter, 'the App Link intent filter must use android:autoVerify="true"');
assert.match(filter, /android:scheme="https"\s+android:host="playtableverse\.com"\s+android:path="\/api\/auth\/google\/app-return"/, 'verified App Link for the exact return path only');
assert.match(filter, /android\.intent\.action\.VIEW/);
assert.match(filter, /android\.intent\.category\.BROWSABLE/);
assert.doesNotMatch(manifest, /android:scheme="tableverse"/, 'the custom scheme must be gone');
assert.match(main, /APP_RETURN_PATH = "\/api\/auth\/google\/app-return"/);
assert.match(main, /TICKET = Pattern\.compile\("\^\[A-Za-z0-9_-\]\{20,128\}\$"\)/, 'tickets must be validated before they reach the WebView');
assert.match(main, /"https"\.equals\(data\.getScheme\(\)\)/, 'only https links are accepted');
assert.match(main, /site\.equalsIgnoreCase\(data\.getHost\(\)\)/, 'the link must be for the site host, not any host');
assert.match(main, /\/api\/auth\/google\/ticket/, 'the WebView redeems tickets on the site origin only');
assert.match(main, /public void onNewIntent\(Intent intent\)/);

// API 36 release: SDK levels, the Android Gradle Plugin that supports them, and the Gradle it requires.
const variables = read('android/variables.gradle');
assert.match(variables, /compileSdkVersion = 36\b/, 'compileSdk must be 36');
assert.match(variables, /targetSdkVersion = 36\b/, 'targetSdk must be 36');
assert.match(variables, /minSdkVersion = 24\b/, 'minSdk must be at least 24 for Play automatic protection');
const rootGradle = read('android/build.gradle');
const agp = rootGradle.match(/com\.android\.tools\.build:gradle:(\d+)\.(\d+)\.(\d+)/);
assert.ok(agp, 'the Android Gradle Plugin version must be pinned');
assert.ok(Number(agp[1]) > 8 || (Number(agp[1]) === 8 && Number(agp[2]) >= 11), 'AGP must be 8.11 or later to support API 36');
const wrapper = read('android/gradle/wrapper/gradle-wrapper.properties');
assert.match(wrapper, /gradle-8\.13-all\.zip/, 'Gradle 8.13 is the minimum for AGP 8.11');
assert.match(wrapper, /distributionUrl=https\\:\/\/services\.gradle\.org\//, 'the wrapper must download from services.gradle.org');
assert.match(wrapper, /^distributionSha256Sum=[0-9a-f]{64}$/m, 'the wrapper must pin the distribution SHA-256');
assert.match(wrapper, /^distributionSha256Sum=fba8464465835e74f7270bbf43d6d8a8d7709ab0a43ce1aa3323f73e9aa0c612$/m, 'the pinned SHA-256 must be the official Gradle 8.13 all-distribution checksum');
// Java 21 for the app and for Capacitor's generated module; the application ID and namespace are unchanged.
assert.match(read('android/app/capacitor.build.gradle'), /sourceCompatibility JavaVersion\.VERSION_21/);
const appGradle = read('android/app/build.gradle');
assert.match(appGradle, /namespace "com\.playtableverse\.app"/);
assert.match(appGradle, /applicationId "com\.playtableverse\.app"/);
// Signing stays outside the repository: no signing config and no keystore reference in tracked build files.
assert.doesNotMatch(appGradle, /signingConfigs|storeFile|storePassword|keyPassword/, 'release signing must not be configured in Git');
assert.doesNotMatch(rootGradle, /signingConfigs|storeFile|storePassword|keyPassword/);
assert.match(appGradle, /buildTypes \{\s*release \{/, 'the release build type must exist, so bundleRelease can run');
assert.match(appGradle, /androidx\.activity:activity:\$androidxActivityVersion/, 'androidx.activity is declared for OnBackPressedCallback');
// Back on targetSdk 36: onBackPressed() is not called on Android 16, so the handler must use the dispatcher.
const back = read('android/app/src/main/java/com/playtableverse/app/MainActivity.java').replace(/\r\n/g, '\n');
assert.doesNotMatch(back, /public void onBackPressed\(\)/, 'the onBackPressed override is not called on targetSdk 36');
assert.match(back, /getOnBackPressedDispatcher\(\)\.addCallback\(this, new OnBackPressedCallback\(true\)/, 'back must use the dispatcher');
assert.match(back, /webView\.canGoBack\(\)/, 'back still goes through the site history first');
assert.match(back, /setEnabled\(false\);\s*getOnBackPressedDispatcher\(\)\.onBackPressed\(\);\s*setEnabled\(true\);/, 'with no history the system default must run');

// Keystores and signing passwords must never be committed.
const androidIgnore = read('android/.gitignore');
for (const rule of ['*.jks', '*.keystore', 'keystore.properties']) {
  assert.match(androidIgnore, new RegExp('^' + rule.replace(/[.*]/g, (c) => '\\' + c) + '$', 'm'), `android/.gitignore must ignore ${rule}`);
}

console.log('android config test: ok');
