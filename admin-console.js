(() => {
  const SUPABASE_URL = 'https://cebzqvaxyzjprnjnoaba.supabase.co';
  const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_qD5tl1S_gvHe_ETKDNpc4Q_ENszeew6';
  const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

  const ADMIN_PAGES = [
    { key: 'overview', label: 'Overview', href: 'admin.html', title: 'Overview', description: 'Track platform activity and navigate administration tools.' },
    { key: 'users', label: 'Users', href: 'admin-users.html', title: 'Users', description: 'Manage customer access and verification.' },
    { key: 'finance', label: 'Wallets & Ledger', href: 'admin-finance.html', title: 'Wallets & Ledger', description: 'Review customer balances and wallet transaction history.' },
    { key: 'requests', label: 'Requests', href: 'admin-requests.html', title: 'Requests', description: 'Review customer deposit and withdrawal requests.' },
    { key: 'trading', label: 'Trading', href: 'admin-trading.html', title: 'Trading', description: 'Open and close customer trades.' },
    { key: 'adjustments', label: 'Adjustments & Profit', href: 'admin-adjustments.html', title: 'Adjustments & Profit', description: 'Manage audited wallet, deposit, and profit adjustments.' }
  ];

  const PAGE_KEY = document.body.dataset.adminPage || 'overview';
  const PAGE_CONFIG = ADMIN_PAGES.find(page => page.key === PAGE_KEY) || ADMIN_PAGES[0];

  if (PAGE_KEY === 'overview') {
    const params = new URLSearchParams(location.search);
    const requestedPage = params.get('page');
    const target = ADMIN_PAGES.find(page => page.key === requestedPage && page.key !== 'overview');
    if (target) {
      params.delete('page');
      const query = params.toString();
      location.replace(query ? `${target.href}?${query}` : target.href);
      return;
    }
  }

  let currentUser = null;
  let profiles = [];
  let signalStrengthByUserId = new Map();
  let signalStrengthDataAvailable = true;
  let wallets = [];
  let usdWallets = [];
  let walletOwnerProfiles = [];
  let transactions = [];
  let trades = [];
  let balancesByWallet = new Map();
  let pendingDeposits = [];
  let evidencePreviewUrl = null;
  let currentCloseTrade = null;
  let activeTradeFilter = 'all';
  let adminIdleTimer = null;

  const $ = id => document.getElementById(id);

  const val = (obj, keys) => {
    for (const k of keys) {
      if (obj && obj[k] !== undefined && obj[k] !== null && obj[k] !== '') return obj[k];
    }
    return '—';
  };

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dateText = v => v && v !== '—' ? new Date(v).toLocaleString() : '—';
  const money = (v, c = '') => {
    const n = Number(v);
    return Number.isFinite(n) ? `${c ? c + ' ' : ''}${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 8 })}` : '—';
  };

  function feedback(id, msg, type = '') {
    const el = $(id);
    if (!el) return;
    el.textContent = msg;
    el.className = 'feedback ' + type;
  }

  function requestSuspensionReason(customerName) {
    const dialog = $('suspendReasonDialog');
    const form = $('suspendReasonForm');
    const input = $('suspendReasonInput');
    const cancelButton = $('cancelSuspendReason');
    if (!dialog || !form || !input || !cancelButton || typeof dialog.showModal !== 'function') {
      feedback('usersFeedback', 'Suspension reason entry is unavailable in this browser.', 'error');
      return Promise.resolve(null);
    }

    $('suspendReasonCustomer').textContent = customerName;
    input.value = '';
    feedback('suspendReasonFeedback', '');

    return new Promise(resolve => {
      let settled = false;
      const finish = reason => {
        if (settled) return;
        settled = true;
        form.removeEventListener('submit', onSubmit);
        cancelButton.removeEventListener('click', onCancel);
        dialog.removeEventListener('close', onClose);
        resolve(reason);
      };
      const onSubmit = event => {
        event.preventDefault();
        const reason = input.value;
        if (!reason.trim()) {
          feedback('suspendReasonFeedback', 'Enter a reason before continuing.', 'error');
          input.focus();
          return;
        }
        dialog.close();
        finish(reason);
      };
      const onCancel = () => {
        dialog.close();
        finish(null);
      };
      const onClose = () => finish(null);

      form.addEventListener('submit', onSubmit);
      cancelButton.addEventListener('click', onCancel);
      dialog.addEventListener('close', onClose);
      dialog.showModal();
      input.focus();
    });
  }

  function updateLastUpdated() {
    if ($('lastUpdated')) $('lastUpdated').textContent = 'Updated ' + new Date().toLocaleTimeString();
  }

  function mountShell() {
    const header = $('adminTopbar');
    if (header) {
      header.innerHTML = `
        <a class="brand" href="admin.html">SYNERGY</a>
        <span class="admin-tag">ADMIN CONSOLE</span>
        <nav class="admin-nav hidden" id="adminNav" aria-label="Admin pages">
          ${ADMIN_PAGES.map(page => `<a class="admin-nav-link${page.key === PAGE_CONFIG.key ? ' active' : ''}" data-page="${esc(page.key)}" href="${esc(page.href)}"${page.key === PAGE_CONFIG.key ? ' aria-current="page"' : ''}>${esc(page.label)}</a>`).join('')}
        </nav>
        <div class="top-right">
          <button type="button" id="theme-toggle" aria-label="Toggle theme" title="Toggle theme" style="display:inline-grid;place-items:center;width:32px;height:32px;border-radius:9999px;border:1px solid rgba(148,163,184,.35);background:rgba(148,163,184,.12);color:inherit;cursor:pointer;padding:0;flex:none"><svg class="moon-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5 8.7 8.7 0 1 0 20.5 14.2Z"/></svg><svg class="sun-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" style="display:none"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l-1.42-1.42m11.3-11.3 1.42-1.42"/></svg></button>
          <span id="adminEmail">Checking session…</span>
          <button id="logoutBtn" type="button">Log out</button>
          <button type="button" class="admin-menu-toggle hidden" id="adminMenuToggle" aria-controls="adminNav" aria-expanded="false" aria-label="Open admin navigation">
            <svg class="menu-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>
            <svg class="close-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
            <span class="admin-menu-label">Menu</span>
          </button>
        </div>
      `;
    }
    document.title = `${PAGE_CONFIG.title} | SynergyechoTrade Admin`;
    if ($('adminPageTitle')) $('adminPageTitle').textContent = PAGE_CONFIG.title;
    if ($('adminPageDescription')) $('adminPageDescription').textContent = PAGE_CONFIG.description;
  }

  function initThemeToggle() {
    const btn = $('theme-toggle');
    function apply(theme) {
      const dark = theme === 'dark';
      document.body.classList.toggle('dark-mode', dark);
      document.body.classList.toggle('light-mode', !dark);
      if (btn) {
        btn.setAttribute('aria-pressed', String(dark));
        btn.setAttribute('title', dark ? 'Switch to light mode' : 'Switch to dark mode');
      }
    }
    let saved = 'dark';
    try { saved = localStorage.getItem('synergy-theme') || 'dark'; } catch (_) {}
    apply(saved);
    if (btn) {
      btn.addEventListener('click', () => {
        const next = document.body.classList.contains('dark-mode') ? 'light' : 'dark';
        apply(next);
        try { localStorage.setItem('synergy-theme', next); } catch (_) {}
      });
    }
  }

  function setAdminMenuOpen(open) {
    if ($('adminNav')) $('adminNav').classList.toggle('open', open);
    if ($('adminMenuToggle')) {
      $('adminMenuToggle').setAttribute('aria-expanded', String(open));
      $('adminMenuToggle').setAttribute('aria-label', open ? 'Close admin navigation' : 'Open admin navigation');
    }
  }

  function showGate(msg) {
    setAdminMenuOpen(false);
    if ($('gateMessage')) $('gateMessage').textContent = msg;
    if ($('gate')) $('gate').classList.remove('hidden');
    if ($('adminNav')) $('adminNav').classList.add('hidden');
    if ($('adminMenuToggle')) $('adminMenuToggle').classList.add('hidden');
    if ($('adminApp')) $('adminApp').classList.add('hidden');
  }

  function showApp() {
    if ($('gate')) $('gate').classList.add('hidden');
    if ($('adminNav')) $('adminNav').classList.remove('hidden');
    if ($('adminMenuToggle')) $('adminMenuToggle').classList.remove('hidden');
    if ($('adminApp')) $('adminApp').classList.remove('hidden');
  }

  function startAdminIdleTimeout() {
    const timeoutMinutes = 10;
    const timeoutMs = timeoutMinutes * 60 * 1000;
    let lastActivityAt = Date.now();
    const expireAdminSession = async () => {
      try { await db.auth.signOut(); } catch (error) { console.error('Admin idle sign-out failed:', error); }
      location.replace('admin-login.html');
    };
    const scheduleIdleTimer = () => {
      if (adminIdleTimer) clearTimeout(adminIdleTimer);
      const remaining = Math.max(timeoutMs - (Date.now() - lastActivityAt), 0);
      if (remaining === 0) { expireAdminSession(); return; }
      adminIdleTimer = setTimeout(expireAdminSession, remaining);
    };
    const resetIdleTimer = () => {
      lastActivityAt = Date.now();
      scheduleIdleTimer();
    };
    ['pointerdown', 'keydown', 'touchstart', 'mousemove', 'scroll'].forEach(eventName => {
      document.addEventListener(eventName, resetIdleTimer, { passive: true });
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) scheduleIdleTimer();
    });
    resetIdleTimer();
  }

  async function fetchPagedRows(buildQuery, pageSize = 1000, maxRows = 10000) {
    const rows = [];
    for (let offset = 0; offset < maxRows; offset += pageSize) {
      const { data, error } = await buildQuery(offset, offset + pageSize - 1);
      if (error) return { data: null, error };
      const page = data || [];
      rows.push(...page);
      if (page.length < pageSize) break;
    }
    return { data: rows, error: null };
  }

  function mergeOwnerProfiles(list) {
    const byId = new Map(walletOwnerProfiles.map(profile => [String(profile.id), profile]));
    for (const profile of list || []) byId.set(String(profile.id), profile);
    walletOwnerProfiles = [...byId.values()];
  }

  async function fetchMissingOwnerProfiles(userIds) {
    const known = new Set([...profiles, ...walletOwnerProfiles].map(profile => String(profile.id)));
    const missing = [...new Set((userIds || []).filter(Boolean).map(String).filter(id => !known.has(id)))];
    if (!missing.length) return [];
    const batches = [];
    for (let i = 0; i < missing.length; i += 100) batches.push(missing.slice(i, i + 100));
    const results = await Promise.all(batches.map(ids => db.from('profiles').select('*').in('id', ids)));
    const errors = results.map(result => result.error).filter(Boolean);
    if (errors.length) console.error('Owner profile load errors:', errors);
    mergeOwnerProfiles(results.flatMap(result => result.data || []));
    return errors;
  }

  function ownerByUserId(userId, fallbackName = 'Unknown customer') {
    const id = String(userId);
    const profile = profiles.find(p => String(p.id) === id) || walletOwnerProfiles.find(p => String(p.id) === id);
    if (!profile) return { name: fallbackName, email: '—' };
    const fullName = val(profile, ['full_name', 'name', 'display_name']);
    const composedName = [profile.first_name, profile.last_name].filter(Boolean).join(' ').trim();
    return {
      name: fullName !== '—' ? fullName : (composedName || fallbackName),
      email: val(profile, ['email', 'email_address'])
    };
  }

  function isActiveTradeCustomer(profile) {
    if (profile.is_active === false || profile.active === false) return false;
    const status = String(profile.account_status || '').trim().toLowerCase();
    return !['inactive', 'suspended', 'disabled', 'banned', 'closed', 'deleted'].includes(status);
  }

  async function loadUsers() {
    const body = $('usersBody');
    if (body) body.innerHTML = '<tr><td colspan="7" class="empty">Loading…</td></tr>';
    const [profilesResult, countResult, signalStrengthResult] = await Promise.all([
      fetchPagedRows((from, to) => db.from('profiles').select('*').order('created_at', { ascending: false }).order('id', { ascending: true }).range(from, to), 1000, 5000),
      db.from('profiles').select('*', { count: 'exact', head: true }),
      fetchPagedRows((from, to) => db.from('customer_signal_strengths').select('user_id,strength').order('user_id').range(from, to), 1000, 10000)
    ]);
    const { data, error } = profilesResult;
    if (error) {
      if (body) body.innerHTML = `<tr><td colspan="7" class="empty">${esc(error.message)}</td></tr>`;
      feedback('usersFeedback', 'Could not load profiles. Check the profiles SELECT policy.', 'error');
      return false;
    }
    profiles = data || [];
    signalStrengthDataAvailable = !signalStrengthResult.error;
    signalStrengthByUserId = new Map(
      (signalStrengthResult.data || []).map(setting => [String(setting.user_id), Number(setting.strength)])
    );
    if (signalStrengthResult.error) {
      console.error('Customer signal-strength load error:', signalStrengthResult.error);
      feedback('signalStrengthFeedback', `Could not load customer signal values: ${signalStrengthResult.error.message}`, 'error');
    }
    if ($('statUsers')) {
      if (countResult.error) {
        $('statUsers').textContent = 'Unavailable';
        console.error('Registered profile count error:', countResult.error);
        feedback('usersFeedback', 'Profiles loaded, but the exact registered-profile count is unavailable.', 'error');
      } else {
        $('statUsers').textContent = Number.isFinite(countResult.count) ? countResult.count : 'Unavailable';
      }
    }
    renderUsers();
    fillSignalStrengthUserSelect();
    renderWallets();
    fillWalletSelect();
    fillProfitUserSelect();
    fillDepositAdjustmentUserSelect();
    fillTradeUserSelect();
    feedback(
      'usersFeedback',
      signalStrengthResult.error && !$('signalStrengthFeedback')
        ? `${profiles.length} profile record(s) loaded, but customer signal values are unavailable.`
        : `${profiles.length} profile record(s) loaded.`,
      signalStrengthResult.error && !$('signalStrengthFeedback') ? 'error' : ''
    );
    return true;
  }

  function renderUsers() {
    const body = $('usersBody');
    if (!body) return;
    const q = ($('userSearch')?.value || '').trim().toLowerCase();
    const rows = profiles.filter(p => JSON.stringify(p).toLowerCase().includes(q));
    body.innerHTML = rows.map(p => {
      const uid = val(p, ['id', 'user_id']);
      const suspended = String(p.account_status || '').trim().toLowerCase() === 'suspended';
      const toggleAction = suspended ? 'reactivate' : 'suspend';
      const toggleLabel = suspended ? 'Reactivate' : 'Suspend';
      const signalStrength = signalStrengthDataAvailable
        ? `${signalStrengthByUserId.get(String(uid)) ?? 0}%`
        : 'Unavailable';
      return `<tr><td class="user-id">${esc(uid)}</td><td>${esc(val(p, ['full_name', 'name', 'display_name', 'first_name']))}</td><td><span class="pill">${esc(val(p, ['account_status', 'status']))}</span></td><td>${esc(val(p, ['verification_status', 'kyc_status']))}</td><td>${signalStrength}</td><td>${esc(dateText(val(p, ['created_at'])))}</td><td><div class="user-actions"><button class="btn small-btn" type="button" data-user-action="${toggleAction}" data-user-id="${esc(uid)}">${toggleLabel}</button><button class="btn small-btn danger" type="button" data-user-action="delete" data-user-id="${esc(uid)}">Delete Account</button></div></td></tr>`;
    }).join('') || '<tr><td colspan="7" class="empty">No matching profiles.</td></tr>';
  }

  function fillSignalStrengthUserSelect() {
    const select = $('signalStrengthUser');
    if (!select) return;
    const selected = select.value;
    select.replaceChildren(new Option('Choose a customer…', ''));
    profiles.forEach(profile => {
      const option = new Option(ownerByUserId(profile.id, 'Customer').name, String(profile.id));
      select.add(option);
    });
    if (profiles.some(profile => String(profile.id) === selected)) select.value = selected;
    setSignalStrengthInputs(signalStrengthByUserId.get(select.value) ?? 0);
  }

  function setSignalStrengthInputs(value) {
    const signalRange = $('signalStrengthRange');
    const signalValue = $('signalStrengthValue');
    if (!signalRange || !signalValue) return;
    const normalized = Math.min(100, Math.max(0, Math.round(Number(value) || 0)));
    signalRange.value = String(normalized);
    signalValue.value = String(normalized);
  }

  function fillProfitUserSelect() {
    const select = $('profitUser');
    if (!select) return;
    const selected = select.value;
    const options = profiles.map(profile => {
      const owner = ownerByUserId(profile.id, 'Customer');
      const option = document.createElement('option');
      option.value = String(profile.id);
      option.textContent = `${owner.name} · ${owner.email} · ${profile.id}`;
      option.dataset.dropdownName = owner.name;
      option.dataset.dropdownEmail = owner.email;
      option.dataset.dropdownId = String(profile.id);
      return option;
    });
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Choose a customer…';
    select.replaceChildren(placeholder, ...options);
    if (selected && profiles.some(profile => String(profile.id) === selected)) select.value = selected;
  }

  function fillDepositAdjustmentUserSelect() {
    const select = $('depositAdjustUser');
    if (!select) return;
    const selected = select.value;
    const options = profiles.map(profile => {
      const owner = ownerByUserId(profile.id, 'Customer');
      const option = document.createElement('option');
      option.value = String(profile.id);
      option.textContent = `${owner.name} · ${owner.email} · ${profile.id}`;
      option.dataset.dropdownName = owner.name;
      option.dataset.dropdownEmail = owner.email;
      option.dataset.dropdownId = String(profile.id);
      return option;
    });
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Choose a customer…';
    select.replaceChildren(placeholder, ...options);
    if (selected && profiles.some(profile => String(profile.id) === selected)) select.value = selected;
  }

  function fillTradeUserSelect() {
    const select = $('tradeCustomer');
    if (!select) return;
    const selected = select.value;
    const eligible = profiles.filter(isActiveTradeCustomer);
    const options = eligible.map(profile => {
      const owner = ownerByUserId(profile.id, 'Customer');
      const option = document.createElement('option');
      option.value = String(profile.id);
      option.textContent = `${owner.name} · ${owner.email}`;
      option.dataset.dropdownName = owner.name;
      option.dataset.dropdownEmail = owner.email;
      option.dataset.dropdownId = String(profile.id);
      return option;
    });
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Choose an active customer…';
    select.replaceChildren(placeholder, ...options);
    if (selected && eligible.some(profile => String(profile.id) === selected)) select.value = selected;
  }

  async function loadWallets() {
    const body = $('walletsBody');
    if (body) body.innerHTML = '<tr><td colspan="8" class="empty">Loading…</td></tr>';
    const [w, usdCount] = await Promise.all([
      fetchPagedRows((from, to) => db.from('wallets').select('*').order('currency_code').order('id', { ascending: true }).range(from, to), 1000, 10000),
      db.from('wallets').select('*', { count: 'exact', head: true }).ilike('currency_code', 'USD')
    ]);
    if (w.error) {
      if (body) body.innerHTML = `<tr><td colspan="8" class="empty">${esc(w.error.message)}</td></tr>`;
      feedback('walletsFeedback', 'Could not load wallets.', 'error');
      return;
    }
    wallets = w.data || [];
    const walletIds = [...new Set(wallets.map(wallet => val(wallet, ['id', 'wallet_id'])).filter(id => id && id !== '—').map(String))];
    const balanceBatches = [];
    for (let i = 0; i < walletIds.length; i += 200) balanceBatches.push(walletIds.slice(i, i + 200));
    const ownerIds = [...new Set(wallets.map(wallet => wallet.user_id).filter(Boolean).map(String))];
    const [balanceResults, ownerProfileErrors] = await Promise.all([
      Promise.all(balanceBatches.map(ids => db.from('wallet_balances').select('*').in('wallet_id', ids))),
      fetchMissingOwnerProfiles(ownerIds)
    ]);
    const balanceError = balanceResults.map(result => result.error).find(Boolean) || null;
    const balances = balanceError ? [] : balanceResults.flatMap(result => result.data || []);
    const byId = new Map(balances.map(x => [String(val(x, ['wallet_id', 'id'])), x]));
    balancesByWallet = byId;
    if ($('statWallets')) {
      if (usdCount.error) {
        $('statWallets').textContent = 'Unavailable';
        console.error('USD wallet count error:', usdCount.error);
      } else {
        $('statWallets').textContent = Number.isFinite(usdCount.count) ? usdCount.count : 'Unavailable';
      }
    }
    renderWallets(byId);
    fillWalletSelect();
    renderTransactions();
    const messages = [balanceError ? 'Wallets loaded; balance view unavailable: ' + balanceError.message : `${wallets.length} wallet(s) loaded.`];
    if (ownerProfileErrors.length) messages.push('Some wallet owner profiles could not be loaded; unmatched wallets are shown as Unknown customer.');
    feedback('walletsFeedback', messages.join(' '), balanceError || ownerProfileErrors.length ? 'error' : '');
  }

  function renderWallets(byId = balancesByWallet) {
    const body = $('walletsBody');
    if (!body) return;
    const q = ($('walletSearch')?.value || '').trim().toLowerCase();
    const rows = wallets.filter(w => {
      const owner = ownerByUserId(w.user_id);
      return `${JSON.stringify(w)} ${JSON.stringify(byId.get(String(val(w, ['id', 'wallet_id']))) || {})} ${owner.name} ${owner.email}`.toLowerCase().includes(q);
    });
    body.innerHTML = rows.map(w => {
      const id = val(w, ['id', 'wallet_id']);
      const bal = byId.get(String(id)) || {};
      const currency = val(w, ['currency_code', 'currency']);
      const isUsd = String(currency).trim().toUpperCase() === 'USD';
      const owner = ownerByUserId(w.user_id);
      return `<tr><td class="user-id">${esc(id)}</td><td class="user-id">${esc(val(w, ['user_id']))}</td><td>${esc(owner.name)}</td><td>${esc(owner.email)}</td><td><span class="pill">${esc(currency)}</span></td><td>${esc(money(val(bal, ['balance', 'available_balance', 'total_balance']), currency === '—' ? '' : currency))}</td><td>${esc(dateText(val(w, ['created_at'])))}</td><td>${isUsd ? `<button class="btn small-btn" data-wallet="${esc(id)}">Adjust</button>` : '<span class="status">USD only</span>'}</td></tr>`;
    }).join('') || '<tr><td colspan="8" class="empty">No matching wallets.</td></tr>';
  }

  async function loadDepositAdjustmentHistory() {
    const body = $('depositAdjustmentsBody');
    if (!body) return;
    body.innerHTML = '<tr><td colspan="6" class="empty">Loading adjustments…</td></tr>';
    const { data, error } = await db
      .from('admin_deposit_adjustments')
      .select('id,user_id,direction,amount,reason,created_by,created_at')
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) {
      body.innerHTML = `<tr><td colspan="6" class="empty">${esc(error.message)}</td></tr>`;
      feedback('depositAdjustmentFeedback', `Could not load deposit adjustment history: ${error.message}`, 'error');
      return;
    }
    const adjustments = data || [];
    body.innerHTML = adjustments.map(adjustment => {
      const owner = ownerByUserId(adjustment.user_id, adjustment.user_id);
      const direction = adjustment.direction === 'credit' ? 'Added to deposit' : 'Reduced deposit';
      return `<tr><td>${esc(dateText(adjustment.created_at))}</td><td>${esc(owner.name)}<br><span class="user-id">${esc(owner.email)}</span></td><td>${esc(direction)}</td><td>${esc(money(adjustment.amount, 'USD'))}</td><td>${esc(adjustment.reason)}</td><td class="user-id">${esc(adjustment.created_by)}</td></tr>`;
    }).join('') || '<tr><td colspan="6" class="empty">No manual deposit adjustments yet.</td></tr>';
  }

  function fillWalletSelect() {
    const select = $('adjustWallet');
    if (!select) return;
    const selected = select.value;
    usdWallets = wallets.filter(w => String(val(w, ['currency_code', 'currency'])).trim().toUpperCase() === 'USD');
    const options = usdWallets.map(w => {
      const id = val(w, ['id', 'wallet_id']);
      const owner = ownerByUserId(w.user_id);
      const option = document.createElement('option');
      option.value = String(id);
      option.textContent = `USD · ${owner.name} · ${owner.email} · ${id}`;
      option.dataset.dropdownName = owner.name;
      option.dataset.dropdownEmail = owner.email;
      option.dataset.dropdownId = String(id);
      option.dataset.dropdownPrefix = 'USD';
      return option;
    });
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Choose a USD wallet…';
    select.replaceChildren(placeholder, ...options);
    if (selected && usdWallets.some(w => String(val(w, ['id', 'wallet_id'])) === selected)) select.value = selected;
    else select.value = '';
  }

  async function loadTransactions() {
    const body = $('transactionsBody');
    if (body) body.innerHTML = '<tr><td colspan="8" class="empty">Loading…</td></tr>';
    const [transactionsResult, countResult] = await Promise.all([
      db.from('wallet_transactions').select('*').order('created_at', { ascending: false }).limit(300),
      db.from('wallet_transactions').select('*', { count: 'exact', head: true })
    ]);
    const { data, error } = transactionsResult;
    if (error) {
      if (body) body.innerHTML = `<tr><td colspan="8" class="empty">${esc(error.message)}</td></tr>`;
      feedback('transactionsFeedback', 'Could not load ledger entries.', 'error');
      return;
    }
    transactions = data || [];
    if ($('statTransactions')) {
      if (countResult.error) {
        $('statTransactions').textContent = 'Unavailable';
        console.error('Wallet transaction count error:', countResult.error);
        feedback('transactionsFeedback', 'Transactions loaded, but the exact total ledger count is unavailable.', 'error');
      } else {
        $('statTransactions').textContent = Number.isFinite(countResult.count) ? countResult.count : 'Unavailable';
      }
    }
    renderTransactions();
    feedback('transactionsFeedback', 'Showing up to 300 most recent ledger entries.');
  }

  function renderTransactions() {
    const body = $('transactionsBody');
    if (!body) return;
    const q = ($('transactionSearch')?.value || '').trim().toLowerCase();
    const walletById = new Map(wallets.map(w => [String(val(w, ['id', 'wallet_id'])), w]));
    const rows = transactions.map(t => {
      const wallet = walletById.get(String(val(t, ['wallet_id']))) || {};
      const userId = val(wallet, ['user_id']);
      const currency = val(wallet, ['currency_code', 'currency']);
      return { t, userId, currency };
    }).filter(({ t, userId, currency }) => `${JSON.stringify(t)} ${userId} ${currency}`.toLowerCase().includes(q));
    body.innerHTML = rows.map(({ t, userId, currency }) => `<tr><td>${esc(dateText(val(t, ['created_at'])))}</td><td class="user-id">${esc(userId)}</td><td class="user-id">${esc(val(t, ['wallet_id']))}</td><td>${esc(val(t, ['transaction_type', 'type']))}</td><td>${esc(val(t, ['direction']))}</td><td>${esc(money(val(t, ['amount']), currency === '—' ? '' : currency))}</td><td>${esc(val(t, ['description']))}</td><td class="user-id">${esc(val(t, ['created_by']))}</td></tr>`).join('') || '<tr><td colspan="8" class="empty">No matching transactions.</td></tr>';
  }

  async function loadDeposits() {
    const body = $('depositsBody');
    if (!body) return;
    body.innerHTML = '<div class="deposit-empty"><strong>Loading deposits…</strong>Review data is being refreshed.</div>';
    const { data, error } = await db
      .from('deposits')
      .select('id,user_id,currency,network,amount,credited_amount,admin_note,status,tx_ref,created_at,evidence_path,destination_account')
      .in('status', ['pending', 'confirmed', 'rejected'])
      .order('created_at', { ascending: false })
      .limit(300);
    if (error) {
      body.innerHTML = `<div class="deposit-empty"><strong>Could not load deposits</strong>${esc(error.message)}</div>`;
      feedback('depositsFeedback', 'Could not load deposits. Admin deposit-read permission may be missing.', 'error');
      return;
    }
    pendingDeposits = data || [];
    const ownerProfileErrors = await fetchMissingOwnerProfiles(pendingDeposits.map(deposit => deposit.user_id));
    renderDeposits();
    feedback('depositsFeedback', `${pendingDeposits.length} deposit(s) loaded${ownerProfileErrors.length ? '; some customer names could not be loaded' : ''}.`, ownerProfileErrors.length ? 'error' : '');
  }

  function renderDeposits() {
    const body = $('depositsBody');
    if (!body) return;
    if (!pendingDeposits.length) {
      if ($('depositReviewCount')) $('depositReviewCount').textContent = '0 deposits';
      body.innerHTML = '<div class="deposit-empty"><strong>No deposit requests</strong>There are no pending, confirmed, or rejected deposits.</div>';
      return;
    }
    const counts = { pending: 0, confirmed: 0, rejected: 0 };
    const groups = { pending: [], confirmed: [], rejected: [] };
    for (const deposit of pendingDeposits) {
      const status = ['pending', 'confirmed', 'rejected'].includes(String(deposit.status)) ? String(deposit.status) : 'pending';
      counts[status]++;
      groups[status].push(deposit);
    }
    if ($('depositReviewCount')) $('depositReviewCount').textContent = `${counts.pending} pending · ${counts.confirmed} confirmed · ${counts.rejected} rejected`;
    const labels = { pending: 'Pending review', confirmed: 'Confirmed deposits', rejected: 'Rejected deposits' };
    body.innerHTML = ['pending', 'confirmed', 'rejected'].map(status => {
      const deposits = groups[status];
      if (!deposits.length) return '';
      return `<section class="deposit-review-section"><div class="deposit-review-heading"><h4>${labels[status]}</h4><span>${deposits.length} ${deposits.length === 1 ? 'deposit' : 'deposits'}</span></div><div class="deposit-review-grid">${deposits.map(d => renderDepositCard(d)).join('')}</div></section>`;
    }).join('');
  }

  function renderDepositCard(d) {
    const owner = ownerByUserId(d.user_id);
    const status = String(d.status || 'pending').toLowerCase();
    const destinationLabel = ({ trading: 'Trading Balance', holding: 'Holding Balance', staking: 'Staking Balance' })[d.destination_account] || 'Trading Balance';
    const approvalState = status === 'confirmed' ? 'Approved' : status === 'rejected' ? 'Rejected' : 'Awaiting approval';
    const approvalClass = approvalState === 'Approved' ? 'approved' : approvalState === 'Rejected' ? 'rejected' : 'awaiting';
    const decisionSteps = `<div class="deposit-progress-step"><span class="deposit-progress-name">Status</span><span class="deposit-progress-state ${approvalClass}">${esc(approvalState)}</span></div>${status === 'confirmed' && d.credited_amount != null ? `<div class="deposit-progress-step"><span class="deposit-progress-name">Credited USD</span><span class="deposit-progress-state approved">${esc(money(d.credited_amount, 'USD'))}</span></div>` : ''}${status !== 'pending' && d.admin_note ? `<div class="deposit-progress-step"><span class="deposit-progress-name">Admin note</span><span class="deposit-progress-state">${esc(d.admin_note)}</span></div>` : ''}`;
    let actions = '';
    if (status === 'pending') {
      actions = `${d.evidence_path ? `<button class="btn small-btn" type="button" data-view-deposit-evidence="${esc(d.id)}">View payment image</button>` : ''}<div class="deposit-admin-note"><label for="accept-amount-${esc(d.id)}">Manual USD amount to credit</label><input class="field" id="accept-amount-${esc(d.id)}" type="number" min="0.01" step="0.01" placeholder="0.00"></div><div class="deposit-admin-note"><label for="accept-note-${esc(d.id)}">Admin note (required)</label><input class="field" id="accept-note-${esc(d.id)}" maxlength="500" placeholder="Reason for manual approval"></div><button class="btn small-btn" type="button" style="text-align:center" data-accept-deposit="${esc(d.id)}">ACCEPT</button><div class="deposit-admin-note"><label for="reject-note-${esc(d.id)}">Admin rejection reason</label><input class="field" id="reject-note-${esc(d.id)}" maxlength="500" placeholder="Required to reject"></div><button class="btn small-btn danger deposit-reject-button" type="button" style="color:#fff;text-align:center" aria-label="REJECT DEPOSIT" data-reject-deposit="${esc(d.id)}">REJECT DEPOSIT</button>`;
    }
    return `<article class="deposit-review-card"><div class="deposit-card-head"><div class="deposit-card-customer"><strong>${esc(owner.name)}</strong><span>${esc(owner.email)}</span></div><span class="deposit-status ${esc(status)}">${esc(status)}</span></div><div class="deposit-card-summary"><div class="deposit-data"><span class="deposit-data-label">Deposit amount</span><span class="deposit-data-value deposit-amount-value">${esc(money(d.amount, d.currency))}</span></div><div class="deposit-data"><span class="deposit-data-label">Blockchain network</span><span class="deposit-data-value">${esc(d.network || '—')}</span></div><div class="deposit-data"><span class="deposit-data-label">Destination account</span><span class="deposit-data-value">${esc(destinationLabel)}</span></div><div class="deposit-data"><span class="deposit-data-label">Submitted</span><span class="deposit-data-value">${esc(dateText(d.created_at))}</span></div></div><div class="deposit-verification"><p class="deposit-verification-title">Admin decision</p><div class="deposit-progress">${decisionSteps}</div></div><div class="deposit-data" style="margin-top:12px"><span class="deposit-data-label">Transaction hash</span><div class="deposit-hash-row"><span class="deposit-data-value deposit-hash-value">${esc(d.tx_ref || '—')}</span>${d.tx_ref ? `<button class="btn secondary copy-deposit-hash" type="button" data-copy-deposit-hash="${esc(d.tx_ref)}">Copy</button>` : ''}</div></div><div class="deposit-card-actions">${actions}</div></article>`;
  }

  async function viewDepositEvidence(depositId, button) {
    const deposit = pendingDeposits.find(item => item.id === depositId);
    if (!deposit?.evidence_path) {
      feedback('depositsFeedback', 'Payment evidence is not attached to this deposit.', 'error');
      return;
    }
    button.disabled = true;
    button.textContent = 'Loading image…';
    try {
      const { data, error } = await db.storage.from('deposit-evidence').download(deposit.evidence_path);
      if (error) throw error;
      if (!(data instanceof Blob)) throw new Error('The evidence image response was invalid.');
      if (evidencePreviewUrl) URL.revokeObjectURL(evidencePreviewUrl);
      evidencePreviewUrl = URL.createObjectURL(data);
      $('depositEvidenceImage').src = evidencePreviewUrl;
      $('depositEvidenceModal').hidden = false;
      $('closeDepositEvidence').focus();
    } catch (err) {
      feedback('depositsFeedback', err.message || 'Could not load the payment evidence image.', 'error');
    } finally {
      button.disabled = false;
      button.textContent = 'View payment image';
    }
  }

  function closeDepositEvidence() {
    if (!$('depositEvidenceModal')) return;
    $('depositEvidenceModal').hidden = true;
    $('depositEvidenceImage').removeAttribute('src');
    if (evidencePreviewUrl) URL.revokeObjectURL(evidencePreviewUrl);
    evidencePreviewUrl = null;
  }

  async function acceptDepositManualUsd(depositId, button) {
    const deposit = pendingDeposits.find(d => d.id === depositId);
    const destinationLabel = ({ trading: 'Trading Balance', holding: 'Holding Balance', staking: 'Staking Balance' })[deposit?.destination_account] || 'Trading Balance';
    const amount = Number($('accept-amount-' + depositId)?.value);
    const note = $('accept-note-' + depositId)?.value.trim();
    if (!deposit || deposit.status !== 'pending') {
      feedback('depositsFeedback', 'Only a pending deposit can be accepted.', 'error');
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0 || Number(amount.toFixed(2)) !== amount) {
      feedback('depositsFeedback', 'Enter a positive USD amount with at most two decimal places.', 'error');
      return;
    }
    if (!note) {
      feedback('depositsFeedback', 'Enter an admin note before accepting this deposit.', 'error');
      return;
    }
    if (note.length > 500) {
      feedback('depositsFeedback', 'Admin note must be 500 characters or fewer.', 'error');
      return;
    }
    if (!button.dataset.idempotencyKey) button.dataset.idempotencyKey = crypto.randomUUID();
    if (!confirm(`Accept deposit ${depositId} and credit ${money(amount, 'USD')} to the customer's shared USD balance for ${destinationLabel}?\n\nAdmin note: ${note}`)) return;
    const card = button.closest('.deposit-review-card');
    const cardButtons = card ? card.querySelectorAll('[data-accept-deposit], [data-reject-deposit]') : [button];
    cardButtons.forEach(btn => { btn.disabled = true; });
    button.textContent = 'Accepting…';
    feedback('depositsFeedback', 'Submitting manual USD deposit acceptance…');
    try {
      const { data, error } = await db.rpc('admin_accept_deposit_manual_usd', {
        p_deposit_id: depositId,
        p_usd_amount: amount,
        p_admin_note: note,
        p_idempotency_key: button.dataset.idempotencyKey
      });
      if (error) throw error;
      if (!data?.success || data.status !== 'confirmed') throw new Error(data?.message || 'The database did not confirm deposit acceptance.');
      delete button.dataset.idempotencyKey;
      feedback('depositsFeedback', `${data.message || 'Deposit accepted.'} ${money(data.credited_amount, 'USD')} credited to the customer's shared USD balance.`, 'success');
      await loadDeposits();
      updateLastUpdated();
    } catch (err) {
      if (/idempotency key has already been used/i.test(err?.message || '')) delete button.dataset.idempotencyKey;
      feedback('depositsFeedback', err.message || 'Deposit acceptance failed. No success was assumed.', 'error');
      cardButtons.forEach(btn => { btn.disabled = false; });
      button.textContent = 'ACCEPT';
    }
  }

  async function rejectDeposit(depositId, button) {
    const note = $('reject-note-' + depositId)?.value.trim();
    if (!note) {
      feedback('depositsFeedback', 'Enter a clear reason before rejecting this deposit.', 'error');
      return;
    }
    if (!confirm(`Reject deposit ${depositId}? No wallet will be credited.\n\nReason: ${note}`)) return;
    const card = button.closest('.deposit-review-card');
    const cardButtons = card ? card.querySelectorAll('[data-accept-deposit], [data-reject-deposit]') : [button];
    cardButtons.forEach(btn => { btn.disabled = true; });
    button.textContent = 'Rejecting…';
    feedback('depositsFeedback', 'Submitting secure rejection…');
    try {
      const { data, error } = await db.rpc('admin_reject_crypto_deposit', { p_deposit_id: depositId, p_admin_note: note });
      if (error) throw error;
      if (!data?.success || data.status !== 'rejected' || data.credited !== false) throw new Error('The database did not confirm a rejection without credit.');
      feedback('depositsFeedback', 'Deposit rejected. No wallet was credited.', 'success');
      await loadDeposits();
      updateLastUpdated();
    } catch (err) {
      feedback('depositsFeedback', err.message || 'Rejection failed. No success was assumed.', 'error');
      cardButtons.forEach(btn => { btn.disabled = false; });
      button.textContent = 'REJECT DEPOSIT';
    }
  }

  async function loadWithdrawals() {
    const body = $('withdrawalsBody');
    if (!body) return;
    body.innerHTML = '<tr><td colspan="8" class="empty">Loading pending withdrawals…</td></tr>';
    const { data, error } = await db.from('withdrawals').select('*').eq('status', 'pending').order('created_at', { ascending: false }).limit(300);
    if (error) {
      body.innerHTML = `<tr><td colspan="8" class="empty">${esc(error.message)}</td></tr>`;
      feedback('withdrawalsFeedback', 'Could not load withdrawals.', 'error');
      return;
    }
    body.innerHTML = (data || []).map(w => `<tr><td>${esc(dateText(w.created_at))}</td><td class="user-id">${esc(w.id)}</td><td class="user-id">${esc(w.user_id)}</td><td>${esc(w.source_account)}</td><td>${esc(money(w.amount, w.currency_code))}</td><td class="user-id">${esc(w.destination_address)}</td><td><span class="pill">${esc(w.status)}</span></td><td><div style="display:flex;gap:6px"><button class="btn small-btn" data-w-approve="${esc(w.id)}">Approve</button><button class="btn small-btn danger" data-w-reject="${esc(w.id)}">Reject &amp; Refund</button></div></td></tr>`).join('') || '<tr><td colspan="8" class="empty">There are no pending withdrawals.</td></tr>';
    feedback('withdrawalsFeedback', `${(data || []).length} pending withdrawal(s) loaded.`);
  }

  async function reviewWithdrawal(id, decision, button) {
    const note = decision === 'rejected' ? prompt('Enter rejection reason (optional):') : null;
    if (decision === 'rejected' && note === null) return;
    if (!confirm(`${decision === 'approved' ? 'Approve' : 'Reject & refund'} withdrawal ${id}?`)) return;
    const rowButtons = button.closest('tr')?.querySelectorAll('button') || [button];
    rowButtons.forEach(btn => { btn.disabled = true; });
    feedback('withdrawalsFeedback', 'Submitting review…');
    try {
      const { data, error } = await db.rpc('admin_review_withdrawal', { p_withdrawal_id: id, p_decision: decision, p_admin_note: note });
      if (error) throw error;
      if (!data?.success) throw new Error(data?.message || 'Withdrawal review could not be confirmed.');
      if (data.already_reviewed) {
        feedback('withdrawalsFeedback', `This withdrawal was already ${data.status || 'reviewed'}; no duplicate action was applied.`);
      } else {
        feedback('withdrawalsFeedback', decision === 'rejected' ? 'Withdrawal rejected and refunded to wallet.' : 'Withdrawal marked approved.', 'success');
      }
      await loadWithdrawals();
      updateLastUpdated();
    } catch (err) {
      feedback('withdrawalsFeedback', err.message || 'Review failed.', 'error');
      rowButtons.forEach(btn => { btn.disabled = false; });
    }
  }

  function formatTradeSymbol(symbol) {
    const normalized = String(symbol || '').toUpperCase();
    if (['BTC', 'ETH', 'SOL', 'DOGE', 'ADA', 'XRP', 'BNB'].includes(normalized)) return `${normalized}/USD`;
    if (/^[A-Z]{6}$/.test(normalized)) return `${normalized.slice(0, 3)}/${normalized.slice(3)}`;
    return normalized || '—';
  }

  function tradeSizeValue(trade) {
    const positionSize = Number(trade.position_size);
    if (trade.position_size !== null && trade.position_size !== undefined && trade.position_size !== '' && Number.isFinite(positionSize) && positionSize > 0) return positionSize;
    const notional = Number(trade.notional_usd);
    const entry = Number(trade.entry_price);
    const symbol = String(trade.symbol || '').toUpperCase();
    if (!symbol.endsWith('USD') && !symbol.endsWith('USDT') && !['BTC', 'ETH', 'SOL'].includes(symbol)) return null;
    return Number.isFinite(notional) && notional > 0 && Number.isFinite(entry) && entry > 0 ? notional / entry : null;
  }

  function formatTradeResult(value) {
    if (value === null || value === undefined || value === '') return '—';
    const amount = Number(value);
    if (!Number.isFinite(amount)) return '—';
    return `${amount >= 0 ? '+' : '-'}$${Math.abs(amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function tradeResultClass(value) {
    if (value === null || value === undefined || value === '') return '';
    const amount = Number(value);
    return Number.isFinite(amount) ? (amount >= 0 ? 'positive' : 'negative') : '';
  }

  async function loadTrades() {
    const body = $('tradesBody');
    if (!body) return;
    body.innerHTML = '<tr><td colspan="9" class="empty">Loading trades…</td></tr>';
    const { data, error } = await db
      .from('user_trades')
      .select('id,user_id,wallet_id,symbol,side,mode,amount_usd,notional_usd,position_size,display_amount,display_currency,leverage,entry_price,exit_price,pnl,status,opened_at,closed_at')
      .order('opened_at', { ascending: false })
      .limit(500);
    if (error) {
      body.innerHTML = `<tr><td colspan="9" class="empty">${esc(error.message)}</td></tr>`;
      feedback('tradesFeedback', 'Could not load trades. Admin trade-read permission may be missing.', 'error');
      return;
    }
    trades = data || [];
    const ownerProfileErrors = await fetchMissingOwnerProfiles(trades.map(trade => trade.user_id));
    const ownerLoadFailed = ownerProfileErrors.length > 0;
    renderTrades();
    feedback('tradesFeedback', `${trades.length} recent trade(s) loaded${ownerLoadFailed ? '; some customer names could not be loaded' : ''}.`, ownerLoadFailed ? 'error' : '');
  }

  function renderTrades() {
    const body = $('tradesBody');
    if (!body) return;
    const query = ($('tradeSearch')?.value || '').trim().toLowerCase();
    const rows = trades.filter(trade => {
      const status = String(trade.status || 'open').toLowerCase();
      const owner = ownerByUserId(trade.user_id);
      return (activeTradeFilter === 'all' || status === activeTradeFilter)
        && `${trade.id} ${trade.symbol} ${trade.side} ${owner.name} ${owner.email} ${trade.user_id}`.toLowerCase().includes(query);
    });
    body.innerHTML = rows.map(trade => {
      const owner = ownerByUserId(trade.user_id);
      const status = String(trade.status || 'open').toLowerCase() === 'closed' ? 'closed' : 'open';
      const direction = String(trade.side || '').toLowerCase() === 'sell' ? 'sell' : 'buy';
      const size = tradeSizeValue(trade);
      const sizeText = size === null ? '—' : size.toLocaleString(undefined, { maximumFractionDigits: 8 });
      const pnl = status === 'closed' ? `<span class="trade-result ${tradeResultClass(trade.pnl)}">${esc(formatTradeResult(trade.pnl))}</span>` : '<span class="muted">Open</span>';
      const canClose = Number.isFinite(Number(trade.entry_price)) && Number(trade.entry_price) > 0;
      const action = status === 'open'
        ? (canClose ? `<button class="btn small-btn" type="button" data-close-trade="${esc(trade.id)}">Close</button>` : '<span class="muted" title="A valid entry price is required to calculate the result.">Entry price unavailable</span>')
        : '<span class="muted">—</span>';
      return `<tr><td>${esc(dateText(trade.opened_at))}</td><td><span class="trade-customer-name">${esc(owner.name)}</span><span class="trade-customer-email">${esc(owner.email)}</span></td><td>${esc(formatTradeSymbol(trade.symbol))}<span class="trade-leverage">${esc(trade.leverage || 1)}x leverage</span></td><td><span class="trade-direction ${direction}">${direction.toUpperCase()}</span></td><td>${esc(sizeText)}</td><td>${esc(money(trade.entry_price, 'USD'))}</td><td>${pnl}</td><td><span class="trade-status ${status}">${status}</span></td><td>${action}</td></tr>`;
    }).join('') || '<tr><td colspan="9" class="empty">No trades match this filter.</td></tr>';
  }

  function openTradeDialog() {
    fillTradeUserSelect();
    feedback('tradeOpenFeedback', '');
    $('openTradeModal').hidden = false;
    $('tradeCustomer-dropdown-trigger').focus();
    renderTradeMarginPreview();
  }

  function closeOpenTradeDialog() {
    if ($('submitOpenTrade')?.disabled) return;
    if ($('openTradeModal')) $('openTradeModal').hidden = true;
  }

  function renderTradeMarginPreview() {
    if (!$('tradeMarginPreview')) return;
    const size = Number($('tradeSize').value);
    const price = Number($('tradeEntryPrice').value);
    if (!Number.isFinite(size) || size <= 0 || !Number.isFinite(price) || price <= 0) {
      $('tradeMarginPreview').textContent = 'Enter a size and entry price to preview required margin. Trades use 25x leverage.';
      return;
    }
    const notional = size * price;
    const margin = notional / 25;
    if (!Number.isFinite(notional) || !Number.isFinite(margin)) {
      $('tradeMarginPreview').textContent = 'The notional value is too large to calculate.';
      return;
    }
    $('tradeMarginPreview').textContent = `Notional: ${money(notional, 'USD')} · Estimated margin: ${money(margin, 'USD')} at 25x. Reserved from the customer's USD/USDT wallet.`;
  }

  function showCloseTradeDialog(trade) {
    if (!trade || String(trade.status).toLowerCase() !== 'open') {
      feedback('tradesFeedback', 'Only an open trade can be closed.', 'error');
      return;
    }
    if (!Number.isFinite(Number(trade.entry_price)) || Number(trade.entry_price) <= 0) {
      feedback('tradesFeedback', 'This trade has no valid entry price and cannot be closed safely.', 'error');
      return;
    }
    currentCloseTrade = trade;
    const size = tradeSizeValue(trade);
    $('closeTradeSummary').textContent = `${String(trade.side || '').toUpperCase()} ${size === null ? '' : size.toLocaleString(undefined, { maximumFractionDigits: 8 }) + ' '}${formatTradeSymbol(trade.symbol)} · Entry ${money(trade.entry_price, 'USD')} · ${trade.leverage || 1}x`;
    $('tradeExitPrice').value = '';
    $('tradeResultPreview').textContent = 'Enter a valid close price to preview.';
    $('tradeResultPreview').className = '';
    feedback('tradeCloseFeedback', '');
    $('closeTradeModal').hidden = false;
    $('tradeExitPrice').focus();
  }

  function estimateTradeResult(trade, exitPrice) {
    const entry = Number(trade.entry_price);
    const amount = Number(trade.amount_usd);
    const leverage = Number(trade.leverage || 1);
    if (!Number.isFinite(entry) || entry <= 0 || !Number.isFinite(amount) || amount <= 0 || !Number.isFinite(leverage) || leverage <= 0 || !Number.isFinite(exitPrice) || exitPrice <= 0) return null;
    const direction = String(trade.side).toLowerCase() === 'buy' ? 1 : -1;
    const result = amount * ((exitPrice - entry) / entry) * direction * leverage;
    return Number.isFinite(result) ? Math.sign(result) * Math.round(Math.abs(result) * 1e8) / 1e8 : null;
  }

  function renderCloseTradePreview() {
    const preview = $('tradeResultPreview');
    if (!preview) return;
    const price = Number($('tradeExitPrice').value);
    const pnl = currentCloseTrade ? estimateTradeResult(currentCloseTrade, price) : null;
    if (pnl === null) {
      preview.textContent = 'Enter a valid close price to preview.';
      preview.className = '';
      return;
    }
    preview.textContent = formatTradeResult(pnl);
    preview.className = `trade-result ${tradeResultClass(pnl)}`;
  }

  function closeCloseTradeDialog() {
    if ($('submitCloseTrade')?.disabled) return;
    if ($('closeTradeModal')) $('closeTradeModal').hidden = true;
    currentCloseTrade = null;
  }

  async function submitOpenTrade(event) {
    event.preventDefault();
    const userId = $('tradeCustomer').value;
    const symbol = $('tradeSymbol').value;
    const side = $('tradeSide').value;
    const size = Number($('tradeSize').value);
    const entryPrice = Number($('tradeEntryPrice').value);
    const button = $('submitOpenTrade');
    const customer = profiles.find(profile => String(profile.id) === userId && isActiveTradeCustomer(profile));
    if (!customer || !symbol || !['buy', 'sell'].includes(side) || !Number.isFinite(size) || size <= 0 || !Number.isFinite(entryPrice) || entryPrice <= 0 || !Number.isFinite(size * entryPrice)) {
      feedback('tradeOpenFeedback', 'Choose an active customer and enter a valid symbol, direction, size, and entry price.', 'error');
      return;
    }
    const notional = size * entryPrice;
    const margin = notional / 25;
    const customerName = ownerByUserId(userId).name;
    if (!confirm(`Open a ${side.toUpperCase()} ${formatTradeSymbol(symbol)} position for ${customerName}?\n\nSize: ${size.toLocaleString(undefined, { maximumFractionDigits: 8 })} units\nEntry price: ${money(entryPrice, 'USD')}\nNotional: ${money(notional, 'USD')}\nEstimated margin: ${money(margin, 'USD')} at 25x (debited from USD/USDT wallet)`)) return;
    if (!button.dataset.idempotencyKey) button.dataset.idempotencyKey = crypto.randomUUID();
    const fields = $('openTradeForm').querySelectorAll('input,select,button');
    fields.forEach(field => { field.disabled = true; });
    feedback('tradeOpenFeedback', 'Opening trade through the secure admin function…');
    try {
      const { data, error } = await db.rpc('admin_open_user_trade', {
        p_user_id: userId,
        p_symbol: symbol,
        p_side: side,
        p_size: size,
        p_entry_price: entryPrice,
        p_idempotency_key: button.dataset.idempotencyKey
      });
      if (error) throw error;
      if (!data?.success) throw new Error(data?.message || 'The database did not confirm the trade opening.');
      const message = data.idempotent
        ? 'This trade request had already been applied; no duplicate position was opened.'
        : `${side.toUpperCase()} ${formatTradeSymbol(symbol)} position opened for ${customerName}. ${money(data.margin_usd, data.currency || 'USD')} margin reserved from the ${data.currency || 'USD/USDT'} wallet at ${data.leverage || 25}x.`;
      $('openTradeModal').hidden = true;
      $('openTradeForm').reset();
      delete button.dataset.idempotencyKey;
      feedback('tradesFeedback', message, 'success');
      await loadTrades();
      updateLastUpdated();
    } catch (error) {
      feedback('tradeOpenFeedback', error.message || 'Trade opening failed. No success was assumed.', 'error');
    } finally {
      fields.forEach(field => { field.disabled = false; });
      renderTradeMarginPreview();
    }
  }

  async function submitCloseTrade(event) {
    event.preventDefault();
    const trade = currentCloseTrade;
    const exitPrice = Number($('tradeExitPrice').value);
    const button = $('submitCloseTrade');
    if (!trade || String(trade.status).toLowerCase() !== 'open' || !Number.isFinite(Number(trade.entry_price)) || Number(trade.entry_price) <= 0 || !Number.isFinite(exitPrice) || exitPrice <= 0) {
      feedback('tradeCloseFeedback', 'Choose an open trade and enter a valid close price.', 'error');
      return;
    }
    const preview = estimateTradeResult(trade, exitPrice);
    if (preview === null) {
      feedback('tradeCloseFeedback', 'The realized result could not be calculated from this trade.', 'error');
      return;
    }
    if (!confirm(`Close ${String(trade.side).toUpperCase()} ${formatTradeSymbol(trade.symbol)} at ${money(exitPrice, 'USD')}?\n\nEstimated realized result: ${formatTradeResult(preview)}\nThe database will calculate and credit the final payout.`)) return;
    button.disabled = true;
    feedback('tradeCloseFeedback', 'Closing trade through the secure admin function…');
    try {
      const { data, error } = await db.rpc('admin_close_user_trade', { p_trade_id: trade.id, p_exit_price: exitPrice });
      if (error) throw error;
      if (!data?.success) throw new Error(data?.message || 'The database did not confirm the trade close.');
      $('closeTradeModal').hidden = true;
      currentCloseTrade = null;
      const payoutCurrency = String(data.currency || 'USD').toUpperCase();
      if (data.already_closed) {
        feedback('tradesFeedback', 'This trade was already closed. The list has been refreshed.');
      } else {
        feedback('tradesFeedback', `Trade closed. Realized result: ${formatTradeResult(data.pnl)}; payout: ${money(data.payout, payoutCurrency)}.`, 'success');
      }
      await loadTrades();
      updateLastUpdated();
    } catch (error) {
      feedback('tradeCloseFeedback', error.message || 'Trade closing failed. No success was assumed.', 'error');
    } finally {
      button.disabled = false;
    }
  }

  function wirePage() {
    if ($('signalStrengthForm')) {
      const signalRange = $('signalStrengthRange');
      const signalValue = $('signalStrengthValue');
      const signalUser = $('signalStrengthUser');
      setSignalStrengthInputs(0);

      signalRange.addEventListener('input', () => {
        signalValue.value = signalRange.value;
      });
      signalValue.addEventListener('input', () => {
        const value = Math.min(100, Math.max(0, Number(signalValue.value) || 0));
        signalRange.value = String(value);
      });
      signalUser.addEventListener('change', () => {
        setSignalStrengthInputs(signalStrengthByUserId.get(signalUser.value) ?? 0);
      });
      $('signalStrengthForm').addEventListener('submit', async event => {
        event.preventDefault();
        const userId = signalUser.value;
        if (!userId) {
          feedback('signalStrengthFeedback', 'Choose a customer before saving a signal value.', 'error');
          return;
        }
        const value = Math.min(100, Math.max(0, Math.round(Number(signalValue.value) || 0)));
        setSignalStrengthInputs(value);
        const saveButton = $('saveSignalStrength');
        saveButton.disabled = true;
        try {
          const { error } = await db.from('customer_signal_strengths').upsert({
            user_id: userId,
            strength: value,
            updated_by: currentUser.id,
            updated_at: new Date().toISOString()
          }, { onConflict: 'user_id' });
          if (error) {
            feedback('signalStrengthFeedback', `Could not save this customer's signal strength: ${error.message}`, 'error');
            return;
          }
          signalStrengthByUserId.set(userId, value);
          renderUsers();
          feedback('signalStrengthFeedback', `Signal strength for ${ownerByUserId(userId, 'Customer').name} saved at ${value}%.`);
        } catch (error) {
          feedback('signalStrengthFeedback', error.message || 'Could not save the selected customer signal strength.', 'error');
        } finally {
          saveButton.disabled = false;
        }
      });
    }

    if ($('userSearch')) $('userSearch').addEventListener('input', renderUsers);
    if ($('refreshUsers')) $('refreshUsers').addEventListener('click', async () => { await loadUsers(); updateLastUpdated(); });
    if ($('usersBody')) {
      $('usersBody').addEventListener('click', async event => {
        const button = event.target.closest('[data-user-action]');
        if (!button || button.disabled) return;

        const userId = button.dataset.userId;
        const action = button.dataset.userAction;
        const profile = profiles.find(item => String(item.id) === userId);
        if (!profile || !['suspend', 'reactivate', 'delete'].includes(action)) {
          feedback('usersFeedback', 'The selected user action is invalid. Refresh the user list and try again.', 'error');
          return;
        }

        const name = ownerByUserId(userId, 'Customer').name;
        let suspensionReason = '';
        if (action === 'delete') {
          if (!confirm(`Permanently delete ${name} (${userId}) and all of this customer's account and financial records? This action is irreversible. Other customers' financial history will be retained.`)) return;
          if (prompt('This deletion is permanent and cannot be undone. Type DELETE to confirm.') !== 'DELETE') return;
        } else if (action === 'suspend') {
          suspensionReason = await requestSuspensionReason(name);
          if (!suspensionReason) return;
          if (!confirm(`Suspend ${name} (${userId})?\n\nReason: ${suspensionReason}`)) return;
        } else if (!confirm(`Reactivate ${name} (${userId})?`)) {
          return;
        }

        button.disabled = true;
        feedback('usersFeedback', `${action === 'delete' ? 'Permanently deleting' : action === 'suspend' ? 'Suspending' : 'Reactivating'} account…`);
        try {
          const { data, error } = await db.functions.invoke('admin-manage-user', {
            body: { user_id: userId, action, ...(action === 'suspend' ? { reason: suspensionReason } : {}) }
          });
          if (error) {
            let message = error.message || 'The account action failed.';
            if (error.context instanceof Response) {
              try {
                const responseBody = await error.context.clone().json();
                if (typeof responseBody?.error === 'string') message = responseBody.error;
              } catch (parseError) {
                console.warn('Could not read the account-action error response:', parseError);
              }
            }
            throw new Error(message);
          }
          if (data?.error) throw new Error(data.error);
          const refreshed = await loadUsers();
          feedback(
            'usersFeedback',
            refreshed
              ? `Account ${action === 'delete' ? 'permanently deleted' : action === 'suspend' ? 'suspended' : 'reactivated'} successfully.`
              : `Account ${action === 'delete' ? 'permanently deleted' : action === 'suspend' ? 'suspended' : 'reactivated'} successfully, but the user list could not be refreshed. Use Refresh Users to verify the latest status.`,
            refreshed ? 'success' : ''
          );
        } catch (error) {
          feedback('usersFeedback', error.message || 'The account action failed. No success was assumed.', 'error');
          button.disabled = false;
        }
      });
    }

    if ($('walletSearch')) $('walletSearch').addEventListener('input', () => renderWallets());
    if ($('transactionSearch')) $('transactionSearch').addEventListener('input', renderTransactions);
    if ($('refreshWallets')) $('refreshWallets').addEventListener('click', async () => { await loadWallets(); updateLastUpdated(); });
    if ($('refreshTransactions')) $('refreshTransactions').addEventListener('click', async () => { await loadTransactions(); updateLastUpdated(); });
    if ($('walletsBody')) {
      $('walletsBody').addEventListener('click', e => {
        const b = e.target.closest('[data-wallet]');
        if (!b) return;
        const wallet = usdWallets.find(w => String(val(w, ['id', 'wallet_id'])) === b.dataset.wallet);
        if (!wallet) {
          feedback('walletsFeedback', 'Only USD wallets can be selected for adjustment.', 'error');
          return;
        }
        location.assign(`admin-adjustments.html?wallet=${encodeURIComponent(b.dataset.wallet)}`);
      });
    }

    if ($('refreshDeposits')) $('refreshDeposits').addEventListener('click', async () => { await loadDeposits(); updateLastUpdated(); });
    if ($('refreshWithdrawals')) $('refreshWithdrawals').addEventListener('click', async () => { await loadWithdrawals(); updateLastUpdated(); });
    if ($('withdrawalsBody')) {
      $('withdrawalsBody').addEventListener('click', e => {
        const a = e.target.closest('[data-w-approve]');
        if (a && !a.disabled) { reviewWithdrawal(a.dataset.wApprove, 'approved', a); return; }
        const r = e.target.closest('[data-w-reject]');
        if (r && !r.disabled) reviewWithdrawal(r.dataset.wReject, 'rejected', r);
      });
    }
    if ($('depositsBody')) {
      const clearDepositIdempotency = e => {
        const accept = e.target.closest('.deposit-review-card')?.querySelector('[data-accept-deposit]');
        if (accept) delete accept.dataset.idempotencyKey;
      };
      $('depositsBody').addEventListener('input', clearDepositIdempotency);
      $('depositsBody').addEventListener('change', clearDepositIdempotency);
      $('depositsBody').addEventListener('click', async e => {
        const copy = e.target.closest('[data-copy-deposit-hash]');
        if (copy) {
          const hash = copy.dataset.copyDepositHash;
          try {
            await navigator.clipboard.writeText(hash);
            copy.textContent = 'Copied';
            setTimeout(() => { copy.textContent = 'Copy'; }, 1200);
          } catch (_) {
            feedback('depositsFeedback', 'Could not copy transaction hash. Select the hash manually.', 'error');
          }
          return;
        }
        const evidence = e.target.closest('[data-view-deposit-evidence]');
        if (evidence && !evidence.disabled) { viewDepositEvidence(evidence.dataset.viewDepositEvidence, evidence); return; }
        const accept = e.target.closest('[data-accept-deposit]');
        if (accept && !accept.disabled) { acceptDepositManualUsd(accept.dataset.acceptDeposit, accept); return; }
        const reject = e.target.closest('[data-reject-deposit]');
        if (reject && !reject.disabled) rejectDeposit(reject.dataset.rejectDeposit, reject);
      });
    }
    if ($('closeDepositEvidence')) $('closeDepositEvidence').addEventListener('click', closeDepositEvidence);
    if ($('depositEvidenceModal')) $('depositEvidenceModal').addEventListener('click', e => { if (e.target === $('depositEvidenceModal')) closeDepositEvidence(); });

    if ($('refreshTrades')) $('refreshTrades').addEventListener('click', async () => { await loadTrades(); updateLastUpdated(); });
    if ($('newTradeButton')) $('newTradeButton').addEventListener('click', openTradeDialog);
    if ($('openTradeForm')) {
      $('openTradeForm').addEventListener('submit', submitOpenTrade);
      $('openTradeForm').addEventListener('input', () => { delete $('submitOpenTrade').dataset.idempotencyKey; });
      $('openTradeForm').addEventListener('change', () => { delete $('submitOpenTrade').dataset.idempotencyKey; });
    }
    if ($('tradeSize')) $('tradeSize').addEventListener('input', renderTradeMarginPreview);
    if ($('tradeEntryPrice')) $('tradeEntryPrice').addEventListener('input', renderTradeMarginPreview);
    if ($('tradeSearch')) $('tradeSearch').addEventListener('input', renderTrades);
    if ($('tradeExitPrice')) $('tradeExitPrice').addEventListener('input', renderCloseTradePreview);
    if ($('closeTradeForm')) $('closeTradeForm').addEventListener('submit', submitCloseTrade);
    document.querySelectorAll('[data-trade-filter]').forEach(button => {
      button.addEventListener('click', () => {
        activeTradeFilter = button.dataset.tradeFilter;
        document.querySelectorAll('[data-trade-filter]').forEach(filter => {
          filter.classList.toggle('active', filter === button);
          filter.setAttribute('aria-pressed', String(filter === button));
        });
        renderTrades();
      });
    });
    if ($('tradesBody')) {
      $('tradesBody').addEventListener('click', event => {
        const button = event.target.closest('[data-close-trade]');
        if (!button) return;
        const trade = trades.find(item => String(item.id) === button.dataset.closeTrade);
        showCloseTradeDialog(trade);
      });
    }
    if ($('dismissOpenTrade')) $('dismissOpenTrade').addEventListener('click', closeOpenTradeDialog);
    if ($('cancelOpenTrade')) $('cancelOpenTrade').addEventListener('click', closeOpenTradeDialog);
    if ($('openTradeModal')) $('openTradeModal').addEventListener('click', event => { if (event.target === $('openTradeModal')) closeOpenTradeDialog(); });
    if ($('dismissCloseTrade')) $('dismissCloseTrade').addEventListener('click', closeCloseTradeDialog);
    if ($('cancelCloseTrade')) $('cancelCloseTrade').addEventListener('click', closeCloseTradeDialog);
    if ($('closeTradeModal')) $('closeTradeModal').addEventListener('click', event => { if (event.target === $('closeTradeModal')) closeCloseTradeDialog(); });

    if ($('profitForm')) {
      $('profitForm').addEventListener('input', () => { delete $('submitProfit').dataset.idempotencyKey; });
      $('profitForm').addEventListener('change', () => { delete $('submitProfit').dataset.idempotencyKey; });
      $('profitForm').addEventListener('submit', async e => {
        e.preventDefault();
        const userId = $('profitUser').value;
        const direction = $('profitDirection').value;
        const amount = Number($('profitAmount').value);
        const reason = $('profitReason').value.trim();
        const button = $('submitProfit');
        if (!userId || !['credit', 'debit'].includes(direction) || !Number.isFinite(amount) || amount <= 0 || Number(amount.toFixed(2)) !== amount || !reason || reason.length > 500) {
          feedback('profitFeedback', 'Choose a customer and valid adjustment, enter a positive USD amount with at most two decimal places, and provide a reason.', 'error');
          return;
        }
        const customerName = ownerByUserId(userId, userId).name;
        if (!confirm(`${direction === 'credit' ? 'Add' : 'Reduce'} profit by ${money(amount, 'USD')} for ${customerName}?\n\nReason: ${reason}`)) return;
        if (!button.dataset.idempotencyKey) button.dataset.idempotencyKey = crypto.randomUUID();
        const formFields = $('profitForm').querySelectorAll('input,select,textarea');
        formFields.forEach(field => { field.disabled = true; });
        button.disabled = true;
        feedback('profitFeedback', 'Submitting audited profit adjustment…');
        try {
          const { data, error } = await db.rpc('admin_adjust_customer_profit', {
            p_user_id: userId,
            p_direction: direction,
            p_amount: amount,
            p_reason: reason,
            p_idempotency_key: button.dataset.idempotencyKey
          });
          if (error) throw error;
          if (!data?.success) throw new Error(data?.message || 'The database did not confirm the profit adjustment.');
          feedback('profitFeedback', `${data.message || 'Profit adjustment recorded.'} Net recorded profit: ${money(data.net_profit, 'USD')}.`, 'success');
          $('profitAmount').value = '';
          $('profitReason').value = '';
          delete button.dataset.idempotencyKey;
          await loadWallets();
          updateLastUpdated();
        } catch (err) {
          feedback('profitFeedback', err.message || 'Profit adjustment failed. No success was assumed.', 'error');
        } finally {
          formFields.forEach(field => { field.disabled = false; });
          button.disabled = false;
        }
      });
    }

    if ($('depositAdjustmentForm')) {
      $('depositAdjustmentForm').addEventListener('input', () => { delete $('submitDepositAdjustment').dataset.idempotencyKey; });
      $('depositAdjustmentForm').addEventListener('change', () => { delete $('submitDepositAdjustment').dataset.idempotencyKey; });
      $('depositAdjustmentForm').addEventListener('submit', async event => {
        event.preventDefault();
        const userId = $('depositAdjustUser').value;
        const direction = $('depositAdjustDirection').value;
        const amount = Number($('depositAdjustAmount').value);
        const reason = $('depositAdjustReason').value.trim();
        const button = $('submitDepositAdjustment');
        if (!userId || !profiles.some(profile => String(profile.id) === userId)
          || !['credit', 'debit'].includes(direction)
          || !Number.isFinite(amount) || amount <= 0 || Number(amount.toFixed(2)) !== amount
          || !reason || reason.length > 500) {
          feedback('depositAdjustmentFeedback', 'Choose a customer and valid adjustment, enter a positive USD amount with at most two decimal places, and provide a reason.', 'error');
          return;
        }
        const customerName = ownerByUserId(userId, userId).name;
        const action = direction === 'credit' ? 'Add' : 'Reduce';
        if (!confirm(`${action} ${money(amount, 'USD')} to ${customerName}'s deposit balance?\n\nThis also changes their available USD wallet balance and creates an audited deposit adjustment.\n\nReason: ${reason}`)) return;
        if (!button.dataset.idempotencyKey) button.dataset.idempotencyKey = crypto.randomUUID();
        const formFields = $('depositAdjustmentForm').querySelectorAll('input,select,textarea');
        formFields.forEach(field => { field.disabled = true; });
        button.disabled = true;
        feedback('depositAdjustmentFeedback', 'Submitting audited deposit adjustment…');
        try {
          const { data, error } = await db.rpc('admin_adjust_customer_deposit', {
            p_user_id: userId,
            p_direction: direction,
            p_amount: amount,
            p_reason: reason,
            p_idempotency_key: button.dataset.idempotencyKey
          });
          if (error) throw error;
          if (!data?.success) throw new Error(data?.message || 'The database did not confirm the deposit adjustment.');
          feedback('depositAdjustmentFeedback', `${data.message || 'Deposit adjustment recorded.'} Updated USD wallet balance: ${money(data.new_balance, 'USD')}.`, 'success');
          $('depositAdjustAmount').value = '';
          $('depositAdjustReason').value = '';
          delete button.dataset.idempotencyKey;
          await Promise.all([loadWallets(), loadDepositAdjustmentHistory()]);
          updateLastUpdated();
        } catch (error) {
          feedback('depositAdjustmentFeedback', error.message || 'Deposit adjustment failed. No success was assumed. You can retry without risking a duplicate.', 'error');
        } finally {
          formFields.forEach(field => { field.disabled = false; });
          button.disabled = false;
        }
      });
    }

    if ($('adjustForm')) {
      $('adjustForm').addEventListener('input', () => { delete $('submitAdjustment').dataset.idempotencyKey; });
      $('adjustForm').addEventListener('change', () => { delete $('submitAdjustment').dataset.idempotencyKey; });
      $('adjustForm').addEventListener('submit', async e => {
        e.preventDefault();
        const walletId = $('adjustWallet').value;
        const direction = $('adjustDirection').value;
        const amount = Number($('adjustAmount').value);
        const description = $('adjustReason').value.trim();
        if (!walletId || !description || !Number.isFinite(amount) || amount <= 0) {
          feedback('adjustFeedback', 'Select a USD wallet and enter a valid amount and reason.', 'error');
          return;
        }
        const wallet = usdWallets.find(w => String(val(w, ['id', 'wallet_id'])) === walletId);
        if (!wallet) {
          feedback('adjustFeedback', 'Only USD wallets can be adjusted.', 'error');
          $('adjustWallet').value = '';
          return;
        }
        const currency = String(val(wallet, ['currency_code', 'currency'])).trim().toUpperCase();
        if (currency !== 'USD') {
          feedback('adjustFeedback', 'Only USD wallets can be adjusted.', 'error');
          $('adjustWallet').value = '';
          return;
        }
        const decimals = 2;
        if (Number(amount.toFixed(decimals)) !== amount) {
          feedback('adjustFeedback', `This currency accepts at most ${decimals} decimal places.`, 'error');
          return;
        }
        const action = direction === 'credit' ? 'ADD TO TOTAL' : 'REDUCE TOTAL';
        if (!confirm(`${action}: ${money(amount, currency)} for wallet ${walletId}?\n\nReason: ${description}`)) return;
        const button = $('submitAdjustment');
        if (!button.dataset.idempotencyKey) button.dataset.idempotencyKey = crypto.randomUUID();
        const formFields = $('adjustForm').querySelectorAll('input,select,textarea');
        formFields.forEach(field => { field.disabled = true; });
        button.disabled = true;
        feedback('adjustFeedback', 'Submitting audited total adjustment…');
        try {
          const { data, error } = await db.rpc('admin_adjust_wallet', {
            p_wallet_id: walletId,
            p_direction: direction,
            p_amount: amount,
            p_description: description,
            p_idempotency_key: button.dataset.idempotencyKey
          });
          if (error) throw error;
          if (!data?.success) throw new Error(data?.message || 'The database did not confirm the balance adjustment.');
          const balanceMessage = Number.isFinite(Number(data.new_balance))
            ? ` Updated total: ${money(Number(data.new_balance), currency)}.`
            : '';
          feedback('adjustFeedback', `${data.message || 'Total adjustment recorded.'}${balanceMessage}`, 'success');
          $('adjustAmount').value = '';
          $('adjustReason').value = '';
          delete button.dataset.idempotencyKey;
          await loadWallets();
          updateLastUpdated();
        } catch (err) {
          feedback('adjustFeedback', err.message || 'Adjustment failed. No success was assumed. You can retry without risking a duplicate.', 'error');
        } finally {
          formFields.forEach(field => { field.disabled = false; });
          button.disabled = false;
        }
      });
    }

    if ($('adminMenuToggle')) {
      $('adminMenuToggle').addEventListener('click', () => {
        setAdminMenuOpen($('adminMenuToggle').getAttribute('aria-expanded') !== 'true');
      });
    }
    if ($('adminNav')) {
      $('adminNav').addEventListener('click', e => {
        if (e.target.closest('a')) setAdminMenuOpen(false);
      });
    }
    document.addEventListener('click', e => {
      if ($('adminNav') && $('adminMenuToggle') && !$('adminNav').contains(e.target) && !$('adminMenuToggle').contains(e.target)) {
        setAdminMenuOpen(false);
      }
    });
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      if ($('adminMenuToggle')?.getAttribute('aria-expanded') === 'true') {
        setAdminMenuOpen(false);
        $('adminMenuToggle').focus();
      }
      if ($('depositEvidenceModal') && !$('depositEvidenceModal').hidden) closeDepositEvidence();
      if ($('openTradeModal') && !$('openTradeModal').hidden) closeOpenTradeDialog();
      if ($('closeTradeModal') && !$('closeTradeModal').hidden) closeCloseTradeDialog();
    });
    window.matchMedia('(min-width: 861px)').addEventListener('change', () => setAdminMenuOpen(false));

    if ($('logoutBtn')) {
      $('logoutBtn').addEventListener('click', async () => {
        const { error } = await db.auth.signOut();
        if (error) { alert(error.message); return; }
        location.replace('admin-login.html');
      });
    }
  }

  async function refreshCurrentPage() {
    if (PAGE_KEY === 'overview' && ($('statCurrencies') || $('statCurrenciesNote'))) {
      const countryCurrencies = window.SYNERGY_COUNTRY_CURRENCIES || {};
      const unsupported = new Set(window.SYNERGY_UNSUPPORTED_FX_CURRENCIES || []);
      const supportedCount = new Set(
        Object.values(countryCurrencies).filter(code => code && !unsupported.has(code))
      ).size;
      if (supportedCount > 0) {
        if ($('statCurrencies')) $('statCurrencies').textContent = `${supportedCount} FX`;
        if ($('statCurrenciesNote')) $('statCurrenciesNote').textContent = 'Converted per user location · USD / USDT ledger';
      }
    }
    const loaders = {
      overview: [loadUsers, loadWallets, loadTransactions],
      users: [loadUsers],
      finance: [loadWallets, loadTransactions],
      requests: [loadDeposits, loadWithdrawals],
      trading: [loadUsers, loadTrades],
      adjustments: [loadUsers, loadWallets]
    };
    const tasks = loaders[PAGE_KEY] || [];
    await Promise.all(tasks.map(loader => loader()));
    if (PAGE_KEY === 'adjustments') {
      await loadDepositAdjustmentHistory();
      const requestedWallet = new URLSearchParams(location.search).get('wallet');
      if (requestedWallet && $('adjustWallet')) {
        if (usdWallets.some(wallet => String(val(wallet, ['id', 'wallet_id'])) === requestedWallet)) {
          $('adjustWallet').value = requestedWallet;
          $('adjustWallet').dispatchEvent(new Event('change', { bubbles: true }));
          feedback('adjustFeedback', 'USD wallet selected. Confirm the amount and reason before submitting.');
        } else {
          feedback('adjustFeedback', 'The requested wallet is not available for adjustment.', 'error');
        }
      }
    }
    updateLastUpdated();
  }

  async function init() {
    const { data, error } = await db.auth.getSession();
    if (error || !data.session?.user) {
      showGate('You need to sign in first. Redirecting to login…');
      setTimeout(() => location.replace('admin-login.html'), 1000);
      return;
    }
    currentUser = data.session.user;
    if ($('adminEmail')) $('adminEmail').textContent = currentUser.email || currentUser.id;
    const { data: roleRows, error: roleError } = await db
      .from('admin_roles')
      .select('role,active')
      .eq('user_id', currentUser.id)
      .eq('active', true)
      .in('role', ['admin', 'super_admin'])
      .limit(1);
    if (roleError) {
      showGate('Admin role check failed: ' + roleError.message + ' | Code: ' + (roleError.code || 'unknown'));
      console.error('Admin role check error:', roleError);
      return;
    }
    if (!roleRows?.length) {
      showGate('Access denied. This account does not have an active administrator role.');
      return;
    }
    showApp();
    await refreshCurrentPage();
    startAdminIdleTimeout();
    db.auth.onAuthStateChange(event => {
      if (event === 'SIGNED_OUT') location.replace('admin-login.html');
    });
  }

  mountShell();
  initThemeToggle();
  wirePage();
  init().catch(err => showGate('Admin page could not initialize: ' + (err.message || String(err))));
})();
