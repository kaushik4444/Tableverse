# What only you can do

In this order; the details are in the linked pages. Everything else is in the repository.

**Now, because it takes time**
- [ ] Google Play developer account, and Apple Developer Program.
- [ ] Find 12 or more people for the 14-day closed test (new personal Google accounts need it).

**Legal** (`npm run legal:check` lists every open place, [owner decisions](../PRIVACY_NOTICE_OWNER_DECISIONS.md))
- [ ] Impressum: set the values below, then `LEGAL_IMPRESSUM_PUBLISHED=true`. The text is approved (2026-12-31).
- [ ] Answer the OWNER questions and have a lawyer look at the LEGAL ones.
- [ ] Say when the pages may go live. The stores need `/privacy` and `/delete-account`.

**Render** (Environment)
- [ ] `IMPRESSUM_NAME`, `IMPRESSUM_ADDRESS`, `PUBLIC_CONTACT_EMAIL`, `IMPRESSUM_PHONE` (for example `+49 30 1234567`; only the Impressum needs it)
- [ ] `ANDROID_APP_SHA256` and `APPLE_TEAM_ID` ([RELEASE.md](RELEASE.md))
- [ ] `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` ([GOOGLE_SIGNIN.md](../GOOGLE_SIGNIN.md)); the first deployment with them turns the button on

**GitHub** (Settings, Environments)
- [ ] `google-play` and `app-store`: you as required reviewer, only `main`, and the secrets in [RELEASE.md](RELEASE.md)
- [ ] `production`: you as required reviewer, so the nightly web release waits for your click ([RELEASES.md](../RELEASES.md))

**Stores** ([STORE_LISTING.md](STORE_LISTING.md))
- [ ] Texts, pictures, Data safety, App privacy, age rating, and a test account for the reviewers
- [ ] The checks on a real Android phone and a real iPhone at the end of [RELEASE.md](RELEASE.md)
