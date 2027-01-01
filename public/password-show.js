/* The Show button inside a password field: <span class="pw-field"><input type="password"><button type="button" data-pw-show>Show</button></span>.
 * Sending the form hides the password again, so that nobody reads it while the page waits, and browsers offer to save it. */
'use strict';
(() => {
  const set = (button, on) => {
    const input = button.parentElement.querySelector('input');
    input.type = on ? 'text' : 'password'; button.textContent = on ? 'Hide' : 'Show';
    button.setAttribute('aria-label', on ? 'Hide password' : 'Show password');
  };
  document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[data-pw-show]'); if (b) set(b, b.textContent === 'Show'); });
  document.addEventListener('submit', (e) => { for (const b of e.target.querySelectorAll('[data-pw-show]')) set(b, false); }, true);
})();
