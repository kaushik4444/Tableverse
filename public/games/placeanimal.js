/* Name Place Animal Thing: a wooden letter, a sheet of paper with four lines to write on, a big stop button, and then everybody's answers side
 * by side. The sheet is never taken out of the page while somebody writes (pt.drawAround). Styles in placeanimal.css. */
(() => {
  'use strict';
  const { esc } = window.CardTable, pt = window.CardTable.pt;
  const ui = { ctx: null, v: null, table: '', seq: null, tab: 0, tabKey: '', sent: '', timer: null, dirty: false, clock: null, graceAt: 0, keep: null };
  const nameOf = (v, i) => window.CardTable.playerName(v, i);
  const FAULT = { blank: 'empty', letter: 'wrong letter', out: 'not approved' };
  const open = (v) => v.phase === 'write' || v.phase === 'grace';
  const gameKey = (v) => `${ui.table}_${v.key || ''}`; // one game at one table: a rematch is another one
  const store = (v) => `tv_pa_${gameKey(v)}_${v.round}`; // what is being written survives a reload, even with no connection
  /** What was written in earlier games is no longer needed. */
  const forgetOthers = (v) => { try { for (const k of Object.keys(sessionStorage)) if (k.startsWith('tv_pa_') && !k.startsWith(`tv_pa_${gameKey(v)}_`)) sessionStorage.removeItem(k); } catch { /* no storage */ } };
  /** A round nobody may write in yet: somebody still has to press Ready. The letter stays hidden, so everybody starts at the same moment. */
  const early = (v) => v.phase === 'write' && !!(ui.ctx && ui.ctx.gate);
  const saved = (v) => { try { const a = JSON.parse(sessionStorage.getItem(store(v)) || 'null'); return Array.isArray(a) && a.length === v.boxes.length ? a.map(String) : null; } catch { return null; } };
  const keep = (v, list) => { try { sessionStorage.setItem(store(v), JSON.stringify(list)); } catch { /* the server has a copy too */ } };
  /** The same rule as the server's: the first letter, without "the", "a" or "an". */
  const fits = (text, letter) => { const t = text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/^(?:the|an|a)\s+(?=\S)/, '').replace(/[^\p{L}\p{N}]/gu, ''); return t.length > 1 && t[0].toUpperCase() === letter; };

  // ---------------------------------------------------------------- writing
  const inputs = () => [...document.querySelectorAll('.pa-paper .pa-in')];
  const written = () => inputs().map((i) => i.value);

  function paperHTML(v) {
    const mine = saved(v) || v.mine || v.boxes.map(() => '');
    const wait = early(v), stopped = wait || v.me < 0 || (v.phase === 'grace' && v.stopper === v.me);
    return `<form class="pa-paper" data-keep="${esc(gameKey(v))}.${v.round}.${stopped}" autocomplete="off">${v.boxes.map((b, i) => `<label class="pa-line"><span>${esc(b)}</span><span class="pa-field"><input class="pa-in" type="text" data-box="${i}" maxlength="${v.max}" value="${esc(v.me < 0 ? '' : mine[i])}" ${stopped ? 'disabled' : ''} placeholder="${v.me < 0 || wait ? '' : `${esc(v.letter)}…`}" autocomplete="off" autocapitalize="words" autocorrect="off" spellcheck="false" enterkeyhint="${i < v.boxes.length - 1 ? 'next' : 'done'}"><i class="pa-ok" aria-hidden="true"></i></span></label>`).join('')}</form>`;
  }

  /** The button under the sheet: stop when all four fit the letter, otherwise a quiet way to say "I have no more". */
  function stopHTML(v) {
    if (v.me < 0) return '';
    if (early(v)) return '<div class="pa-stop"><button type="button" class="btn ghost" disabled>That is all I have</button></div>'; // the row is there already, so nothing moves when the table opens
    if (v.phase === 'grace') return `<div class="pa-stop"><p class="pa-hurry">${v.stopper === v.me ? 'You called stop!' : `${esc(v.players[v.stopper].name)} called stop!`} <b class="pa-secs">${Math.ceil(v.graceMs / 1000)}</b></p></div>`;
    const now = document.querySelector('.pa-paper') ? written() : saved(v) || v.mine || [];
    const full = now.length > 0 && now.every((t) => fits(t, v.letter)), done = v.players[v.me].done;
    return `<div class="pa-stop">${full ? '<button type="button" class="btn pa-big" data-pa="finish">Stop!</button>' : `<button type="button" class="btn ghost" data-pa="finish" ${done ? 'disabled' : ''}>${done ? 'Waiting for the others' : 'That is all I have'}</button>`}</div>`;
  }

  function playersHTML(v) {
    const boxes = v.boxes.length;
    return `<ul class="pa-people" data-n="${v.players.length}">${v.players.map((p, i) => `<li class="${p.done || v.stopper === i ? 'done' : ''} ${i === v.me ? 'me' : ''}" data-pid="${esc(p.id)}" data-act="playerCard" role="button" tabindex="0" aria-label="${esc(p.name)}: ${p.filled} of ${boxes} filled${p.done ? ', done' : ''}, ${p.total} points. Open player card">
      <span class="pa-face">${pt.faceHTML(ui.ctx.room, p)}</span><span class="pa-who"><b>${i === v.me ? 'You' : esc(p.name)}</b><span class="pa-pips" aria-hidden="true">${open(v) ? Array.from({ length: boxes }, (_, k) => `<i class="${k < p.filled ? 'on' : ''}"></i>`).join('') : ''}</span></span><strong>${p.total}</strong></li>`).join('')}</ul>`;
  }

  // ---------------------------------------------------------------- looking at the answers
  function answerHTML(v, s, b) {
    const a = v.sheet[s][b], p = v.players[s];
    // a word from the list counts already; any other word is approved by tapping it
    const can = v.phase === 'check' && v.me >= 0 && s !== v.me && !a.known && (!a.fault || a.fault === 'out');
    const scored = a.points !== undefined;
    const cls = ['pa-a', a.fault ? 'bad ' + a.fault : '', a.mine ? 'mine' : '', a.known && !a.fault ? 'known' : '', s === v.me ? 'me' : ''].filter(Boolean).join(' ');
    const text = a.fault === 'blank' ? '<em>nothing</em>' : esc(a.text);
    const note = scored ? `<span class="pa-pts p${a.points}">${a.points ? `+${a.points}` : '0'}</span>` : !a.known && a.votes ? `<span class="pa-votes">${a.votes}/${v.needed}</span>` : a.fault === 'letter' ? '<span class="pa-votes">0</span>' : '';
    const say = `${s === v.me ? 'You' : p.name}: ${a.fault === 'blank' ? 'nothing' : a.text}${a.fault ? `, ${FAULT[a.fault]}` : a.known ? ', on the list' : ''}${!a.known && a.fault !== 'blank' && a.fault !== 'letter' ? `, ${a.votes} of ${v.needed} approvals${a.by && a.by.length ? `, from ${a.by.map((i) => (i === v.me ? 'you' : v.players[i].name)).join(', ')}` : ''}` : ''}${scored ? `, ${a.points} points` : ''}`;
    // who approved it, by name: "You, Ben"
    const voters = a.known || !a.by ? [] : a.by.map((i) => (i === v.me ? 'You' : v.players[i].name));
    const by = voters.length ? `<span class="pa-by"><span class="pa-byfaces" aria-hidden="true">${a.by.slice(0, 4).map((i) => pt.faceHTML(ui.ctx.room, v.players[i])).join('')}</span><span>${esc(voters.join(', '))}</span></span>` : '';
    const inner = `<span class="pa-text ${a.text.length > 13 ? 'long' : ''}">${text}</span><small>${s === v.me ? 'You' : esc(p.name)}${a.fault && a.fault !== 'blank' ? ` · ${a.fault === 'out' && !scored ? (can ? 'tap to approve' : 'needs approval') : FAULT[a.fault]}` : a.mine ? ' · you approve it' : a.known ? ' · on the list' : ''}</small>${by}${note}`;
    return can ? `<button type="button" class="${cls}" data-approve="${s}.${b}" aria-pressed="${a.mine}" aria-label="${esc(say)}. ${a.mine ? 'Take your approval back' : 'Approve it'}">${inner}</button>` : `<div class="${cls}" role="group" aria-label="${esc(say)}">${inner}</div>`;
  }

  function scoresHTML(v) {
    const order = v.players.map((p, i) => ({ p, i })).sort((a, b) => b.p.total - a.p.total);
    const place = (p) => 1 + v.players.filter((q) => q.total > p.total).length;
    return `<ol class="pa-scores">${order.map(({ p, i }) => `<li class="${i === v.me ? 'me' : ''}"><i>${place(p)}</i><span class="pa-face">${pt.faceHTML(ui.ctx.room, p)}</span><b>${i === v.me ? 'You' : esc(p.name)}</b><span class="pa-gain">+${p.gain}</span><strong>${p.total}</strong></li>`).join('')}</ol>`;
  }

  /** One box at a time on a phone (tabs), all four beside each other on a big screen. After the count the first tab is the scores. */
  function answersHTML(v) {
    const scored = v.phase !== 'check';
    const tabs = scored ? ['Scores', ...v.boxes] : v.boxes;
    const last = ui.tab >= tabs.length - 1;
    const col = (b) => `<section class="pa-col ${tabs[ui.tab] === v.boxes[b] ? 'show' : ''}" aria-label="${esc(v.boxes[b])}"><h3>${esc(v.boxes[b])}</h3><div class="pa-list" data-n="${v.players.length}">${v.players.map((_, s) => answerHTML(v, s, b)).join('')}</div></section>`;
    const done = v.me >= 0 && v.players[v.me].done;
    const foot = scored ? (v.phase === 'roundEnd' ? window.CardTable.readyBox(ui.ctx, { title: 'Next letter?' }) : '')
      : v.me < 0 ? '' : `<div class="pa-foot">${last || done ? '' : `<button type="button" class="btn ghost pa-next" data-pa="next">Next: ${esc(tabs[ui.tab + 1])}</button>`}<button type="button" class="btn ${last ? '' : 'pa-wide'}" data-pa="done" ${done ? 'disabled' : ''}>${done ? 'Waiting for the others' : 'All checked'}</button></div>`;
    return `<div class="pa-answers ${scored ? 'scored' : ''}"><div class="pa-tabs" data-keep-open role="group" aria-label="Boxes">${tabs.map((t, i) => `<button type="button" class="${i === ui.tab ? 'on' : ''}" data-tab="${i}" aria-pressed="${i === ui.tab}">${esc(t)}</button>`).join('')}</div>
      <div class="pa-cols">${scored ? `<section class="pa-col pa-scorecol ${ui.tab === 0 ? 'show' : ''}" aria-label="Scores">${scoresHTML(v)}</section>` : ''}${v.boxes.map((_, b) => col(b)).join('')}</div>${foot}</div>`;
  }

  function guidance(v) {
    const L = v.letter;
    if (early(v)) return v.me < 0 ? 'The letter comes when everybody is ready' : 'Four words that begin with …'; // as long as the line that follows it
    if (v.phase === 'write') return v.me < 0 ? `Everybody is writing words with ${L}` : v.players[v.me].done ? 'You can still change your words until the round closes' : `Four words that begin with ${L}`;
    if (v.phase === 'grace') return v.stopper === v.me ? 'The others get a few seconds more' : 'Quick, the last seconds!';
    if (v.phase === 'check') return v.me < 0 ? 'The table is checking the answers' : v.players[v.me].done ? `Waiting for ${v.players.filter((p) => !p.done).map((p) => esc(p.name)).join(', ')}. You can still change your votes`
      : !v.sheet.some((row, s) => s !== v.me && row.some((a) => !a.known && a.fault !== 'blank' && a.fault !== 'letter')) ? 'Nothing to vote on. Have a look, then press All checked' : `Tap an answer you approve. ${v.needed === 1 ? 'One approval counts it' : `${v.needed} approvals count it`}. Words from the list count already`;
    if (v.phase === 'roundEnd') return v.me < 0 ? `Round ${v.round} is counted` : `You scored ${v.players[v.me].gain} with ${L}`;
    return v.winners.includes(v.me) ? 'You won!' : `${v.winners.map((i) => esc(v.players[i].name)).join(' and ')} won`;
  }

  function overlayHTML(v) {
    if (v.phase !== 'gameOver') return '';
    const title = v.winners.includes(v.me) ? (v.winners.length > 1 ? 'You share the win!' : 'You won!') : `${v.winners.map((i) => esc(v.players[i].name)).join(' and ')} ${v.winners.length > 1 ? 'win' : 'wins'}`;
    return `<div class="overlay"><div class="sheet"><h2>${title}</h2>${scoresHTML(v)}
      <div class="row" style="margin-top:12px">${ui.ctx.isHost ? '<button class="btn" data-pa="again">Play again</button>' : '<span class="hint">Waiting for the host to start another game</span>'}<button class="btn ghost" data-pa="leave">Leave table</button></div></div></div>`;
  }

  // ---------------------------------------------------------------- sending what is written
  function send() {
    clearTimeout(ui.timer); ui.timer = null;
    const v = ui.v, boxes = inputs();
    if (!v || !open(v) || v.me < 0 || !boxes.length || boxes[0].disabled) return;
    const answers = written(), key = gameKey(v) + v.round + JSON.stringify(answers);
    if (key === ui.sent) return;
    ui.sent = key;
    ui.ctx.act({ type: 'draft', round: v.round, answers });
  }
  function later(ms) { if (!ui.timer) ui.timer = setTimeout(send, ms); }

  function markLines(v) {
    inputs().forEach((i) => {
      const t = i.value.trim(), line = i.closest('.pa-line');
      line.classList.toggle('good', fits(t, v.letter)); line.classList.toggle('off', t.length > 1 && !fits(t, v.letter));
    });
  }

  function react(v) {
    const code = ui.ctx.room ? ui.ctx.room.code : '';
    if (ui.table !== code) { ui.table = code; ui.seq = null; ui.sent = ''; }
    if (ui.game !== gameKey(v)) { ui.game = gameKey(v); ui.seq = null; ui.sent = ''; clearTimeout(ui.timer); ui.timer = null; forgetOthers(v); }
    const waited = ui.waited; ui.waited = early(v);
    const e = v.event, snd = window.CardTable.sound;
    ui.fresh = Boolean(waited && !ui.waited); // everybody is ready: the letter drops onto the table
    if (ui.fresh && snd) snd.play('land');
    if (ui.seq === null) { ui.seq = e ? e.seq : 0; return; }
    if (!e || e.seq === ui.seq) return;
    ui.seq = e.seq;
    ui.fresh = ui.fresh || (e.type === 'letter' && !ui.waited);
    if (!snd) return;
    if (e.type === 'over') snd.play(v.me < 0 || v.winners.includes(v.me) ? 'win' : 'lose');
    else snd.play({ letter: 'land', stop: 'notify', check: 'collect', scores: 'round' }[e.type] || 'place');
  }

  function countdown() {
    clearInterval(ui.clock); ui.clock = null;
    const v = ui.v;
    if (!v || v.phase !== 'grace') return;
    ui.clock = setInterval(() => {
      const el = document.querySelector('.pa-secs');
      if (!el || !ui.v || ui.v.phase !== 'grace') { clearInterval(ui.clock); ui.clock = null; return; }
      el.textContent = Math.max(0, Math.ceil((ui.graceAt - Date.now()) / 1000));
    }, 200);
  }

  function render(root, v, ctx) {
    ui.ctx = ctx; react(v);
    const before = ui.v; ui.v = v;
    if (v.phase === 'grace') ui.graceAt = Date.now() + v.graceMs;
    const tabKey = `${gameKey(v)}.${v.round}.${v.phase === 'check'}`;
    if (ui.tabKey !== tabKey) { ui.tabKey = tabKey; ui.tab = 0; }
    const active = root.contains(document.activeElement) ? document.activeElement : null;
    const focus = active ? (active.dataset.approve ? `[data-approve="${active.dataset.approve}"]` : active.dataset.tab ? `[data-tab="${active.dataset.tab}"]` : active.dataset.pa ? `[data-pa="${active.dataset.pa}"]` : null) : null;
    pt.drawAround(root, `<div class="wz pa ${early(v) ? 'pa-early' : ''}" data-game="placeanimal" data-phase="${v.phase}">
      <div class="wz-top"><div class="wz-round"><b>Round ${v.round}</b><span class="label"> of ${v.rounds}</span></div>
        ${window.CardTable.toolbarSeed('<button class="btn ghost small" data-pa="rules">Rules</button>', 'pa')}</div>
      <div class="pa-head"><span class="pa-letter ${ui.fresh ? 'fresh' : ''}" role="img" aria-label="${early(v) ? 'The letter is still hidden' : `The letter is ${esc(v.letter)}`}">${early(v) ? '?' : esc(v.letter)}</span><div class="wz-status ${v.myTurn ? 'mine' : ''}"><span>${guidance(v)}</span></div></div>
      ${open(v) ? `<div class="pa-desk">${paperHTML(v)}${stopHTML(v)}</div>${playersHTML(v)}` : answersHTML(v)}
      ${overlayHTML(v)}</div>`, '.pa-paper');
    if (open(v)) markLines(v);
    if (focus) { const el = root.querySelector(focus); if (el && !el.disabled) el.focus({ preventScroll: true }); }
    root.onclick = onClick; root.oninput = onInput; root.onkeydown = onKey; root.onsubmit = (e) => { if (e.target.closest('.pa-paper')) e.preventDefault(); };
    // a press on the button keeps the cursor in the box: the compact layout for typing must not jump away under the finger
    root.onmousedown = (e) => { if (e.target.closest('.pa-stop button')) e.preventDefault(); };
    // the last words must reach the server before the round closes; after a lost connection the sheet is sent again
    if (before && before.phase === 'write' && v.phase === 'grace') send();
    if (open(v) && !early(v) && v.me >= 0 && v.mine && inputs().length && JSON.stringify(written()) !== JSON.stringify(v.mine)) { if (!ui.timer) ui.sent = ''; later(v.phase === 'grace' ? 150 : 900); }
    countdown();
  }

  function onInput(e) {
    const box = e.target.closest('.pa-in'), v = ui.v;
    if (!box || !v || !open(v)) return;
    keep(v, written()); markLines(v);
    const stop = document.querySelector('.pa-stop');
    if (stop && v.phase === 'write') { const html = stopHTML(v); const t = document.createElement('template'); t.innerHTML = html; if (t.content.firstChild.innerHTML !== stop.innerHTML) stop.innerHTML = t.content.firstChild.innerHTML; }
    later(v.phase === 'grace' ? 150 : 700);
  }

  /** Enter goes to the next empty line; it never calls stop by accident. */
  function onKey(e) {
    const box = e.target.closest('.pa-in');
    if (!box || e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    const all = inputs(), at = all.indexOf(box);
    const next = all.slice(at + 1).concat(all.slice(0, at)).find((i) => !i.value.trim());
    if (next) next.focus(); else { box.blur(); const b = document.querySelector('.pa-big'); if (b) b.focus({ preventScroll: true }); }
  }

  function onClick(e) {
    const ctx = ui.ctx, v = ui.v;
    const approve = e.target.closest('[data-approve]');
    if (approve) { const [seat, box] = approve.dataset.approve.split('.').map(Number); ctx.act({ type: 'approve', seat, box }); return; }
    const tab = e.target.closest('[data-tab]');
    if (tab) { ui.tab = Number(tab.dataset.tab); ctx.rerender(); return; }
    const el = e.target.closest('[data-pa]');
    if (!el || el.disabled) return;
    switch (el.dataset.pa) {
      case 'finish': { clearTimeout(ui.timer); ui.timer = null; const answers = written(); ui.sent = gameKey(v) + v.round + JSON.stringify(answers); ctx.act({ type: 'finish', round: v.round, answers }); break; }
      case 'next': ui.tab++; ctx.rerender(); break;
      case 'done': ctx.act({ type: 'done' }); break;
      case 'rules': ctx.showRules(); break;
      case 'again': ctx.rematch(); break;
      case 'leave': ctx.leave(); break;
    }
  }

  window.CardTable.register('placeanimal', { render });
})();
