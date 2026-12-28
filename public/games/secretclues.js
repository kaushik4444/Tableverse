/* Secret Clues: two teams, a tray of 25 words, and a key only the clue givers see. Guessers tap a word to mark it and confirm to turn it
 * over; the clue giver types one word and picks a number. Styles in secretclues.css. */
(() => {
  'use strict';
  const { esc } = window.CardTable, pt = window.CardTable.pt;
  const ui = { ctx: null, v: null, table: '', seq: null, pick: null, pickKey: '', count: 2, flip: null };
  const TEAM = ['Blue', 'Red'];
  const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1);
  // every owner has a shape as well as a colour: a disc, a triangle, a plain dash and a cross
  const SHAPES = [
    '<circle cx="10" cy="10" r="7"/>', '<path d="M10 2.5 18.5 17h-17z"/>', '<path d="M3 8.2h14v3.6H3z"/>',
    '<path d="M4.6 2.4 10 7.8l5.4-5.4 2.2 2.2L12.2 10l5.4 5.4-2.2 2.2L10 12.2l-5.4 5.4-2.2-2.2L7.8 10 2.4 4.6z"/>',
  ];
  const shape = (o) => `<svg class="sc-shape" viewBox="0 0 20 20" aria-hidden="true">${SHAPES[o]}</svg>`;
  const KEY_ICON = '<svg class="sc-keyico" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 7a5 5 0 1 0 4.6 7H15v3h3v-3h3v-4h-8.4A5 5 0 0 0 8 7zm0 3.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z"/></svg>';
  const nameOf = (v, i) => window.CardTable.playerName(v, i);
  const ownerText = (o) => (o === 3 ? 'the trap' : o === 2 ? 'nobody\'s word' : `${TEAM[o]} word`);

  // ---------------------------------------------------------------- pieces of the table
  function teamHTML(v, t) {
    const on = v.team === t && (v.phase === 'clue' || v.phase === 'guess');
    const need = Math.ceil(v.rounds / 2);
    const pips = v.rounds > 1 ? `<span class="sc-pips" role="img" aria-label="${v.wins[t]} of ${need} rounds won">${Array.from({ length: need }, (_, i) => `<i class="${i < v.wins[t] ? 'on' : ''}"></i>`).join('')}</span>` : '';
    return `<section class="sc-team t${t} ${on ? 'on' : ''} ${v.myTeam === t ? 'mine' : ''}" aria-label="${TEAM[t]} team, ${v.left[t]} words left">
      <header>${shape(t)}<b>${TEAM[t]}</b>${pips}<span class="sc-left"><strong>${v.left[t]}</strong><small>left</small></span></header>
      <ul>${v.players.map((p, i) => ({ p, i })).filter((x) => x.p.team === t).map(({ p, i }) => `<li class="${v.turn === i || (v.phase === 'guess' && on && !p.giver) ? 'now' : ''}" data-pid="${esc(p.id)}" data-act="playerCard" role="button" tabindex="0" aria-label="${esc(p.name)}${p.giver ? ', clue giver' : ''}: open player card"><span class="sc-face">${pt.faceHTML(ui.ctx.room, p)}</span><span class="sc-name">${i === v.me ? 'You' : esc(p.name)}</span>${p.giver ? `<span class="sc-giver" title="Clue giver">${KEY_ICON}</span>` : ''}</li>`).join('')}</ul></section>`;
  }

  function clueHTML(v) {
    if (v.clue) {
      const c = v.clue, left = c.n - c.guesses;
      const note = left > 0 ? `${left} to find` : 'one extra guess';
      return `<div class="sc-clue t${c.team}" role="status"><span class="sc-by">${c.by === v.me ? 'Your clue' : `${esc(v.players[c.by].name)} says`}</span><strong class="${c.w.length > 8 ? 'long' : ''}">${esc(c.w)}</strong><span class="sc-num" aria-label="for ${c.n} ${c.n === 1 ? 'word' : 'words'}">${c.n}</span><small>${note}</small></div>`;
    }
    return '';
  }

  function boardHTML(v) {
    const guess = v.myTurn && v.phase === 'guess';
    return `<div class="sc-board" role="group" aria-label="25 words">${v.cells.map((c, i) => {
      const marks = v.marks.filter((m) => m.list.includes(i));
      const known = c.o !== undefined;
      const cls = ['sc-w', c.up ? 'up' : '', known ? `k${c.o}` : '', !c.up && known ? 'key' : '', ui.pick === i ? 'pick' : '', marks.length ? 'marked' : '', ui.flip === i ? 'flip' : '', c.w.length > 6 ? 'l' + c.w.length : ''].filter(Boolean).join(' ');
      const say = `${cap(c.w)}${c.up ? `, turned over: ${ownerText(c.o)}` : known ? `, ${ownerText(c.o)}` : ''}${marks.length ? `, marked by ${marks.map((m) => (m.seat === v.me ? 'you' : v.players[m.seat].name)).join(', ')}` : ''}`;
      const inner = `<span class="sc-t">${esc(cap(c.w))}</span>${known ? shape(c.o) : ''}${marks.length ? `<span class="sc-marks" aria-hidden="true">${marks.map((m) => `<i class="${m.seat === v.me ? 'me' : ''}">${pt.faceHTML(ui.ctx.room, v.players[m.seat])}</i>`).join('')}</span>` : ''}`;
      return guess && !c.up ? `<button type="button" class="${cls}" data-word="${i}" aria-pressed="${ui.pick === i}" aria-label="${esc(say)}">${inner}</button>` : `<div class="${cls}" role="img" aria-label="${esc(say)}">${inner}</div>`;
    }).join('')}</div>`;
  }

  /** What this player can do now. The clue form keeps its place in the page while the table around it redraws (pt.drawAround). */
  function dockHTML(v) {
    if (v.phase === 'clue' && v.myTurn) {
      return `<div class="sc-dock"><form class="sc-form" data-keep="${esc(ui.table)}.${v.batch}" autocomplete="off">
        <input class="sc-input" type="text" maxlength="16" aria-label="Your clue, one word" placeholder="One-word clue" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="done">
        <span class="sc-step" role="group" aria-label="How many words it fits"><button type="button" data-sc="less" aria-label="One word fewer">−</button><output aria-live="polite">${ui.count}</output><button type="button" data-sc="more" aria-label="One word more">+</button></span>
        <button class="btn sc-give" type="submit">Give clue</button></form></div>`;
    }
    if (v.phase === 'guess' && v.myTurn) {
      const w = ui.pick !== null && !v.cells[ui.pick].up ? cap(v.cells[ui.pick].w) : null;
      return `<div class="sc-dock sc-choose"><button class="btn sc-turn" data-sc="turn" ${w ? '' : 'disabled'}>${w ? `Turn over ${esc(w)}` : 'Tap a word first'}</button><button class="btn ghost" data-sc="stop">Stop here</button></div>`;
    }
    if (v.phase === 'roundEnd') {
      return `<div class="sc-dock sc-result t${v.won}"><p><b>${TEAM[v.won]} wins the round.</b> ${v.why === 'trap' ? `${TEAM[1 - v.won]} turned over the trap.` : 'All their words are found.'}</p>${window.CardTable.readyBox(ui.ctx, { title: 'Next round?' })}</div>`;
    }
    return '';
  }

  function guidance(v) {
    if (v.phase === 'gameOver') return v.me < 0 ? `${TEAM[v.won]} wins the game` : v.won === v.myTeam ? 'Your team wins!' : `${TEAM[v.won]} wins the game`;
    if (v.phase === 'clue') {
      if (v.myTurn) return v.left[v.team] === 1 ? 'One word for your last word' : 'Find one word for several of yours';
      return `${nameOf(v, v.turn)} ${v.turn === v.me ? 'are' : 'is'} thinking of a clue for ${v.team === v.myTeam ? 'your team' : TEAM[v.team]}`;
    }
    if (v.myTurn) return ui.pick === null ? 'Tap a word that fits the clue' : 'Sure? Then turn it over';
    if (v.giver && v.team === v.myTeam) return 'Your team is guessing. Keep a straight face!';
    return v.team === v.myTeam ? 'Your team is guessing' : `${TEAM[v.team]} is guessing`;
  }

  function saidHTML(v) {
    if (!v.clues.length) return '';
    return `<ol class="sc-said" tabindex="0" aria-label="Clues so far">${v.clues.map((c) => `<li class="t${c.team}">${shape(c.team)}<b>${esc(c.w)}</b> ${c.n}<span class="sc-row">${c.row.map((o) => `<i class="k${o}">${shape(o)}</i>`).join('')}</span></li>`).join('')}</ol>`;
  }

  function overlayHTML(v) {
    if (v.phase !== 'gameOver') return '';
    const title = v.me < 0 ? `${TEAM[v.won]} wins` : v.won === v.myTeam ? 'You won!' : `${TEAM[v.won]} wins`;
    const side = v.players.filter((p) => p.team === v.won).map((p) => esc(p.name)).join(', ');
    return `<div class="overlay"><div class="sheet"><h2>${title}</h2><p>${v.why === 'trap' ? `${TEAM[1 - v.won]} turned over the trap. ` : ''}Blue ${v.wins[0]}, Red ${v.wins[1]}. Winners: ${side}.</p>
      <div class="row" style="margin-top:12px">${ui.ctx.isHost ? '<button class="btn" data-sc="again">Play again</button>' : '<span class="hint">Waiting for the host to start another game</span>'}<button class="btn ghost" data-sc="leave">Leave table</button></div></div></div>`;
  }

  // ---------------------------------------------------------------- sounds and the turning card, once per event
  function react(v) {
    const code = ui.ctx.room ? ui.ctx.room.code : '';
    if (ui.table !== code) { ui.table = code; ui.seq = null; ui.pick = null; }
    const e = v.event, snd = window.CardTable.sound;
    ui.flip = null;
    if (ui.seq === null) { ui.seq = e ? e.seq : 0; return; }
    if (!e || e.seq === ui.seq) return;
    ui.seq = e.seq;
    if (e.type === 'reveal') ui.flip = e.i;
    if (!snd) return;
    if (e.type === 'clue') snd.play('notify');
    else if (e.type === 'pass') snd.play('place');
    else if (e.type === 'reveal') {
      snd.play(e.owner === e.team ? 'land' : 'place');
      if (v.phase === 'roundEnd') setTimeout(() => snd.play('round'), 420);
      if (v.phase === 'gameOver') setTimeout(() => snd.play(v.me < 0 || v.won === v.myTeam ? 'win' : 'lose'), 420);
    }
  }

  function render(root, v, ctx) {
    ui.ctx = ctx; react(v); ui.v = v;
    const key = `${ui.table}.${v.round}.${v.team}`;
    if (ui.pickKey !== key || v.phase !== 'guess' || (ui.pick !== null && v.cells[ui.pick].up)) { ui.pickKey = key; ui.pick = null; }
    const active = root.contains(document.activeElement) ? document.activeElement : null;
    const focus = active ? (active.dataset.word !== undefined ? `[data-word="${active.dataset.word}"]` : active.dataset.sc && !active.closest('.sc-form') ? `[data-sc="${active.dataset.sc}"]` : null) : null;
    pt.drawAround(root, `<div class="wz sc" data-game="secretclues" data-phase="${v.phase}">
      <div class="wz-top"><div class="wz-round"><b>${v.rounds > 1 ? `Round ${v.round}` : 'Secret Clues'}</b></div>
        ${window.CardTable.toolbarSeed('<button class="btn ghost small" data-sc="rules">Rules</button>', 'sc')}</div>
      <div class="sc-teams">${teamHTML(v, 0)}${teamHTML(v, 1)}</div>
      ${clueHTML(v)}
      ${v.phase === 'roundEnd' ? dockHTML(v) : `<div class="wz-status ${v.myTurn ? 'mine' : ''}"><span>${guidance(v)}</span></div>`}
      ${boardHTML(v)}
      ${v.phase === 'roundEnd' ? '' : dockHTML(v)}
      ${saidHTML(v)}
      ${overlayHTML(v)}</div>`, '.sc-form');
    const said = root.querySelector('.sc-said'); if (said) said.scrollLeft = said.scrollWidth;
    if (focus) { const el = root.querySelector(focus) || root.querySelector('.sc-turn:enabled, .sc-w[data-word]'); if (el) el.focus({ preventScroll: true }); }
    root.onclick = onClick;
    root.onsubmit = onSubmit;
    // a press on the button keeps the cursor in the box: the compact layout for typing must not jump away under the finger
    root.onmousedown = (e) => { if (e.target.closest('.sc-form button')) e.preventDefault(); };
  }

  function onSubmit(e) {
    const form = e.target.closest('.sc-form');
    if (!form) return;
    e.preventDefault();
    const word = form.querySelector('.sc-input').value.trim().toLowerCase();
    if (!word) { form.querySelector('.sc-input').focus(); ui.ctx.toast('Type one word as your clue'); return; }
    ui.ctx.act({ type: 'clue', word, count: ui.count }); // the server checks it against the board; a refused clue stays in the box
  }

  function onClick(e) {
    const ctx = ui.ctx, v = ui.v;
    const word = e.target.closest('[data-word]');
    if (word && v.myTurn && v.phase === 'guess') {
      const i = Number(word.dataset.word), mine = v.marks.find((m) => m.seat === v.me);
      const marked = !!mine && mine.list.includes(i);
      ui.pick = ui.pick === i ? null : i;
      if (marked !== (ui.pick === i)) ctx.act({ type: 'mark', index: i }); // the last word tapped is the one to turn over; tapping it again takes the mark off
      ctx.rerender();
      return;
    }
    const el = e.target.closest('[data-sc]');
    if (!el || el.disabled) return;
    switch (el.dataset.sc) {
      case 'less': case 'more': {
        ui.count = Math.min(9, Math.max(1, ui.count + (el.dataset.sc === 'more' ? 1 : -1)));
        el.parentNode.querySelector('output').textContent = ui.count;
        break;
      }
      case 'turn': if (ui.pick !== null) { const index = ui.pick; ui.pick = null; ctx.act({ type: 'reveal', index }); } break;
      case 'stop': ctx.act({ type: 'endTurn' }); break;
      case 'rules': ctx.showRules(); break;
      case 'again': ctx.rematch(); break;
      case 'leave': ctx.leave(); break;
    }
  }

  window.CardTable.register('secretclues', { render });
})();
