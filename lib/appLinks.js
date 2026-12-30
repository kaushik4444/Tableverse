'use strict';
/**
 * The two public files that tie playtableverse.com to the phone apps, so an invite link opens in the app:
 *   /.well-known/assetlinks.json             Android, from ANDROID_APP_SHA256 (the certificate fingerprints, comma-separated)
 *   /.well-known/apple-app-site-association  iPhone and iPad, from APPLE_TEAM_ID (ten characters)
 * Neither value is secret. Each file exists only when its value is well formed and the site is https://playtableverse.com, the one
 * host the apps name (fail closed). They do not depend on Google sign-in: invite links work without it.
 */
const APP_ID = 'com.playtableverse.app';
const APP_HOST = 'playtableverse.com';
const FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;
const TEAM_ID = /^[A-Z0-9]{10}$/;

const onAppHost = (env) => { try { const u = new URL(String(env.PUBLIC_APP_URL || '').trim()); return u.protocol === 'https:' && u.host === APP_HOST; } catch { return false; } };

/** The Android fingerprints, or [] when one is malformed: a typing mistake turns the file off instead of half-working. */
function fingerprints(env) {
  const list = String(env.ANDROID_APP_SHA256 || '').split(',').map((f) => f.trim().toUpperCase()).filter(Boolean);
  return list.every((f) => FINGERPRINT.test(f)) ? list : [];
}

function android(env) {
  const prints = fingerprints(env);
  if (!prints.length || !onAppHost(env)) return null;
  return [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: APP_ID, sha256_cert_fingerprints: prints } }];
}

function apple(env) {
  const team = String(env.APPLE_TEAM_ID || '').trim();
  if (!TEAM_ID.test(team) || !onAppHost(env)) return null;
  const id = `${team}.${APP_ID}`;
  return { applinks: { details: [{ appIDs: [id], components: [{ '/': '/play/*', comment: 'invites and game pages' }] }] }, webcredentials: { apps: [id] } };
}

/** The file for a path, or null when the path is not one of the two or the file is off. Apple's file has no extension but is JSON too. */
function file(rel, env) {
  const body = rel === '/.well-known/assetlinks.json' ? android(env) : rel === '/.well-known/apple-app-site-association' ? apple(env) : null;
  return body && JSON.stringify(body);
}

module.exports = { APP_ID, APP_HOST, fingerprints, onAppHost, android, apple, file };
