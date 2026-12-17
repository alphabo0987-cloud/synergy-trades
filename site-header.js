(() => {
  const body = document.body;
  if (!body || body.classList.contains('has-site-header')) return;

  const navIcons = {
    'index.html': '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/></svg>',
    'crypto-trading.html': '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 8h4a2 2 0 0 1 0 4h-4Zm0 4h4.5a2 2 0 0 1 0 4H9.5Z"/><path d="M11 6v2m0 8v2"/></svg>',
    'stocks-trading.html': '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h16"/><path d="M7 16v-4m5 4V8m5 8v-6"/></svg>',
    'forex-trading.html': '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
    'options-trading.html': '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 21v-7m0-4V3m8 18v-9m0-4V3m8 18v-5m0-4V3M2 14h4m4-6h4m4 8h4"/></svg>',
    'live-trading.html': '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12h4l3-7 4 14 3-7h6"/></svg>',
    'copy-trading.html': '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M4 16V6a2 2 0 0 1 2-2h10"/></svg>',
    'plans.html': '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2 2 7l10 5 10-5-10-5Z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/></svg>',
    'crypto-mining.html': '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2"/><path d="M9 3v4m6-4v4M9 17v4m6-4v4M3 9h4m-4 6h4m10-6h4m-4 6h4"/></svg>',
    'bitcoin-mining.html': '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/></svg>',
    'dogecoin-mining.html': '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><circle cx="7" cy="7.5" r=".7" fill="currentColor"/><circle cx="7" cy="16.5" r=".7" fill="currentColor"/></svg>',
    'buy-crypto.html': '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/></svg>',
    'about-us.html': '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><circle cx="12" cy="7.5" r=".5" fill="currentColor"/></svg>',
    'reviews.html': '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9Z"/></svg>',
    'insurance.html': '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 4 7v5c0 5 3.4 8.7 8 10 4.6-1.3 8-5 8-10V7l-8-4Z"/><path d="m9 12 2 2 4-4"/></svg>',
    'faqs.html': '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 0 1 4.9.8c0 1.7-2.4 2.2-2.4 3.7"/><circle cx="12" cy="17.5" r=".6" fill="currentColor"/></svg>',
    'responsible-trading.html': '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v18M5 7h14"/><path d="m5 7-2 6h4l-2-6Zm14 0-2 6h4l-2-6Z"/></svg>',
    'contact.html': '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>',
    'terms-and-conditions.html': '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M8 13h8M8 17h6"/></svg>',
    'privacy-policy.html': '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
    'cookie-policy.html': '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="9" cy="10" r="1" fill="currentColor"/><circle cx="14" cy="15" r="1" fill="currentColor"/><circle cx="15" cy="9.5" r=".8" fill="currentColor"/></svg>',
    'aml-policy.html': '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8.5 12 2.5 2.5 4.5-5"/></svg>',
    'dashboard.html': '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="8" height="9" rx="1.5"/><rect x="13" y="3" width="8" height="5" rx="1.5"/><rect x="13" y="10" width="8" height="11" rx="1.5"/><rect x="3" y="14" width="8" height="7" rx="1.5"/></svg>',
    'login.html': '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><path d="m10 17 5-5-5-5M15 12H3"/></svg>',
    'register.html': '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6m3-3h-6"/></svg>'
  };

  const marketLinks = [
    ['Crypto Trading', 'crypto-trading.html', 'BTC, ETH & altcoin markets'],
    ['Stocks Trading', 'stocks-trading.html', 'US & global equities'],
    ['Forex Trading', 'forex-trading.html', 'Major & minor currency pairs'],
    ['Options Trading', 'options-trading.html', 'Structured market strategies'],
    ['Live Trading', 'live-trading.html', 'Real-time market feed'],
    ['Copy Trading', 'copy-trading.html', 'Follow top-ranked traders']
  ];

  const earnLinks = [
    ['Investment Plans', 'plans.html', 'Structured account tiers'],
    ['Crypto Mining', 'crypto-mining.html', 'Managed mining infrastructure'],
    ['Bitcoin Mining', 'bitcoin-mining.html', 'Dedicated BTC hash power'],
    ['Dogecoin Mining', 'dogecoin-mining.html', 'DOGE mining allocations'],
    ['Buy Crypto', 'buy-crypto.html', 'Instant digital asset access']
  ];

  const companyLinks = [
    ['About Us', 'about-us.html', 'Our mission & regulation'],
    ['Reviews', 'reviews.html', 'Verified client feedback'],
    ['Account Insurance', 'insurance.html', 'Asset protection coverage'],
    ['FAQs', 'faqs.html', 'Answers to common questions'],
    ['Responsible Trading', 'responsible-trading.html', 'Risk disclosures & controls'],
    ['Contact Support', 'contact.html', '24/7 client desk']
  ];

  const policyLinks = [
    ['Terms & Conditions', 'terms-and-conditions.html'],
    ['Privacy Policy', 'privacy-policy.html'],
    ['Cookie Policy', 'cookie-policy.html'],
    ['AML Policy', 'aml-policy.html']
  ];

  const logoSvg = `<svg class="synergy-brand-mark" width="28" height="28" viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="synergyLogoGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#087f75"/><stop offset="100%" stop-color="#38c7b5"/></linearGradient></defs><rect width="64" height="64" rx="16" fill="#0b1423" stroke="rgba(56,199,181,0.4)" stroke-width="2"/><path d="M16 40 L27 28 L35 35 L48 20" fill="none" stroke="url(#synergyLogoGrad)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><path d="M39 20 H48 V29" fill="none" stroke="url(#synergyLogoGrad)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const chevronSvg = `<svg class="synergy-chevron" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>`;

  const currentPage = location.pathname.split('/').pop() || 'index.html';
  const getIcon = href => navIcons[href] || navIcons['index.html'];

  const renderDrawerLinks = links => links.map(([label, href]) => {
    const current = currentPage === href ? ' aria-current="page"' : '';
    return `<a href="${href}"${current}>${getIcon(href)}<span>${label}</span></a>`;
  }).join('');

  const renderDropdown = (id, label, items) => {
    const hasCurrent = items.some(([, href]) => href === currentPage);
    const itemsHtml = items.map(([title, href, desc]) => {
      const current = currentPage === href ? ' aria-current="page"' : '';
      return `<a href="${href}"${current} class="synergy-dropdown-item">${getIcon(href)}<span><strong>${title}</strong><small>${desc}</small></span></a>`;
    }).join('');
    return `
      <div class="synergy-site-dropdown" data-dropdown="${id}">
        <button type="button" class="synergy-site-dropdown-btn${hasCurrent ? ' is-active' : ''}" aria-expanded="false" aria-controls="dd-${id}">
          <span>${label}</span>${chevronSvg}
        </button>
        <div class="synergy-site-dropdown-menu" id="dd-${id}" hidden>
          ${itemsHtml}
        </div>
      </div>
    `;
  };

  const sessionUser = (() => {
    try {
      const raw = localStorage.getItem('sb-cebzqvaxyzjprnjnoaba-auth-token');
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.access_token) return null;
      if (parsed.expires_at && parsed.expires_at * 1000 <= Date.now()) return null;
      return parsed.user || { email: '' };
    } catch (_) {
      return null;
    }
  })();

  const languages = [
    ['en', 'English'],
    ['af', 'Afrikaans'],
    ['sq', 'Shqip'],
    ['am', 'አማርኛ'],
    ['ar', 'العربية'],
    ['hy', 'Հայերեն'],
    ['az', 'Azərbaycan dili'],
    ['eu', 'Euskara'],
    ['be', 'Беларуская'],
    ['bn', 'বাংলা'],
    ['bs', 'Bosanski'],
    ['bg', 'Български'],
    ['ca', 'Català'],
    ['zh-CN', '中文（简体）'],
    ['zh-TW', '中文（繁體）'],
    ['hr', 'Hrvatski'],
    ['cs', 'Čeština'],
    ['da', 'Dansk'],
    ['nl', 'Nederlands'],
    ['eo', 'Esperanto'],
    ['et', 'Eesti'],
    ['tl', 'Filipino'],
    ['fi', 'Suomi'],
    ['es', 'Español'],
    ['fr', 'Français'],
    ['gl', 'Galego'],
    ['ka', 'ქართული'],
    ['de', 'Deutsch'],
    ['el', 'Ελληνικά'],
    ['gu', 'ગુજરાતી'],
    ['ht', 'Kreyòl Ayisyen'],
    ['ha', 'Hausa'],
    ['he', 'עברית'],
    ['hi', 'हिन्दी'],
    ['hu', 'Magyar'],
    ['is', 'Íslenska'],
    ['ig', 'Igbo'],
    ['id', 'Bahasa Indonesia'],
    ['ga', 'Gaeilge'],
    ['it', 'Italiano'],
    ['ja', '日本語'],
    ['jv', 'Basa Jawa'],
    ['kn', 'ಕನ್ನಡ'],
    ['kk', 'Қазақ тілі'],
    ['km', 'ខ្មែរ'],
    ['ko', '한국어'],
    ['ku', 'Kurdî'],
    ['ky', 'Кыргызча'],
    ['lo', 'ລາວ'],
    ['la', 'Latina'],
    ['lv', 'Latviešu'],
    ['lt', 'Lietuvių'],
    ['lb', 'Lëtzebuergesch'],
    ['mk', 'Македонски'],
    ['mg', 'Malagasy'],
    ['ms', 'Bahasa Melayu'],
    ['ml', 'മലയാളം'],
    ['mt', 'Malti'],
    ['mi', 'Māori'],
    ['mr', 'मराठी'],
    ['mn', 'Монгол'],
    ['ne', 'नेपाली'],
    ['no', 'Norsk'],
    ['ny', 'Chichewa'],
    ['ps', 'پښتو'],
    ['fa', 'فارسی'],
    ['pl', 'Polski'],
    ['pt', 'Português'],
    ['pa', 'ਪੰਜਾਬੀ'],
    ['ro', 'Română'],
    ['ru', 'Русский'],
    ['sm', 'Gagana Samoa'],
    ['gd', 'Gàidhlig'],
    ['sr', 'Српски'],
    ['st', 'Sesotho'],
    ['sn', 'ChiShona'],
    ['sd', 'سنڌي'],
    ['si', 'සිංහල'],
    ['sk', 'Slovenčina'],
    ['sl', 'Slovenščina'],
    ['so', 'Soomaali'],
    ['su', 'Basa Sunda'],
    ['sw', 'Kiswahili'],
    ['sv', 'Svenska'],
    ['tg', 'Тоҷикӣ'],
    ['ta', 'தமிழ்'],
    ['tt', 'Татар теле'],
    ['te', 'తెలుగు'],
    ['th', 'ไทย'],
    ['tr', 'Türkçe'],
    ['uk', 'Українська'],
    ['ur', 'اردو'],
    ['uz', 'Oʻzbekcha'],
    ['vi', 'Tiếng Việt'],
    ['cy', 'Cymraeg'],
    ['xh', 'isiXhosa'],
    ['yi', 'ייִדיש']
  ];
  const supportedLanguageCodes = new Set(languages.map(([code]) => code));
  const langOptionsHtml = languages.map(([code, label]) => `<option value="${code}">${label}</option>`).join('');
  const globeIcon = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>';

  const isLoggedIn = Boolean(sessionUser);
  const accountDesktopHtml = isLoggedIn
    ? `<a class="synergy-site-register" href="dashboard.html">${getIcon('dashboard.html')}<span>Dashboard</span></a>`
    : `<a class="synergy-site-login" href="login.html">${getIcon('login.html')}<span>Log in</span></a><a class="synergy-site-register" href="register.html">${getIcon('register.html')}<span>Create account</span></a>`;
  const accountDrawerHtml = `<a href="login.html">${getIcon('login.html')}<span>Log in</span></a><a href="register.html">${getIcon('register.html')}<span>Create account</span></a>`;

  body.classList.add('has-site-header');
  body.insertAdjacentHTML('afterbegin', `
    <header class="synergy-site-header">
      <div class="synergy-site-header-inner">
        <a class="synergy-site-brand" href="index.html" aria-label="SynergyechoTrade home">${logoSvg}<span>SynergyechoTrade</span></a>
        <nav class="synergy-site-primary" aria-label="Primary navigation">
          <a class="synergy-site-link" href="index.html"${currentPage === 'index.html' ? ' aria-current="page"' : ''}><span>Home</span></a>
          ${renderDropdown('markets', 'Markets', marketLinks)}
          ${renderDropdown('earn', 'Earn & Mining', earnLinks)}
          <a class="synergy-site-link" href="copy-trading.html"${currentPage === 'copy-trading.html' ? ' aria-current="page"' : ''}><span>Copy Trading</span></a>
          ${renderDropdown('company', 'Company', companyLinks)}
        </nav>
        <div class="synergy-site-actions">
          <div class="synergy-site-lang-wrap" title="Select language">
            ${globeIcon}
            <select class="synergy-site-lang" data-site-lang aria-label="Select language">${langOptionsHtml}</select>
          </div>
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
        <a class="synergy-site-brand" href="index.html">${logoSvg}<span>SynergyechoTrade</span></a>
        <button type="button" class="synergy-site-drawer-close" data-site-drawer-close aria-label="Close navigation menu">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
        </button>
      </div>
      <button type="button" class="synergy-site-drawer-theme" data-site-theme-toggle aria-label="Toggle color theme">
        <svg class="moon-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5 8.7 8.7 0 1 0 20.5 14.2Z"/></svg>
        <svg class="sun-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg>
        <span>Toggle theme</span>
      </button>
      <div class="synergy-site-drawer-theme" style="justify-content:space-between">
        <span style="display:inline-flex;align-items:center;gap:10px">${globeIcon}<span>Language</span></span>
        <select class="synergy-site-lang" data-site-lang aria-label="Select language">${langOptionsHtml}</select>
      </div>
      <div class="synergy-drawer-group-label">Markets &amp; Trading</div>
      <nav class="synergy-site-drawer-links" aria-label="Markets & Trading">
        ${renderDrawerLinks([['Home', 'index.html'], ...marketLinks])}
      </nav>
      <div class="synergy-drawer-group-label">Earn &amp; Mining</div>
      <nav class="synergy-site-drawer-links" aria-label="Earn & Mining">
        ${renderDrawerLinks(earnLinks)}
      </nav>
      <div class="synergy-drawer-group-label">Company &amp; Support</div>
      <nav class="synergy-site-drawer-links" aria-label="Company">
        ${renderDrawerLinks(companyLinks)}
      </nav>
      <nav class="synergy-site-drawer-links synergy-site-policies" aria-label="Policies">
        ${renderDrawerLinks(policyLinks)}
      </nav>
      <div class="synergy-site-drawer-account">
        ${accountDrawerHtml}
      </div>
    </aside>
  `);

  const dropdowns = Array.from(body.querySelectorAll('.synergy-site-dropdown'));
  function closeAllDropdowns(except = null) {
    dropdowns.forEach(dd => {
      if (dd === except) return;
      dd.classList.remove('is-open');
      const btn = dd.querySelector('.synergy-site-dropdown-btn');
      const menu = dd.querySelector('.synergy-site-dropdown-menu');
      if (btn) btn.setAttribute('aria-expanded', 'false');
      if (menu) menu.hidden = true;
    });
  }

  dropdowns.forEach(dd => {
    const btn = dd.querySelector('.synergy-site-dropdown-btn');
    const menu = dd.querySelector('.synergy-site-dropdown-menu');
    if (!btn || !menu) return;
    btn.addEventListener('click', event => {
      event.stopPropagation();
      const willOpen = menu.hidden;
      closeAllDropdowns(dd);
      dd.classList.toggle('is-open', willOpen);
      btn.setAttribute('aria-expanded', String(willOpen));
      menu.hidden = !willOpen;
    });
  });

  document.addEventListener('click', event => {
    if (!event.target.closest('.synergy-site-dropdown')) closeAllDropdowns();
  });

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
    if (event.key === 'Escape') {
      closeAllDropdowns();
      setMenuOpen(false);
    }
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

  function applySavedTheme() {
    let savedTheme = 'dark';
    try {
      savedTheme = localStorage.getItem('synergy-theme') || 'dark';
    } catch (error) {
      console.warn('Could not read the saved color theme.', error);
    }
    const isLight = savedTheme === 'light';
    body.classList.toggle('light-mode', isLight);
    body.classList.toggle('dark-mode', !isLight);
    syncThemeControls();
  }

  applySavedTheme();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => requestAnimationFrame(applySavedTheme));
  } else {
    requestAnimationFrame(applySavedTheme);
  }

  const langSelects = Array.from(body.querySelectorAll('[data-site-lang]'));
  let gtLoaded = false;
  function clearGoogleTranslateCookie() {
    const paths = new Set(['/']);
    let path = window.location.pathname;
    while (path && path !== '/') {
      paths.add(path);
      path = path.slice(0, path.lastIndexOf('/')) || '/';
    }

    const domains = ['', `; domain=${window.location.hostname}`];
    const hostParts = window.location.hostname.split('.');
    if (hostParts.length > 2) {
      domains.push(`; domain=${hostParts.slice(-2).join('.')}`);
      domains.push(`; domain=.${hostParts.slice(-2).join('.')}`);
    }

    paths.forEach(cookiePath => {
      domains.forEach(domain => {
        document.cookie = `googtrans=; Max-Age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=${cookiePath}${domain}; SameSite=Lax`;
      });
    });
  }

  function ensureTranslateContainer() {
    let el = document.getElementById('synergy_google_translate');
    if (!el) {
      el = document.createElement('div');
      el.id = 'synergy_google_translate';
      el.hidden = true;
      body.appendChild(el);
    }
    return el;
  }

  function triggerGoogleTranslate(lang) {
    const combo = document.querySelector('.goog-te-combo');
    if (!combo) return false;
    combo.value = lang;
    combo.dispatchEvent(new Event('change'));
    return true;
  }

  function applySiteLanguage(lang, userTriggered = false) {
    const target = supportedLanguageCodes.has(lang) ? lang : 'en';
    langSelects.forEach(sel => { sel.value = target; });
    try { localStorage.setItem('synergy-lang', target); } catch (_) {}
    document.documentElement.lang = target === 'zh-CN' ? 'zh-Hans' : target.split('-')[0];
    document.documentElement.dir = target === 'ar' ? 'rtl' : 'ltr';

    if (target === 'en') {
      clearGoogleTranslateCookie();
      if (userTriggered) window.location.reload();
      return;
    }

    document.cookie = `googtrans=/en/${target}; path=/`;
    if (triggerGoogleTranslate(target)) return;
    if (gtLoaded) return;
    gtLoaded = true;
    ensureTranslateContainer();
    window.synergyGoogleTranslateInit = () => {
      if (!window.google || !window.google.translate) return;
      new window.google.translate.TranslateElement({
        pageLanguage: 'en',
        includedLanguages: languages.map(([code]) => code).filter(code => code !== 'en').join(','),
        autoDisplay: false
      }, 'synergy_google_translate');
      setTimeout(() => triggerGoogleTranslate(target), 250);
    };
    const s = document.createElement('script');
    s.src = 'https://translate.google.com/translate_a/element.js?cb=synergyGoogleTranslateInit';
    s.async = true;
    document.head.appendChild(s);
  }

  langSelects.forEach(sel => {
    sel.addEventListener('change', () => applySiteLanguage(sel.value, true));
  });

  let savedLang = 'en';
  try { savedLang = localStorage.getItem('synergy-lang') || 'en'; } catch (_) {}
  if (savedLang && savedLang !== 'en') {
    applySiteLanguage(savedLang, false);
  }
})();
