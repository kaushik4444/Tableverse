'use strict';
/**
 * The app's line icons: one 24 x 24 set, 1.9 px round strokes in the current text colour (class "ico", tv.css).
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
  window.TvIcons = { svg, names: () => Object.keys(P) };
})();
