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
assert.match(read('android/variables.gradle'), /minSdkVersion = 23/);

// Windows checkouts use CRLF; normalise so the multi-line patterns below match on every platform.
const main = read('android/app/src/main/java/com/playtableverse/app/MainActivity.java').replace(/\r\n/g, '\n');
assert.match(main, /webView\.canGoBack\(\)/, 'back must go through the site history first');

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
const siteAt = at(/webView\.loadUrl\(ticket != null \? ticketUrl\(ticket\) : getBridge\(\)\.getAppUrl\(\)\)/);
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
assert.match(read('android/app/src/main/res/values/ic_launcher_background.xml'), /name="ic_launcher_background">#143F2E</, 'adaptive icon background must be the brand colour');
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

console.log('android config test: ok');
