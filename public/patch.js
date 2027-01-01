/* Redraws without rebuilding. A page is still written as one piece of HTML, but only what differs from the screen is changed: pictures are not
 * loaded again, animations do not start over, and the button under the finger stays the same button.
 * TvPatch(el, html) leaves `el` holding what `el.innerHTML = html` would. */
(function () {
  'use strict';
  const MARKS = ['data-act', 'data-modal-act', 'data-game', 'data-id', 'data-tab', 'data-kind', 'data-item', 'data-username', 'data-code', 'data-avatar', 'type', 'name'];
  const keys = new WeakMap(); // only for the new HTML, which does not change while it is read
  /** What makes an element the same thing in both versions: its tag, its first class and what it is for. A page (<main>) goes by all its classes. */
  function keyOf(n) {
    if (n.nodeType !== 1) return String(n.nodeType);
    const cls = (n.getAttribute('class') || '').trim();
    let k = `${n.localName}#${n.id}.${n.localName === 'main' ? cls : cls.split(/\s+/)[0]}`;
    for (const m of MARKS) { const v = n.getAttribute(m); if (v !== null) k += `|${m}=${v}`; }
    if (n.localName === 'img' || n.localName === 'image') k += `|${n.getAttribute('src') || n.getAttribute('href')}`;
    return k;
  }
  const newKey = (n) => { let k = keys.get(n); if (k === undefined) keys.set(n, k = keyOf(n)); return k; };

  function attributes(live, next) {
    for (const a of [...live.attributes]) if (!next.hasAttribute(a.name) && !(a.name === 'open' && live.localName === 'details')) live.removeAttribute(a.name); // a fold stays as the person left it
    for (const a of next.attributes) if (live.getAttribute(a.name) !== a.value) live.setAttribute(a.name, a.value);
  }
  /** What a field holds is not in its attributes: a field starts as the HTML says, as a new one would. Not the one being typed in. */
  function field(live, next) {
    if (live === document.activeElement) return;
    if (live.localName === 'input') {
      if (live.type === 'checkbox' || live.type === 'radio') { if (live.checked !== next.checked) live.checked = next.checked; } else if (live.type !== 'file' && live.value !== next.value) live.value = next.value;
    } else if ((live.localName === 'textarea' || live.localName === 'select') && live.value !== next.value) live.value = next.value;
  }

  function children(live, next) {
    let at = live.firstChild;
    const wanted = new Map(); // how many of each kind are still to come
    for (let n = next.firstChild; n; n = n.nextSibling) wanted.set(newKey(n), (wanted.get(newKey(n)) || 0) + 1);
    for (let n = next.firstChild, after; n; n = after) {
      after = n.nextSibling;
      const key = newKey(n);
      let found = null;
      while (at) { // what the new version has no place for goes
        const k = keyOf(at);
        if (k === key) { found = at; break; }
        if (wanted.get(k) > 0) break;
        const gone = at; at = at.nextSibling; gone.remove();
      }
      if (!found) for (let x = at; x; x = x.nextSibling) if (keyOf(x) === key) { found = x; break; }
      wanted.set(key, wanted.get(key) - 1);
      if (!found) { live.insertBefore(n, at); continue; }
      if (found === at) at = at.nextSibling; else live.insertBefore(found, at);
      node(found, n);
    }
    while (at) { const gone = at; at = at.nextSibling; gone.remove(); }
  }
  function node(live, next) {
    if (live.nodeType !== 1) { if (live.nodeValue !== next.nodeValue) live.nodeValue = next.nodeValue; return; }
    if (!live.isEqualNode(next)) { attributes(live, next); children(live, next); }
    else if (!live.querySelector('input, select, textarea') && !/^(input|select|textarea)$/.test(live.localName)) return;
    else children(live, next);
    field(live, next);
  }

  window.TvPatch = function TvPatch(el, html) {
    const t = document.createElement('template');
    t.innerHTML = html;
    children(el, document.importNode(t.content, true));
  };
  /** The same for the element itself, like `el.outerHTML = html` with one element in it. */
  window.TvPatch.self = (el, html) => {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    const next = document.importNode(t.content, true).firstElementChild;
    if (keyOf(el) === keyOf(next)) node(el, next); else el.replaceWith(next);
  };
})();
