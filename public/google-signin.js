/* Sign in with Google (Google Identity Services). Loaded only when the server says it is configured: nothing is requested from
   Google otherwise. The page asks the server for the client ID and a nonce, shows Google's button, and hands the ID token it
   receives back to app.js, which sends it to the server. The server checks the token; nothing here is trusted. */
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
      const width = Math.min(320, Math.max(200, el.clientWidth || 280));
      id.renderButton(el, { type: 'standard', theme: 'filled_black', size: 'large', text: 'continue_with', shape: 'pill', logo_alignment: 'left', width });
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

  /** Opens Google in the system browser (the app) or in this browser (the website). `mode` is 'login' or 'link'. Google's own
   *  page does the sign-in; the server receives the result, never this page. */
  async function startBrowser({ mode = 'login', remember = false } = {}) {
    const q = new URLSearchParams({ mode, client: isApp() ? 'app' : 'web', remember: remember ? '1' : '0' });
    const r = await fetch('/api/auth/google/start?' + q, { credentials: 'same-origin', headers: { accept: 'application/json' } });
    const out = await r.json().catch(() => ({}));
    if (!r.ok || !out.url) throw new Error(out.error || 'Google sign-in is not available right now.');
    location.href = out.url;
  }

  window.TvGoogle = { available, mount, reset, isApp, browserAvailable, startBrowser };
})();
