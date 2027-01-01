/* Sign in with Google. Nothing is requested from Google before the player presses the button.
   Normally (the server has its client secret, `browserFlow`) the button opens Google's own page in this tab, or in the phone's browser
   for the Android app, and Google comes back to the server. Without the secret the website falls back to Google's own script and
   button (Identity Services), which also needs this site's address among the client's "Authorised JavaScript origins": where that is
   missing, Google shows a broken button and tells nobody, so it is not the first choice. The server checks everything. */
(function () {
  'use strict';
  const SRC = 'https://accounts.google.com/gsi/client';
  let config = null; // { enabled, clientId, nonce } once fetched
  let loading = null;

  async function fetchConfig() {
    try {
      const r = await fetch('/api/auth/google/config', { credentials: 'same-origin' });
      const c = await r.json();
      config = c && c.clientId && c.nonce && (c.enabled || c.deleteConfirm) ? c : { enabled: false, deleteConfirm: false };
    } catch { config = { enabled: false, deleteConfirm: false }; }
    return config;
  }

  function loadScript() {
    if (window.google && window.google.accounts && window.google.accounts.id) return Promise.resolve();
    if (!loading) {
      loading = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = SRC; s.async = true; s.defer = true;
        s.onload = () => resolve();
        s.onerror = () => { loading = null; reject(new Error('Google sign-in could not be loaded.')); };
        document.head.appendChild(s);
      });
    }
    return loading;
  }

  /** True when the server offers it. Asked once per page load. */
  async function available() { return !isIosApp() && (config || (await fetchConfig())).enabled === true; }

  /** Puts Google's button into `el`. `onCredential(idToken)` runs when the person finishes Google's own dialog.
   *  `forDelete` mounts it for confirming an account deletion, which the server offers even when sign-in is not. */
  async function mount(el, onCredential, onError, { forDelete = false } = {}) {
    try {
      const c = await fetchConfig(); // fresh each time: the nonce follows this browser's CSRF cookie, which can be replaced
      if (!(forDelete ? c.deleteConfirm : c.enabled) || !el || !el.isConnected) return false;
      await loadScript();
      const id = window.google.accounts.id;
      // a new nonce is fetched when the page's CSRF cookie changed since: the server only accepts tokens minted for this browser
      id.initialize({ client_id: c.clientId, nonce: c.nonce, callback: (resp) => { if (resp && resp.credential) onCredential(resp.credential); }, auto_select: false, cancel_on_tap_outside: true, itp_support: true });
      const width = Math.min(400, Math.max(200, el.clientWidth || 280));
      id.renderButton(el, { type: 'standard', theme: 'outline', size: 'large', text: 'continue_with', shape: 'pill', logo_alignment: 'left', width });
      return true;
    } catch (err) { if (onError) onError(err); return false; }
  }

  /** The nonce must match the CSRF cookie, which can be replaced; refetch before mounting after a sign-out. */
  function reset() { config = null; }

  /** True inside the Android app. Its WebView user agent carries the app marker (capacitor.config.json, android.appendUserAgent). */
  function isApp() { return /\bTableverseApp\b/.test(navigator.userAgent || ''); }

  /** True inside the iPhone and iPad app. Apple allows Google sign-in there only next to an equivalent such as Sign in with Apple
   *  (App Review 4.8), which Tableverse does not have yet: that app offers email accounts and guest play. */
  function isIosApp() { return /\bTableverseIOS\b/.test(navigator.userAgent || ''); }

  /** The server offers the browser flow when its client secret and public origin are configured. */
  // In the Android app, Google opens only when the server has its App Links set up (appFlow): otherwise the app shows no Google button.
  async function browserAvailable() {
    if (isIosApp()) return false;
    const c = await fetchConfig();
    if (c.enabled !== true || c.browserFlow !== true) return false;
    return !isApp() || c.appFlow === true;
  }

  const BACK = 'tv_google_back';
  /** What was being done when the page left for Google: { mode, hash }. Read once. The hash is the table or page the person was on. */
  function takeBack() {
    try { const b = JSON.parse(sessionStorage.getItem(BACK) || '{}'); sessionStorage.removeItem(BACK); return { mode: b.mode || 'login', hash: /^#[\w=/-]{1,60}$/.test(b.hash || '') ? b.hash : '' }; } catch { return { mode: 'login', hash: '' }; }
  }

  const MARK = '<svg viewBox="0 0 18 18" width="20" height="20" aria-hidden="true"><path fill="#4285F4" d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844c-.209 1.125-.843 2.078-1.796 2.717v2.258h2.908c1.702-1.567 2.684-3.874 2.684-6.615z"/><path fill="#34A853" d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332C2.438 15.983 5.482 18 9 18z"/><path fill="#FBBC05" d="M3.964 10.71c-.18-.54-.282-1.117-.282-1.71s.102-1.17.282-1.71V4.958H.957C.347 6.173 0 7.548 0 9s.348 2.827.957 4.042l3.007-2.332z"/><path fill="#EA4335" d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0 5.482 0 2.438 2.017.957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58z"/></svg>';
  /** The button that leaves for Google's page. */
  const buttonHTML = (label) => `<button type="button" class="btn ghost google-btn" id="googleBrowserBtn">${MARK}<span>${label}</span></button>`;

  /** Opens Google in the system browser (the app) or in this browser (the website). `mode` is 'login', 'link' or 'delete' (which only
   *  confirms who is there). Google's own page does the sign-in; the server receives the result, never this page. */
  async function startBrowser({ mode = 'login', remember = false } = {}) {
    const q = new URLSearchParams({ mode, client: isApp() ? 'app' : 'web', remember: remember ? '1' : '0' });
    const r = await fetch('/api/auth/google/start?' + q, { credentials: 'same-origin', headers: { accept: 'application/json' } });
    const out = await r.json().catch(() => ({}));
    if (!r.ok || !out.url) throw new Error(out.error || 'Google sign-in is not available right now.');
    try { sessionStorage.setItem(BACK, JSON.stringify({ mode, hash: location.hash })); } catch { /* the person lands on Home */ }
    location.href = out.url;
  }

  window.TvGoogle = { available, mount, reset, isApp, browserAvailable, startBrowser, buttonHTML, takeBack };
})();
