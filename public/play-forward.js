// Sends a person who opened a game's invite link (/play/<game>#CODE) on to the app with the same fragment.
// Preview bots do not run scripts, so they keep the game's own card. Loaded from the page as a script file: the site's CSP blocks inline scripts.
(function () {
  var hash = location.hash || '';
  var target = '/' + hash;
  var button = document.querySelector('a.button');
  if (button) button.setAttribute('href', target);
  location.replace(target);
})();
