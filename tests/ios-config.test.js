'use strict';
// Static checks for the iPhone app, the counterpart of android-config.test.js: same site, no native bridge for the page, invite links, a
// reason for the microphone, and finished pictures. The real build runs on a Mac (.github/workflows/mobile-ci.yml).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const links = require('../lib/appLinks');

const config = JSON.parse(read('capacitor.config.json'));
assert.match(config.ios.appendUserAgent, /TableverseApp TableverseIOS/, 'the site must be able to tell which app it is in');
assert.equal(config.ios.webContentsDebuggingEnabled, false);
assert.ok(fs.existsSync(path.join(root, config.webDir, config.server.errorPath)), 'the "no connection" page ships with the app');

const project = read('ios/App/App.xcodeproj/project.pbxproj');
assert.deepEqual([...new Set(project.match(/PRODUCT_BUNDLE_IDENTIFIER = [^;]+/g))], ['PRODUCT_BUNDLE_IDENTIFIER = ' + links.APP_ID]);
for (const v of project.match(/MARKETING_VERSION = [^;]+/g)) assert.equal(v, 'MARKETING_VERSION = ' + JSON.parse(read('mobile/version.json')).version, 'Xcode shows the same version as mobile/version.json');
assert.doesNotMatch(project, /DEVELOPMENT_TEAM = \w/, 'the team is given when a release is built, not committed');
for (const f of ['PrivacyInfo.xcprivacy in Resources', 'TableverseViewController.swift in Sources']) assert.ok(project.includes(f), f);
assert.match(read('ios/App/App/Base.lproj/Main.storyboard'), /customClass="TableverseViewController"/);

const swift = read('ios/App/App/TableverseViewController.swift');
assert.match(swift, /removeScriptMessageHandler\(forName: Self\.bridgeHandlerName\)[\s\S]*removeAllUserScripts\(\)/, 'the page must not reach the native bridge');
const handler = fs.readFileSync(path.join(root, 'node_modules/@capacitor/ios/Capacitor/Capacitor/WebViewDelegationHandler.swift'), 'utf8').match(/handlerName = "(\w+)"/)[1];
assert.match(swift, new RegExp(`bridgeHandlerName = "${handler}"`), 'the name Capacitor registers');
assert.match(swift, /url\.scheme == "https", url\.host == site\.host/);
assert.match(read('ios/App/App/App.entitlements'), new RegExp(`applinks:${links.APP_HOST.replace('.', '\\.')}`));

const plist = read('ios/App/App/Info.plist');
assert.match(plist, /NSMicrophoneUsageDescription<\/key>\s*<string>[^<]{40,}/, 'Apple asks for a real reason');
assert.doesNotMatch(plist, /NSCamera|NSLocation|NSContacts|NSPhotoLibrary|NSUserTracking|NSAllowsArbitraryLoads/, 'nothing else is asked for, and plain http stays blocked');
const privacy = read('ios/App/App/PrivacyInfo.xcprivacy');
assert.match(privacy, /NSPrivacyTracking<\/key>\s*<false\/>/);
assert.doesNotMatch(privacy, /Tracking<\/key>\s*<true\/>/);

const png = (p) => { const b = fs.readFileSync(path.join(root, p)); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), alpha: b[25] === 6 || b[25] === 4 }; };
const A = 'ios/App/App/Assets.xcassets/';
assert.deepEqual(png(A + 'AppIcon.appiconset/AppIcon-512@2x.png'), { w: 1024, h: 1024, alpha: false }, 'the App Store refuses an icon with transparency');
for (const i of JSON.parse(read(A + 'Splash.imageset/Contents.json')).images) assert.equal(png(A + 'Splash.imageset/' + i.filename).w, 2732);

// Apple 4.8: Google only next to an equivalent sign-in, which there is not yet
const google = read('public/google-signin.js');
assert.match(google, /TableverseIOS/); assert.match(google, /async function browserAvailable\(\) \{\s*if \(isIosApp\(\)\) return false;/); assert.match(google, /available\(\) \{ return !isIosApp\(\) &&/);
console.log('iPhone app: ok');
