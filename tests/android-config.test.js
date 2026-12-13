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

const main = read('android/app/src/main/java/com/playtableverse/app/MainActivity.java');
assert.match(main, /webView\.canGoBack\(\)/, 'back must go through the site history first');

assert.match(main, /WebViewFeature\.DOCUMENT_START_SCRIPT/, 'MainActivity must refuse WebViews that would drop the site CSP headers');
assert.match(main, /protected void load\(\)/, 'the WebView check must run before the site is loaded');
assert.match(read('android/app/build.gradle'), /androidx\.webkit:webkit:/, 'app must declare androidx.webkit for WebViewFeature');
// Native bridge: the page must not be able to reach Capacitor's native plugins.
assert.match(main, /WebViewCompat\.removeWebMessageListener\(webView, BRIDGE_OBJECT_NAME\)/, 'remove the modern WebMessageListener');
assert.match(main, /webView\.removeJavascriptInterface\(BRIDGE_OBJECT_NAME\)/, 'remove the fallback JavaScript interface');
assert.match(main, /BRIDGE_OBJECT_NAME = "androidBridge"/);
assert.match(main, /about:blank/, 'fail closed by blanking the page when the bridge cannot be removed');
const capMessageHandler = fs.readFileSync(path.join(root, 'node_modules/@capacitor/android/capacitor/src/main/java/com/getcapacitor/MessageHandler.java'), 'utf8');
assert.match(capMessageHandler, /"androidBridge"/, 'Capacitor renamed its bridge object; update MainActivity.BRIDGE_OBJECT_NAME');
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
assert.ok(!/google/i.test(read('capacitor.config.json')), 'Google sign-in is not enabled for the Android prototype');

console.log('android config test: ok');
