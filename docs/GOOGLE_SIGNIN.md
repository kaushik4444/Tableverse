# Sign in with Google

Status: implemented for the website (Google Identity Services button) and the Android app (browser flow). Off unless **all** of these hold: the privacy notice is live, `GOOGLE_CLIENT_ID` is set, and (for the browser flow used by the app and the account-tab link) `GOOGLE_CLIENT_SECRET` and `PUBLIC_APP_URL` are set. Not yet configured or verified in production.

## Cost
Free. Google sign-in has no usage charge and needs no billing account. It needs a Google Cloud project, an OAuth consent screen and one **Web** OAuth client. Only `openid`, `email` and `profile` are requested, which does not require Google's app verification.

## Secrets and configuration
| Variable | Secret? | Used for |
| --- | --- | --- |
| `GOOGLE_CLIENT_ID` | No (public) | Website button, app browser flow, token audience check |
| `GOOGLE_CLIENT_SECRET` | **Yes** | Browser flow code exchange only. Set it in the Render dashboard. Never commit it, never put it in `render.yaml`, `capacitor.config.json` or any client file. |
| `PUBLIC_APP_URL` | No | Builds the redirect URI, `${PUBLIC_APP_URL}/api/auth/google/callback`. No trailing slash. |

Without the secret the website still shows the Google button (GIS, no secret needed), but the browser flow, the Android app button and the account-tab link stay off.

## One-time setup (the owner, in Google Cloud Console)
1. Create a project (or use an existing one) at console.cloud.google.com.
2. APIs & Services > OAuth consent screen: User type External. App name Tableverse, support email, the privacy policy and terms links, and the authorised domain. Publish it ("In production") so people who are not test users can sign in.
3. Credentials > Create credentials > OAuth client ID > Web application.
   - **Authorised JavaScript origins**: the production origin (`https://playtableverse.com`) and any other origin that should offer sign-in.
   - **Authorised redirect URIs**: `https://playtableverse.com/api/auth/google/callback` (use the exact value of `PUBLIC_APP_URL` plus `/api/auth/google/callback`). Add the Render URL as a second redirect URI if it serves users.
4. Copy the client ID into Render as `GOOGLE_CLIENT_ID` and the client secret into Render as `GOOGLE_CLIENT_SECRET` (marked secret). Confirm `PUBLIC_APP_URL` matches the origin in step 3. Redeploy.
5. Keep it off until the privacy notice is published: the server only enables sign-in while `privacyLive` is true.

## How the website works (Google Identity Services)
1. The page asks `GET /api/auth/google/config` for the client ID and a **nonce** (a hash of the browser's CSRF cookie). Google puts the nonce into the ID token.
2. The page sends the ID token to `POST /api/auth/google`. The server checks, with no extra dependency: the RS256 signature against Google's published keys (cached), the issuer, the audience (our client ID), expiry, the nonce, and that Google reports the email as **verified**.
3. A known Google identity signs in (a suspended account is refused). A new person gets `needsSignup`, then `POST /api/auth/google/complete` with the same token creates the account, already verified, and starts a session.
4. A Google address that already belongs to an email-and-password account is **refused**, never linked by address. Linking by address would let whoever controls that Google mailbox take over the account.

## How the browser flow works (the Android app, and the account-tab link on the website)
Google blocks OAuth inside embedded WebViews, so the app never loads `accounts.google.com`. Its Google button calls the server, which returns Google's authorization URL, and the page navigates to it. Capacitor opens that navigation in the system browser.

1. `GET /api/auth/google/start?mode=login|link&client=web|app&remember=0|1` returns the authorization URL. It carries a random `state` and a `nonce`. Both are held in a server-side flow store with a 10-minute lifetime, and the store is single-use. Link mode requires an existing session.
2. For the **website**, `start` also sets a 10-minute `ct_gflow` cookie, and the flow keeps a hash of it. Google redirects to `GET /api/auth/google/callback?code&state`. The server takes the flow by `state` (one use only). If the browser does not present the matching `ct_gflow` cookie, the sign-in is refused, so a link started in another browser cannot sign this one in (login CSRF). The server then exchanges the code at Google's token endpoint **with the client secret**, verifies the ID token with the stored nonce, and creates a **one-time ticket** (2-minute lifetime).
3. The server sends the browser to the ticket's return target:
   - **Website:** `/api/auth/google/ticket?t=…`, a 302 in the same browser.
   - **Android app:** a small HTML page that opens `tableverse://auth?t=…`, which Android routes to the app.
4. In the app, `MainActivity` checks the ticket's format and loads `${site origin}/api/auth/google/ticket?t=…` in the WebView. Because that is the site's own origin, the session cookie belongs to the WebView.
5. `GET /api/auth/google/ticket` redeems the ticket once:
   - **Login:** a known identity starts a session (plus a trusted device if "Keep me signed in" was ticked). Redirect to `/?google=signedin`.
   - **New person:** the verified claims are kept server-side in a 15-minute pending entry, and a `ct_gsignup` cookie points to it. Redirect to `/?google=signup`. The page calls `GET /api/auth/google/pending` for the suggested name and then `POST /api/auth/google/signup` with the username, the 18+ confirmation and the optional device choice. The Google claims never leave the server in this step.
   - **Link:** the verified Google subject is attached to the signed-in account (`linkGoogle`). Redirect to `/?google=linked`. A subject already linked to another account, or a different Google identity on this account, is refused.
   - **Errors:** redirect to `/?google=error&m=…` with a plain message.

### Android: the custom scheme and its risk
The website's browser flow is bound to the browser that started it (see step 2). The app's flow **cannot** be bound this way: it starts in the app's WebView and returns through the system browser, which has its own cookies. So an attacker who gets a victim to open a crafted callback link in the system browser can sign the victim's **app** in as the attacker's account (login CSRF). The state is single-use and short-lived, so the attacker needs a fresh code and state at the moment of the attack. Treat this as an open risk for the app until a binding that works across the WebView and the browser is found, or until verified App Links are set up.
The return uses the custom scheme `tableverse://`. **Any app on the device can register the same scheme**, so Android may show a chooser, or another app could receive the link. What protects the sign-in:
- A ticket is only ever created by the server after a valid Google exchange, and is bound to the browser's `state`. A stolen or forged ticket cannot be created without the server.
- The ticket is single-use and lasts 2 minutes. Redeeming it twice fails.
- The app only accepts tickets that match the format check, and it only loads them on the site's origin.

This is **weaker than verified App Links**. A stronger setup uses `https://playtableverse.com/…` links with an `assetlinks.json` file that binds the app's signing certificate. That needs the owner's release signing fingerprint, which is not in the repository. Until then, treat the custom scheme as an accepted risk. Do not describe the Android sign-in as verified-app-link protected.

## Limits and known gaps
- **Single instance only.** The flow store, the ticket store and the pending-signup store are in memory. A restart or a second instance during a sign-in makes that attempt fail and the person has to try again. This matches the rest of the single-instance design (see `docs/mobile/android-readiness.md`).
- **Device cookie.** `ct_device` uses `SameSite=Strict` and `Path=/api/auth`. The callback is a cross-site navigation from Google, so on some browsers the device cookie may not be sent on the redirect. If it is not, the trusted device is not retired on a browser sign-in. Test on device; the sign-in still works.
- Google-only accounts have no password. Login, password reset and verification emails look only at the email identity, so they do nothing for these accounts.
- **Deleting a Google account** asks for a fresh Google sign-in, and the verified subject must equal the one linked to the account.
- The ID token is bound to the browser by the nonce and expires in about an hour. It is not stored.
- Privacy: Google learns that the person signs in to Tableverse. `docs/PRIVACY_NOTICE_DRAFT.md` still needs the owner's review for this processor.
- Rate limits: `RL_GOOGLE_IP_LIMIT` and `RL_GOOGLE_SIGNUP_IP_LIMIT`.

## Manual checks before turning it on
- Google Cloud: consent screen published, web client with the exact redirect URI and origins above.
- Render: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (secret), `PUBLIC_APP_URL` and the privacy notice live.
- Website: sign in with a new Google account, a returning one, and link from the account tab. Check "Keep me signed in" and sign out.
- Android (release build, a real device): the button opens the system browser, the return reopens the app, the signed-in state shows, and back navigation works. Confirm the chooser does not appear unexpectedly.
- Refused cases: an address already used by a password account, a suspended account, a subject linked elsewhere, an expired or reused ticket.

## Tests
- `tests/google-auth.test.js`: ID-token checks with a local key pair, and the authorization URL and code exchange with a fake HTTP poster (no network).
- `tests/google-browser-flow.test.js`: the authorization URL, the exchange (secret sent, fails closed), and the flow store (single-use, expiry, bounded).
- `tests/google-signin.pg.test.js`: the GIS flow on PostgreSQL, including the refused-link, suspension and race cases. Runs in the PostgreSQL CI step.
- `tests/android-config.test.js`: the `tableverse://auth` intent filter, the UA marker, the ticket format check in `MainActivity`, and no OAuth secrets in the Capacitor config.
