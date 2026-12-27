/* The Mystic Tricks deck: a dark card for each of four peoples, with a turned figure lit from behind.
 *   R Humans  a shield      Y Dwarves  a hammer      G Elves  a leaf      B Giants  a mountain
 * The figure grows grander with the number (1-5, 6-10, 11-13), and the emblem under the number means colour is never the only cue.
 * The Mystic and the Fool have pictures of their own. The back is the one the player chose.
 */
(() => {
  'use strict';

  const SUITS = {
    R: { name: 'Humans', one: 'Human' },
    Y: { name: 'Dwarves', one: 'Dwarf' },
    G: { name: 'Elves', one: 'Elf' },
    B: { name: 'Giants', one: 'Giant' },
  };

  const SPRITE = `
<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false">
  <symbol id="wz-R" viewBox="0 0 100 100"><path fill="currentColor" d="M50 6c12 8 25 11 40 11v29c0 24-16 40-40 50C26 86 10 70 10 46V17c15 0 28-3 40-11z"/><path fill="#fff" opacity=".9" d="M44 24h12v18h16v12H56v24H44V54H28V42h16z"/></symbol>
  <symbol id="wz-Y" viewBox="0 0 100 100"><path fill="currentColor" d="M14 14h58c10 0 16 8 18 18-6-4-12-5-18-5v13H60v52a4 4 0 0 1-4 4H44a4 4 0 0 1-4-4V40H14a4 4 0 0 1-4-4V18a4 4 0 0 1 4-4z"/></symbol>
  <symbol id="wz-G" viewBox="0 0 100 100"><path fill="currentColor" d="M88 8c4 46-10 74-46 74-6 0-11-1-16-3L14 94 5 86l13-14C10 34 38 10 88 8z"/><path fill="none" stroke="#fff" opacity=".9" stroke-width="6" stroke-linecap="round" d="M28 68 66 30M40 56V40M52 45l17 1"/></symbol>
  <symbol id="wz-B" viewBox="0 0 100 100"><path fill="currentColor" d="M38 16c2-4 8-4 10 0l12 24 6-9c2-3 7-3 9 0l22 48c2 5-1 9-6 9H9c-5 0-8-4-6-9z"/><path fill="#fff" opacity=".92" d="m43 21 13 26-8-4-6 7-6-7-7 5z"/></symbol>
  <symbol id="wz-wizard" viewBox="0 0 100 100"><path fill="#7a4fcf" d="M60 4c4 10 14 14 24 12-8 6-12 12-10 22l8 34H20z"/><path fill="#5a35a8" d="M4 78c0-9 20-15 46-15s46 6 46 15-20 16-46 16S4 87 4 78z"/><path fill="#7a4fcf" d="M20 72c4-6 58-6 62 0-6 9-56 9-62 0z"/><path fill="#f9c846" d="m50 30 5 10 11 2-8 8 2 11-10-5-10 5 2-11-8-8 11-2z"/></symbol>
  <symbol id="wz-jester" viewBox="0 0 100 100"><path fill="#e23a1e" d="M50 70C46 40 34 22 14 26c-6 2-8 8-6 14 8-4 14 2 14 34z"/><path fill="#0f8a5a" d="M50 70c4-30 16-48 36-44 6 2 8 8 6 14-8-4-14 2-14 34z"/><path fill="#1d4ed8" d="M34 74c2-30 6-48 16-60 10 12 14 30 16 60z"/><rect x="18" y="72" width="64" height="16" rx="8" fill="#16182b"/><g fill="#f9c846"><circle cx="9" cy="42" r="8"/><circle cx="91" cy="42" r="8"/><circle cx="50" cy="13" r="8"/></g></symbol>
</svg>`;

  if (!document.getElementById('wz-sprite')) {
    const holder = document.createElement('div');
    holder.id = 'wz-sprite';
    holder.innerHTML = SPRITE;
    document.body.prepend(holder);
  }

  const use = (id, cls) => `<svg class="${cls}" viewBox="0 0 100 100" aria-hidden="true"><use href="#${id}"/></svg>`;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /** corners: the number and its emblem; Z (Mystic) and N (Fool) are the letters used at the table for the two special cards */
  function cardHTML(c, { tag = 'div', cls = '', attrs = '' } = {}) {
    if (c.type === 'back') return `<${tag} class="card wc back ${cls}" aria-label="Hidden card" ${attrs}></${tag}>`;
    const special = c.type === 'wizard' ? ['Mystic', 'Z'] : c.type === 'jester' ? ['Fool', 'N'] : null;
    const name = special ? special[0] : `${SUITS[c.suit].one} ${c.rank}`;
    const corner = (at) => `<span class="wc-rk ${at}">${special ? special[1] : c.rank}${special ? '' : use('wz-' + c.suit, 'em')}</span>`;
    return `<${tag} class="card wc ${special ? c.type : 'suit-' + c.suit} ${cls}" aria-label="${esc(name)}" ${attrs}><img class="wc-art" src="/cards/mystic/${special ? c.type : c.suit + (c.rank > 10 ? 3 : c.rank > 5 ? 2 : 1)}.webp" alt="" draggable="false" decoding="async">${corner('tl')}<span class="wc-banner">${esc(special ? special[0] : SUITS[c.suit].name)}</span></${tag}>`;
  }

  const suitIcon = (s, cls = 'sico') => use('wz-' + s, cls);

  window.WizardCards = { SUITS, cardHTML, suitIcon };
})();
