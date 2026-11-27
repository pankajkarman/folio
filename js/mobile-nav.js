(() => {
  const sidebar = document.querySelector('aside');
  const toggle = document.querySelector('.nav-toggle');
  const nav = document.querySelector('#pageNav');
  if (!sidebar || !toggle || !nav) return;

  const closeMenu = () => {
    sidebar.classList.remove('nav-open');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', 'Open page menu');
  };

  toggle.addEventListener('click', () => {
    const opening = !sidebar.classList.contains('nav-open');
    sidebar.classList.toggle('nav-open', opening);
    toggle.setAttribute('aria-expanded', String(opening));
    toggle.setAttribute('aria-label', opening ? 'Close page menu' : 'Open page menu');
  });

  nav.addEventListener('click', event => {
    if (event.target.closest('button') && matchMedia('(max-width: 850px)').matches) closeMenu();
  });

  matchMedia('(max-width: 850px)').addEventListener('change', event => {
    if (!event.matches) closeMenu();
  });
})();
