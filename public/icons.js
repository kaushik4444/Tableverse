'use strict';
/**
 * The app's line icons: one 24 x 24 set, 1.9 px round strokes in the current text colour (class "ico", onebox.css).
 * The chrome uses these instead of emoji, so menus, toolbars and the top bar read as one product on every platform.
 * Icons are decoration: the control that holds one always carries its own text or aria-label.
 *   window.TvIcons.svg('chat')            -> '<svg class="ico" ...>'
 *   window.TvIcons.svg('chat', 'ico lg')  -> with other classes
 */
(function () {
  const P = {
    home: '<path d="M3.5 10.5 12 3.8l8.5 6.7"/><path d="M5.5 9.2V20h13V9.2"/><path d="M10 20v-5.5h4V20"/>',
    games: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.8"/>',
    friends: '<circle cx="9" cy="8.5" r="3.5"/><path d="M2.8 20c.4-3.6 3-5.8 6.2-5.8s5.8 2.2 6.2 5.8"/><path d="M15.5 5.3a3.3 3.3 0 0 1 0 6.4"/><path d="M17.4 14.6c2.2.6 3.6 2.6 3.8 5.4"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c.6-4 3.6-6.5 7.5-6.5s6.9 2.5 7.5 6.5"/>',
    trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H4.5c0 3 1.5 4.6 3.8 4.9M16 6h3.5c0 3-1.5 4.6-3.8 4.9"/><path d="M12 13v3.5M8.5 20h7M9.5 20c0-2 1-3.5 2.5-3.5s2.5 1.5 2.5 3.5"/>',
    bag: '<path d="M5 8h14l-1 12H6z"/><path d="M9 10V7a3 3 0 0 1 6 0v3"/>',
    chat: '<path d="M4 5.5h16v10H10l-4.5 3.8V15.5H4z"/>',
    globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.6 2.6 14.4 0 17M12 3.5c-2.6 2.6-2.6 14.4 0 17"/>',
    bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2H4.5z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/>',
    smile: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 14.2c.9 1.3 2.1 2 3.5 2s2.6-.7 3.5-2"/><path d="M9 9.6v.6M15 9.6v.6"/>',
    more: '<path d="M5.5 12h.01M12 12h.01M18.5 12h.01" stroke-width="3"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    caret: '<path d="m7 10 5 5 5-5"/>',
    back: '<path d="M15 5.5 8.5 12l6.5 6.5"/>',
    play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none"/>',
    book: '<path d="M4 5.5c2.8-.9 5.5-.6 8 1.2 2.5-1.8 5.2-2.1 8-1.2V19c-2.8-.9-5.5-.6-8 1.2-2.5-1.8-5.2-2.1-8-1.2z"/><path d="M12 6.7v13.5"/>',
    list: '<path d="M9 6.5h11M9 12h11M9 17.5h11"/><path d="M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01" stroke-width="2.6"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M21.2 12h-2.4M5.2 12H2.8M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7M18.5 18.5l-1.7-1.7M7.2 7.2 5.5 5.5"/>',
    sparkle: '<path d="M12 3.5c.6 4.4 2.1 5.9 6.5 6.5-4.4.6-5.9 2.1-6.5 6.5-.6-4.4-2.1-5.9-6.5-6.5 4.4-.6 5.9-2.1 6.5-6.5z"/><path d="M18.5 15.5c.2 1.6.9 2.3 2.5 2.5-1.6.2-2.3.9-2.5 2.5-.2-1.6-.9-2.3-2.5-2.5 1.6-.2 2.3-.9 2.5-2.5z"/>',
    history: '<path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.5"/><path d="M4 4.5v4h4"/><path d="M12 8v4.5l3 1.8"/>',
    feedback: '<path d="M4 5.5h16v10H10l-4.5 3.8V15.5H4z"/><path d="M8.5 10.5h7"/>',
    tools: '<path d="M14.5 6.5a4 4 0 0 0 5 5L12 19a2.1 2.1 0 0 1-3-3l7.5-7.5"/><path d="M4 4l4.5 4.5M3.5 7.5l4-4"/>',
    logout: '<path d="M14 4.5H6v15h8"/><path d="M10.5 12H20M16.5 8.5 20 12l-3.5 3.5"/>',
    lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
    target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r=".8" fill="currentColor"/>',
    share: '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/><path d="M5 13v6.5h14V13"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    users: '<circle cx="9" cy="8.5" r="3.5"/><path d="M2.8 20c.4-3.6 3-5.8 6.2-5.8s5.8 2.2 6.2 5.8"/><path d="M16 11.5h6M19 8.5v6"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
    flag: '<path d="M5.5 21V4.5"/><path d="M5.5 5h11l-2 4 2 4h-11"/>',
    coin: '<circle cx="12" cy="12" r="8.5"/><path d="M14.5 9.2c-.5-.9-1.4-1.4-2.5-1.4-1.5 0-2.6.8-2.6 2s1.2 1.7 2.6 2 2.6.8 2.6 2.1-1.1 2-2.6 2c-1.2 0-2.1-.5-2.6-1.4M12 6.3v1.5M12 16.2v1.5"/>',
    star: '<path d="m12 4 2.4 5 5.4.7-4 3.8 1 5.4L12 16.3 7.2 18.9l1-5.4-4-3.8 5.4-.7z"/>',
    wave: '<path d="M7.5 11V6.8a1.4 1.4 0 0 1 2.8 0V11M10.3 10V5.4a1.4 1.4 0 0 1 2.8 0V10M13.1 10V6.3a1.4 1.4 0 0 1 2.8 0v6"/><path d="M15.9 9.5a1.4 1.4 0 0 1 2.8 0V14a6.5 6.5 0 0 1-6.5 6.5c-2.4 0-3.9-1-5.3-3l-2.4-3.6a1.4 1.4 0 0 1 2.2-1.7l.8 1V8.5"/>',
    crown: '<path d="M4 8.5 8 12l4-6 4 6 4-3.5-1.5 10h-13z"/>',
    shuffle: '<path d="M3.5 7h3c4 0 6 10 10 10h4M17.5 14l3 3-3 3"/><path d="M3.5 17h3c1.5 0 2.7-1.4 3.8-3.2M13.7 10.2C14.8 8.4 16 7 17.5 7h3M17.5 4l3 3-3 3"/>',
    swap: '<path d="M7 4.5 3.5 8 7 11.5M3.5 8h13M17 12.5l3.5 3.5-3.5 3.5M20.5 16h-13"/>',
  };
  function svg(name, cls) {
    const body = Object.hasOwn(P, name) ? P[name] : '';
    return `<svg class="${cls || 'ico'}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>`;
  }
  /* Glyphs inside a game: solid shapes in the current text colour, or one of the rendered pieces. Decoration only. */
  const PIECE = { coin: 'coin', trophy: 'trophy', die: 'die5', star: 'turn', robber: 'chess-bp', bingo: 'bingo', gofish: 'gofish', sudoku: 'sudoku', bowling: 'bowling' };
  const SOLID = {
    crown: '<path d="M3 8l5 3.6L12 5l4 6.600 5-3.600-1.600 11H4.600z"/>',
    heart: '<path d="M12 20.500C5.500 16 3 12.700 3 9.200A4.700 4.700 0 0 1 12 7a4.700 4.700 0 0 1 9 2.200c0 3.500-2.500 6.800-9 11.300z"/>',
    book: '<path d="M4 4.500h7v15H5.500A1.500 1.500 0 0 1 4 18zM13 4.500h7V18a1.500 1.500 0 0 1-1.500 1.500H13z"/>',
    lamp: '<path d="M9 3h6v2h1.500l1.500 4v8l-1.500 4h-9L6 17V9l1.500-4H9zm-.500 7v6h7v-6z"/>',
    pick: '<path d="M3 9.500C7 4.500 14 3 20.500 6c-3.500-.200-6 .300-8 1.300l1.700 1.700L6 21l-3-3 8.200-8.300L10 8.500c-2.500.200-4.700.500-7 1z"/>',
    cart: '<path d="M2 7h20l-2.500 9h-15z"/><circle cx="8" cy="19" r="2.300"/><circle cx="16" cy="19" r="2.300"/>',
    wrench: '<path d="M20.500 6.500a5 5 0 0 1-6.700 5.800L7 19.200a2.300 2.300 0 0 1-3.300-3.300l6.900-6.800a5 5 0 0 1 5.900-6.600l-3 3 .600 2.400 2.400.600z"/>',
    scope: '<path d="M3 13.500 13.500 8l2 4L5 17.500zM14.500 6.500l3.500-2 3 6-3.500 2zM10 16l2-1 3 6h-2.300zM9.500 16.500 7 21h2.300l1.500-3z"/>',
    blast: '<path d="m12 2 2.200 5L19 4.500 17.500 9.500l4.500 2-4.500 2.200L19.500 19l-5-2-2.500 5-2.500-5-5 2 2-5.300L2 11.500l4.500-2L5 4.500 9.800 7z"/>',
    hole: '<path d="M2 14c0-4 4.500-7 10-7s10 3 10 7-4.500 6-10 6-10-2-10-6zm4.500.500c0 1.700 2.500 2.500 5.500 2.500s5.500-.800 5.500-2.500S15 11.500 12 11.500 6.500 12.800 6.500 14.500z"/>',
    rock: '<path d="m3 17 3-8 6-4 6 3 3.500 9-4 3H7z"/>',
    cross: '<path d="M6.500 3.500 12 9l5.500-5.500 3 3L15 12l5.500 5.500-3 3L12 15l-5.500 5.500-3-3L9 12 3.500 6.500z"/>',
    bomb: '<circle cx="10.500" cy="14" r="7.500"/><path d="m15 7 2-2.500c1-1 2.500-.500 3.500.500l-1.300 1.300c-.500-.500-1-.500-1.300-.100L16.500 8.500z"/>',
    flag: '<path d="M5 2.500h2.500V4H20l-3 5 3 5H7.500v7.500H5z"/>',
    arrow: '<path d="M3 9.500h9V4.500L21 12l-9 7.500v-5H3z"/>',
    skip: '<path d="M14 4l7 6-7 6v-4H8a3 3 0 0 0 0 6h3v3.500H8A6.500 6.500 0 0 1 8 8.500h6z"/>',
    lock: '<path d="M6.500 10V8a5.500 5.500 0 0 1 11 0v2H19v11H5V10zm3 0h5V8a2.500 2.500 0 0 0-5 0z"/>',
    fund: '<path d="M8 3h8l-2 4c4 2 6 5 6 8.500 0 4-3 6-8 6s-8-2-8-6C4 12 6 9 10 7z"/>',
    ask: '<path d="M7 8.500C7 5 9.300 3 12.200 3S17.500 5 17.500 8c0 3.800-3.800 4-3.800 7h-3.400c0-4.500 3.500-4.500 3.500-6.900 0-1-.700-1.700-1.700-1.700s-1.800.800-1.800 2.100zM10.200 17.500h3.600V21h-3.600z"/>',
    tax: '<path d="M5 2.500h14V21l-2.400-1.700L14.300 21 12 19.300 9.700 21l-2.300-1.700L5 21zm3 4v2h8v-2zm0 4.500v2h8v-2z"/>',
    cup: '<path d="M4 6h13v2h1.500a3.500 3.500 0 0 1 0 7H17a6 6 0 0 1-3 4H7a6 6 0 0 1-3-5zm13 4v3h1.300a1.500 1.500 0 0 0 0-3z"/>',
    guard: '<path d="M5 8.500 12 3l7 5.500-1 3H6zM7 13h10v3.500a5 5 0 0 1-10 0z"/>',
    anchor: '<path d="M10.500 8.700a3.200 3.200 0 1 1 3 0V11H17v2.500h-3.500v5c2.500-.400 4-2 4.500-4l3 .700C20 19.200 16.500 21.500 12 21.500S4 19.200 3 15.200l3-.700c.500 2 2 3.600 4.500 4v-5H7V11h3.500z"/>',
    bulb: '<path d="M12 2.500a7 7 0 0 1 4 12.700V17H8v-1.800a7 7 0 0 1 4-12.700zM8.500 18.500h7V20l-2 2h-3l-2-2z"/>',
    house: '<path d="M12 3.500 22 12h-3v8.500H5V12H2z"/>',
    hotel: '<path d="M4 3h16v18h-6v-4h-4v4H4zm3.500 3.500v2.500H10V6.500zm6.500 0v2.500h2.500V6.500zM7.500 11.500V14H10v-2.500zm6.500 0V14h2.500v-2.500z"/>',
    ticket: '<path d="M2.500 6h19v4a2 2 0 0 0 0 4v4h-19v-4a2 2 0 0 0 0-4z"/>',
    ladder: '<path d="M6 2h2.500v3.500h7V2H18v20h-2.500v-3.500h-7V22H6zm2.500 6v2.700h7V8zm0 5.200V16h7v-2.800z"/>',
    snake: '<path d="M8 3h7a5 5 0 0 1 0 10H9a2 2 0 0 0 0 4h11v3.500H9a5.500 5.500 0 0 1 0-11h6a1.500 1.500 0 0 0 0-3H8a2 2 0 0 1 0-3.500z"/>',
  };
  function g(name, cls) {
    if (Object.hasOwn(PIECE, name)) return `<img class="gi ${cls || ''}" src="/pieces/${PIECE[name]}.webp" alt="" draggable="false">`;
    return `<svg class="gi ${cls || ''}" viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd" aria-hidden="true" focusable="false">${Object.hasOwn(SOLID, name) ? SOLID[name] : ''}</svg>`;
  }
  window.TvIcons = { svg, g, names: () => Object.keys(P) };
})();
