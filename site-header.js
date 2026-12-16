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
  const logoSvg = `<svg class="synergy-brand-mark" width="26" height="26" viewBox="0 0 64 64" aria-hidden="true" style="flex:none;border-radius:7px"><defs><linearGradient id="synergyLogoGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#087f75"/><stop offset="100%" stop-color="#38c7b5"/></linearGradient></defs><rect width="64" height="64" rx="16" fill="#0b1423" stroke="rgba(56,199,181,0.35)" stroke-width="2"/><path d="M16 40 L27 28 L35 35 L48 20" fill="none" stroke="url(#synergyLogoGrad)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><path d="M39 20 H48 V29" fill="none" stroke="url(#synergyLogoGrad)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

  const navIcons = {
    'index.html': '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/></svg>',
    'trading.html': '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3v18h18"/><path d="m7 14 4-4 3 3 5-6"/></svg>',
    'copy-trading.html': '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M4 16V6a2 2 0 0 1 2-2h10"/></svg>',
    'plans.html': '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2 2 7l10 5 10-5-10-5Z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/></svg>',
    'reviews.html': '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9Z"/></svg>',
    'about-us.html': '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><circle cx="12" cy="7.5" r=".5" fill="currentColor"/></svg>',
    'contact.html': '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>'
  };

  const currentPage = location.pathname.split('/').pop() || 'index.html';
  const renderLinks = (links, withIcons = false) => links.map(([label, href]) => {
    const current = currentPage === href ? ' aria-current="page"' : '';
    const icon = withIcons ? (navIcons[href] || '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/></svg>') : '';
    return `<a href="${href}"${current} style="display:inline-flex;align-items:center;gap:7px">${icon}<span>${label}</span></a>`;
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
        <a class="synergy-site-brand" href="index.html" aria-label="SynergyecoTrade home" style="display:inline-flex;align-items:center;gap:9px">${logoSvg}<span>SynergyecoTrade</span></a>
        <nav class="synergy-site-primary" aria-label="Primary navigation">
          ${renderLinks(primaryLinks, true)}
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
        <a class="synergy-site-brand" href="index.html" style="display:inline-flex;align-items:center;gap:9px">${logoSvg}<span>SynergyecoTrade</span></a>
        <button type="button" class="synergy-site-drawer-close" data-site-drawer-close aria-label="Close navigation menu">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
        </button>
      </div>
      <button type="button" class="synergy-site-drawer-theme" data-site-theme-toggle aria-label="Toggle color theme">
        <svg class="moon-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5 8.7 8.7 0 1 0 20.5 14.2Z"/></svg>
        <svg class="sun-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l-1.42-1.42m11.3-11.3 1.42-1.42"/></svg>
        <span>Toggle theme</span>
      </button>
      <nav class="synergy-site-drawer-links" aria-label="Explore SynergyecoTrade">
        ${renderLinks(primaryLinks, true)}
        ${renderLinks(exploreLinks, true)}
      </nav>
      <nav class="synergy-site-drawer-links synergy-site-policies" aria-label="Policies">
        ${renderLinks(policyLinks, true)}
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
