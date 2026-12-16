(() => {
  const body = document.body;
  if (!body || body.classList.contains('has-site-header')) return;

  const primaryLinks = [
    ['Home', 'index.html'],
    ['Trading', 'trading.html'],
    ['Copy Trading', 'copy-trading.html'],
    ['Plans', 'plans.html'],
    ['Reviews', 'reviews.html'],
    ['About', 'about-us.html'],
    ['Contact', 'contact.html']
  ];
  const exploreLinks = [
    ['Crypto Trading', 'crypto-trading.html'],
    ['Stocks Trading', 'stocks-trading.html'],
    ['Forex Trading', 'forex-trading.html'],
    ['Options Trading', 'options-trading.html'],
    ['Crypto Mining', 'crypto-mining.html'],
    ['Bitcoin Mining', 'bitcoin-mining.html'],
    ['Dogecoin Mining', 'dogecoin-mining.html'],
    ['Live Trading', 'live-trading.html'],
    ['Buy Crypto', 'buy-crypto.html'],
    ['Insurance', 'insurance.html'],
    ['FAQs', 'faqs.html'],
    ['Responsible Trading', 'responsible-trading.html']
  ];
  const policyLinks = [
    ['Terms & Conditions', 'terms-and-conditions.html'],
    ['Privacy Policy', 'privacy-policy.html'],
    ['Cookie Policy', 'cookie-policy.html'],
    ['AML Policy', 'aml-policy.html']
  ];
  const currentPage = location.pathname.split('/').pop() || 'index.html';
  const renderLinks = links => links.map(([label, href]) => {
    const current = currentPage === href ? ' aria-current="page"' : '';
    return `<a href="${href}"${current}>${label}</a>`;
  }).join('');

  const isLoggedIn = (() => {
    try {
      const raw = localStorage.getItem('sb-cebzqvaxyzjprnjnoaba-auth-token');
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      return Boolean(parsed && parsed.access_token && (!parsed.expires_at || parsed.expires_at * 1000 > Date.now()));
    } catch (_) {
      return false;
    }
  })();

  const accountDesktopHtml = isLoggedIn
    ? '<a class="synergy-site-register" href="dashboard.html">Dashboard</a>'
    : '<a class="synergy-site-login" href="login.html">Log in</a><a class="synergy-site-register" href="register.html">Create account</a>';
  const accountDrawerHtml = isLoggedIn
    ? '<a href="dashboard.html">Dashboard</a>'
    : '<a href="login.html">Log in</a><a href="register.html">Create account</a>';

  body.classList.add('has-site-header');
  body.insertAdjacentHTML('afterbegin', `
    <header class="synergy-site-header">
      <div class="synergy-site-header-inner">
        <a class="synergy-site-brand" href="index.html" aria-label="Synergy home">Synergy</a>
        <nav class="synergy-site-primary" aria-label="Primary navigation">
          ${renderLinks(primaryLinks)}
        </nav>
        <div class="synergy-site-actions">
          <button type="button" class="synergy-site-theme" data-site-theme-toggle aria-label="Toggle color theme" title="Toggle color theme">
            <svg class="moon-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5 8.7 8.7 0 1 0 20.5 14.2Z"/></svg>
            <svg class="sun-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg>
          </button>
          ${accountDesktopHtml}
        </div>
        <button type="button" class="synergy-site-menu-toggle" data-site-menu-toggle aria-controls="synergy-site-drawer" aria-expanded="false" aria-label="Open navigation menu">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>
        </button>
      </div>
    </header>
    <div class="synergy-site-backdrop" data-site-backdrop hidden></div>
    <aside class="synergy-site-drawer" id="synergy-site-drawer" aria-label="Site navigation" aria-hidden="true">
      <div class="synergy-site-drawer-head">
        <a class="synergy-site-brand" href="index.html">Synergy</a>
        <button type="button" class="synergy-site-drawer-close" data-site-drawer-close aria-label="Close navigation menu">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
        </button>
      </div>
      <button type="button" class="synergy-site-drawer-theme" data-site-theme-toggle aria-label="Toggle color theme">
        <svg class="moon-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5 8.7 8.7 0 1 0 20.5 14.2Z"/></svg>
        <svg class="sun-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l-1.42-1.42m11.3-11.3 1.42-1.42"/></svg>
        <span>Toggle theme</span>
      </button>
      <nav class="synergy-site-drawer-links" aria-label="Explore Synergy">
        ${renderLinks(primaryLinks)}
        ${renderLinks(exploreLinks)}
      </nav>
      <nav class="synergy-site-drawer-links synergy-site-policies" aria-label="Policies">
        ${renderLinks(policyLinks)}
      </nav>
      <div class="synergy-site-drawer-account">
        ${accountDrawerHtml}
      </div>
    </aside>
  `);

  const drawer = body.querySelector('#synergy-site-drawer');
  const backdrop = body.querySelector('[data-site-backdrop]');
  const menuToggle = body.querySelector('[data-site-menu-toggle]');
  const closeButton = body.querySelector('[data-site-drawer-close]');

  function setMenuOpen(open) {
    drawer.classList.toggle('is-open', open);
    drawer.setAttribute('aria-hidden', String(!open));
    backdrop.hidden = !open;
    menuToggle.setAttribute('aria-expanded', String(open));
    body.classList.toggle('menu-open', open);
  }

  menuToggle.addEventListener('click', () => setMenuOpen(true));
  closeButton.addEventListener('click', () => setMenuOpen(false));
  backdrop.addEventListener('click', () => setMenuOpen(false));
  drawer.querySelectorAll('a').forEach(link => link.addEventListener('click', () => setMenuOpen(false)));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') setMenuOpen(false);
  });

  function syncThemeControls() {
    const isLight = body.classList.contains('light-mode');
    body.querySelectorAll('[data-site-theme-toggle]').forEach(button => {
      button.setAttribute('aria-pressed', String(isLight));
      button.setAttribute('aria-label', isLight ? 'Switch to dark mode' : 'Switch to light mode');
      button.title = isLight ? 'Switch to dark mode' : 'Switch to light mode';
    });
  }

  function setTheme(theme) {
    const isLight = theme === 'light';
    body.classList.toggle('light-mode', isLight);
    body.classList.toggle('dark-mode', !isLight);
    try {
      localStorage.setItem('synergy-theme', theme);
    } catch (error) {
      console.warn('Could not save the selected color theme.', error);
    }
    syncThemeControls();
  }

  body.querySelectorAll('[data-site-theme-toggle]').forEach(button => {
    button.addEventListener('click', () => {
      setTheme(body.classList.contains('light-mode') ? 'dark' : 'light');
    });
  });

  try {
    const savedTheme = localStorage.getItem('synergy-theme');
    if (savedTheme === 'light' || savedTheme === 'dark') {
      body.classList.toggle('light-mode', savedTheme === 'light');
      body.classList.toggle('dark-mode', savedTheme === 'dark');
    }
  } catch (error) {
    console.warn('Could not read the saved color theme.', error);
  }

  document.addEventListener('DOMContentLoaded', syncThemeControls, { once: true });
  syncThemeControls();
})();
