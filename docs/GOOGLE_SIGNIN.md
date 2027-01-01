# Sign in with Google

Status: implemented for the website and the Android app. Both open Google's own page (the browser flow below): sign in, sign up, link, and confirm an account deletion. **Off** unless every required setting below is present. Not yet configured or verified in production.

## Cost
Free. Google sign-in has no usage charge. It needs a Google Cloud project, an OAuth consent screen and a **Web** OAuth client. Only `openid`, `email` and `profile` are requested.

## Settings
| Variable | Secret? | Needed for | Notes |
| --- | --- | --- | --- |
| `GOOGLE_CLIENT_ID` | No | Every Google sign-in | Public client ID |
| `GOOGLE_CLIENT_SECRET` | **Yes** | Browser flow (website account link, Android) | Render dashboard only. Never commit it, never put it in `render.yaml`, `capacitor.config.json` or client code. |
| `PUBLIC_APP_URL` | No | Browser flow | `https://playtableverse.com`, no trailing slash. The Android App Link host must be this host. |
| `ANDROID_APP_SHA256` | No (public) | **Android sign-in only** | Comma-separated SHA-256 certificate fingerprints of the release signing key(s). See "Android App Links" below. |

Android sign-in is enabled only when **all** of these hold: the privacy notice is live, `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set, `PUBLIC_APP_URL` is `https://playtableverse.com`, and `ANDROID_APP_SHA256` holds at least one valid fingerprint and no invalid one. If any entry is malformed, the whole Android setting is ignored (fail closed). The app then shows no Google button, the app's start route refuses, and `/.well-known/assetlinks.json` and `/api/auth/google/app-return` return 404.

The iPhone app shows no Google button (`isIosApp()` in `public/google-signin.js`): Apple asks apps with a Google login to offer another login that
hides the e-mail address as well (App Review Guideline 4.8). People sign in there with e-mail and password. `assetlinks.json` needs only
`ANDROID_APP_SHA256`; it is served without Google sign-in too, because invite links use it.

## One-time setup (owner, Google Cloud Console)
1. Create or pick a project at console.cloud.google.com.
2. APIs & Services > OAuth consent screen: user type External, app name Tableverse, support email, privacy policy and terms links, authorised domain. Publish it ("In production") so people who are not test users can sign in.
3. Credentials > Create credentials > OAuth client ID > **Web application**.
   - Authorised JavaScript origin: `https://playtableverse.com`.
   - Authorised redirect URI: `https://playtableverse.com/api/auth/google/callback` (`PUBLIC_APP_URL` + `/api/auth/google/callback`). It is the same for the website and the app.
4. Render: set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (marked secret) and check `PUBLIC_APP_URL`. Redeploy.
5. Keep the privacy notice unpublished-and-off until it is live: sign-in is gated on it.

## Website fallback (Google Identity Services)
Used only while `GOOGLE_CLIENT_SECRET` or `PUBLIC_APP_URL` is missing. It also needs the site's address among the client's Authorised JavaScript origins. Without it Google answers 400 for its button and the page is not told, which is why the browser flow comes first.
1. `GET /api/auth/google/config` gives the client ID and a nonce tied to the browser's CSRF cookie.
2. The page posts Google's ID token to `POST /api/auth/google`. The server verifies the RS256 signature against Google's keys, the issuer, the audience, expiry, the nonce and `email_verified`.
3. A linked Google identity signs in (a suspended account is refused). A new person gets `needsSignup`, then `POST /api/auth/google/complete` creates a verified account.
4. A Google address that already belongs to a password account is **refused**, never linked by address.

## Browser flow (website and Android)
The page remembers in `sessionStorage` what was being done and the table or page it was on (`TvGoogle.takeBack`), so a person who came through a table link is back at that table. A failed sign-in opens the log-in window again with the reason; linking and deleting end on the Account tab (`/#account`).

Google blocks OAuth inside embedded WebViews, so the Android app never loads `accounts.google.com`. The page asks the server for the Google address and navigates there; Capacitor opens that navigation in the system browser.

The flow uses **PKCE (S256)** and a **single-use, validated state**, and it is **bound to the WebView or browser that started it**.

1. `GET /api/auth/google/start?mode=login|link|delete&client=web|app&remember=0|1`
   - The server creates a random `state`, a `nonce`, and a PKCE verifier. It sends Google only the S256 challenge; the verifier stays in the server-side flow entry.
   - It sets `ct_gflow` (random, 10 minutes, `HttpOnly`, `SameSite=Lax`) in the requesting browser or WebView, and keeps only its hash with the flow.
   - Link and delete mode require a session. Android sign-in refuses when `ANDROID_APP_SHA256` is not set.
2. Google redirects to `GET /api/auth/google/callback?code&state`. The server accepts only a 43-character `state` (32 random bytes, base64url), takes the flow once, exchanges the code with the client secret and the **PKCE verifier**, and verifies the ID token with the stored nonce. It creates a **one-time ticket** (2 minutes) bound to the flow's browser hash.
   - Website: the reply is a small page on this site that moves the browser to `/api/auth/google/ticket?t=…`. A redirect from Google would not carry the SameSite=Strict trusted-device cookie.
   - Android: the reply is a 302 to `https://playtableverse.com/api/auth/google/app-return?t=…`, which Android opens in the app as a verified App Link.
3. `GET /api/auth/google/ticket?t=…` redeems the ticket **in the browser or WebView that holds `ct_gflow`**. A ticket whose binding does not match is refused, and nothing is signed in and nothing is consumed from the browser's own pending sign-in. A matching ticket clears `ct_gflow` and then:
   - **Login:** starts a session and a trusted device (if "Keep me signed in"), retires the device this browser trusted before along with its sessions, and redirects to `/?google=signedin`.
   - **New person:** keeps the verified claims in a 15-minute pending entry (`ct_gsignup`), and redirects to `/?google=signup`. The username step uses `GET /api/auth/google/pending` and `POST /api/auth/google/signup`.
   - **Link:** attaches the verified subject to the signed-in account. A subject held by another account, or a second identity on this account, is refused.
   - **Delete:** deletes nothing. It keeps the verified claims for five minutes, tied to the session that asked, and redirects to `/?google=delete`, where the person presses the button. `POST /api/me/delete-account` with `{ google: true }` then checks that the claims belong to this account and uses them once. Google Play requires that an account can be deleted inside the app; an account with only Google has no password to confirm with.
   - **Errors:** redirect to `/?google=error&m=…` with a plain message.

A second Google sign-in started in the same browser (another tab, a second click) does not replace the browser's binding while it is still valid, so the first ticket still matches its own binding. Each ticket is checked against its binding before it is used, so a ticket opened in another browser is refused without spending the real sign-in.

Why the callback does not sign anyone in: the callback runs in whichever browser Google returns to. Signing in there would let a crafted link sign a victim in as someone else (login CSRF). The ticket only has meaning in the browser that holds the matching `ct_gflow`.

**A guest who signs up with Google** keeps the same player row (`completeGoogleSignup`, `guestId`), so games, coins and friends stay, as with an email sign-up.

## Android App Links
- The manifest declares an intent filter with `android:autoVerify="true"` for `https://playtableverse.com/api/auth/google/app-return` only. The app's `MainActivity` accepts a ticket only from that https link, from the site's host, with a 20-128 character base64url ticket. It then loads `/api/auth/google/ticket?t=…` on the site origin in its WebView, which holds the `ct_gflow` cookie.
- Android verifies the link with `https://playtableverse.com/.well-known/assetlinks.json`. The server serves it when Android sign-in is on:
  ```json
  [{"relation":["delegate_permission/common.handle_all_urls"],"target":{"namespace":"android_app","package_name":"com.playtableverse.app","sha256_cert_fingerprints":["AA:BB:…:ZZ"]}}]
  ```
  The fingerprints come from `ANDROID_APP_SHA256`.
- The custom scheme `tableverse://` is **not** used any more. Any app could claim it.

### Where the fingerprint comes from (owner)
The SHA-256 must be the certificate of the key that signs the **release** build the users install.
- **Google Play App Signing (recommended, the usual setup):** Play Console > the app > Setup > App integrity > App signing key certificate > SHA-256 certificate fingerprint. This is the key Google uses to sign the users' copies. The upload key's fingerprint is **not** the one to use.
- **Self-managed keystore:** `keytool -list -v -keystore <release.jks> -alias <alias>` and copy the `SHA256:` line (colon-separated, uppercase).
- If you have both, put both in `ANDROID_APP_SHA256` (comma-separated).
- Do not add debug-key fingerprints to production. Test debug builds with App Links separately.
- Never paste the keystore, its passwords or the private key anywhere. The fingerprint is public and is safe to store in Render as an ordinary environment variable.

Check after deploying: open `https://playtableverse.com/.well-known/assetlinks.json` (must be 200 JSON, no redirect), then on the device `adb shell pm get-app-links com.playtableverse.app` should show `playtableverse.com: verified`.

## Trusted-device handling
`ct_device` is `SameSite=Strict`. The browser flow avoids cross-site redirects before the ticket step, so the cookie is sent on the ticket request for the website. For the app, the ticket is loaded natively in the WebView. Either way, the retirement runs in the sign-in transaction as after a password login. Test it on a device: sign in as A with "Keep me signed in", then sign in as B in the same browser, and A's trusted device must be gone.

## Limits and known gaps
- **Single instance only.** The flow store, ticket store and pending-signup store are in memory. A restart or a second instance between steps makes that attempt fail; the person starts again.
- A device that does not honour App Links (not verified) falls back to the browser page "Finish signing in in the Tableverse app". The sign-in does not complete there. This is intended.
- Google-only accounts have no password. Password reset and verification emails do nothing for them.
- Deleting a Google-linked account asks for a fresh Google sign-in whose verified subject must match the linked one.
- Google learns that the person signs in to Tableverse. `docs/PRIVACY_NOTICE_DRAFT.md` and `docs/PRIVACY_NOTICE_OWNER_DECISIONS.md` need the owner's review for this processor.
- Rate limits: `RL_GOOGLE_IP_LIMIT` and `RL_GOOGLE_SIGNUP_IP_LIMIT`.

## Manual checks before turning it on
- Google Cloud: consent screen published; Web client with the redirect URI and origin above.
- Render: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (secret), `PUBLIC_APP_URL`, `ANDROID_APP_SHA256` (release fingerprint), privacy notice live. Confirm `assetlinks.json` is served as above.
- Website: new Google account, returning one, link from the account tab, "Keep me signed in", sign out.
- Android, release build on a device: the button opens the system browser, the return opens the app directly (no chooser), the signed-in state shows, device retirement works, and back navigation works.
- Refusals: an address already used by a password account; a suspended account; a Google identity held elsewhere; a reused or expired ticket; a ticket opened in another browser.

## Tests
- `tests/google-auth.test.js`: ID-token checks with a local key pair.
- `tests/google-browser-flow.test.js`: the authorization URL with the PKCE challenge, the token exchange with the verifier (fails closed), and the flow store.
- `tests/google-flow-binding.test.js`: PKCE, single-use and validated state, the login-CSRF case, the App Link return, assetlinks, and the fail-closed Android gate.
- `tests/google-signin.pg.test.js` and `tests/google-link.pg.test.js`: PostgreSQL flows and link rules.
- `tests/google-integration.pg.test.js`: real HTTP server and PostgreSQL. Website sign-in with trusted-device retirement, the login-CSRF attack, linking and its refusals, the Android App Link round trip, and PKCE end to end. Google's token endpoint and signature check are stubbed.
- `tests/android-config.test.js`: the verified App Link filter, the https and host checks in `MainActivity`, the UA marker, and no secrets in the Capacitor config.
