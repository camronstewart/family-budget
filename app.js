(() => {
  'use strict';

  const SESSION_KEY = 'fb_session_v1';
  const BUDGET_CACHE_KEY = 'fb_budget_cache_v1';
  const CFG = window.BUDGET_CONFIG || {};

  const state = {
    session: localStorage.getItem(SESSION_KEY) || '',
    month: currentMonthLocal(),
    data: null,
    filterCategory: '',
    filterExcluded: false,
    filterNeedsReview: false,
    logSelectedCategory: '',
    editingTx: null,
    deleteConfirmArmed: false,
    editingTargetBucket: null,
    targetScope: 'default',
    txSelectedCategory: '',
    editingFund: null,
    fundIcon: 'piggy',
    fundDeleteArmed: false,
    adjustingFund: null,
    fundAdjustMode: 'deposit',
    fundUseMode: 'spend',
    logType: 'expense',
    splitCat1: '',
    splitCat2: '',
    sweepSplit: false,
    sweepFundId: '',
    incomeMode: 'actual',
    loading: false,
    view: 'month',
    tab: 'budget',
    savingsAccountId: 'schwab_family',
    fundAccountId: '',
    txSelectedFundId: '',
    pendingFundMatch: null,
    moveSelected: {},
    moveTargets: true,
    moveRequestId: '',
    applyingMoves: false,
    refundCategory: '',
    spendView: 'all',
    incomeExpanded: false,
    txEditType: 'expense',
    fundAlreadyInSavingsTouched: false
  };

  const SAVINGS_ACCOUNTS = [
    { account_id: 'schwab_family', name: 'Schwab Family Saving', is_manual: false, source: 'plaid' },
    { account_id: 'navy_federal', name: 'Navy Federal savings', is_manual: false, source: 'plaid' },
    { account_id: 'fold_reserve', name: 'Fold Reserve', is_manual: true, source: 'manual' }
  ];
  const FUND_BAR_COLORS = ['#1c1917', '#78716c', '#d97706', '#2563eb', '#15803d'];

  const round2 = (n) => Math.round(Number(n || 0) * 100) / 100;
  const isIncomeTx = (tx) => !!tx && (tx.type === 'income' || String(tx.category || '').toLowerCase() === 'income');
  const isRefundTx = (tx) => !!tx && (tx.type === 'refund' || String(tx.exclude_reason || '').toLowerCase() === 'refund') && tx.excluded !== true;
  const needsReviewTx = (tx) => !!tx && tx.excluded === true && String(tx.exclude_reason || '').toLowerCase().indexOf('needs review:') === 0;
  const spendingBuckets = (buckets) => (buckets || []).filter((b) => String(b.category || '').toLowerCase() !== 'income' && String(b.category || '').toLowerCase() !== 'excluded');

  const CATEGORY_ICONS = {
    'Groceries': '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/></svg>',
    'Dining': '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3zm0 0v7"/></svg>',
    'Gas & Auto': '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 22V6a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16"/><path d="M3 11h12"/><path d="M15 7h2a2 2 0 0 1 2 2v7a2 2 0 0 0 2 2"/><path d="M2 22h14"/></svg>',
    'Bills & Home': '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9 21v-6h6v6"/></svg>',
    'Shopping & Family': '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>',
    'Fun & Trips': '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2L11 13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>',
    'Giving & Misc': '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>',
    'Medical': '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    'Utilities': '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/></svg>',
    'Insurance': '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 4v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7l8-4z"/></svg>',
    'Debt': '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 10h18"/></svg>',
    'Subscriptions': '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="14" rx="2"/><path d="M8 9h8M8 13h5"/></svg>',
    'Clothing': '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4l3 3 3-3 4 3-2 3v10H7V10L5 7l4-3z"/></svg>',
    'Gifts & Holidays': '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/></svg>'
  };

  const DEFAULT_ICON = '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg>';

  const $ = (id) => document.getElementById(id);

  const fmtWhole = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  const fmtCents = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });

  function formatMoney(n, forceCents) {
    const num = Number(n || 0);
    const safe = Object.is(num, -0) || Math.abs(num) < 0.0000001 ? 0 : num;
    if (forceCents || Math.abs(safe % 1) > 0.001) return fmtCents.format(safe);
    return fmtWhole.format(safe);
  }

  function isKnownSavingsAccount(id) {
    return SAVINGS_ACCOUNTS.some((account) => account.account_id === id);
  }

  function sanitizeBudgetData(data) {
    if (!data) return data;
    if (Array.isArray(data.savings_accounts)) {
      data.savings_accounts = data.savings_accounts.filter((account) => isKnownSavingsAccount(account.account_id));
    }
    if (Array.isArray(data.sinking_funds)) {
      data.sinking_funds = data.sinking_funds.map((fund) => {
        if (!fund || !fund.account_id || isKnownSavingsAccount(fund.account_id)) return fund;
        return Object.assign({}, fund, { account_id: '', account_name: '', account_is_manual: false });
      });
    }
    return data;
  }

  function readBudgetCache() {
    try {
      const raw = localStorage.getItem(BUDGET_CACHE_KEY);
      if (!raw) return { months: {} };
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : { months: {} };
    } catch (_) {
      return { months: {} };
    }
  }

  function writeBudgetCache(data) {
    if (!data || !data.month || !state.session) return;
    try {
      const cache = readBudgetCache();
      cache.months = cache.months || {};
      cache.months[data.month] = data;
      cache.saved_at = Date.now();
      localStorage.setItem(BUDGET_CACHE_KEY, JSON.stringify(cache));
    } catch (_) {}
  }

  function clearBudgetCache() {
    try { localStorage.removeItem(BUDGET_CACHE_KEY); } catch (_) {}
  }

  function restoreCachedBudget(month) {
    const cache = readBudgetCache();
    const data = cache.months && cache.months[month || state.month];
    if (!data || !data.summary) return false;
    applyBudgetData(data, { persist: false });
    return true;
  }

  function mutationBudget(res) {
    if (!res) return null;
    if (res.budget && res.budget.summary) return res.budget;
    if (res.summary && res.buckets && res.transactions) return res;
    return null;
  }

  let dataEpoch = 0;

  function applyBudgetData(data, options) {
    if (!data) return;
    state.data = sanitizeBudgetData(data);
    if (data.month) state.month = data.month;
    dataEpoch += 1;
    $('app-view').classList.remove('is-unloaded');
    renderAll();
    if (!options || options.persist !== false) writeBudgetCache(state.data);
  }

  function restoreScroll(scrollY) {
    window.scrollTo(0, scrollY);
    requestAnimationFrame(() => window.scrollTo(0, scrollY));
  }

  function applyMutationResult(res, options) {
    const budget = mutationBudget(res);
    if (budget) {
      applyBudgetData(budget);
      if (options && options.preserveScroll) restoreScroll(options.scrollY || window.scrollY);
      return Promise.resolve(budget);
    }
    return loadBudget(options);
  }

  function reloadBudgetKeepingScroll() {
    return loadBudget({ preserveScroll: true });
  }

  function applyMutationKeepingScroll(res) {
    const scrollY = window.scrollY;
    return applyMutationResult(res, { preserveScroll: true, scrollY: scrollY });
  }

  function setSaveStatus(message, kind) {
    const el = $('load-status');
    if (!el) return;
    if (!message) {
      if (!state.loading) el.hidden = true;
      return;
    }
    el.hidden = false;
    el.textContent = message;
    el.dataset.kind = kind || '';
  }

  function currentMonthLocal() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  }

  function todayLocal() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function shiftMonth(ym, delta) {
    const parts = ym.split('-').map(Number);
    const d = new Date(parts[0], parts[1] - 1 + delta, 1);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  }

  function formatMonthLabel(ym) {
    const parts = ym.split('-').map(Number);
    return new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric' }).format(new Date(parts[0], parts[1] - 1, 1));
  }

  function formatShortDate(iso) {
    if (!iso || iso.length < 10) return iso || '';
    const parts = iso.slice(0, 10).split('-').map(Number);
    return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(new Date(parts[0], parts[1] - 1, parts[2]));
  }

  let toastTimer = null;
  function showToast(message) {
    const el = $('toast');
    el.textContent = message;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 3800);
  }

  async function api(action, payload) {
    payload = payload || {};
    if (typeof window.__BUDGET_MOCK_API__ === 'function') {
      return window.__BUDGET_MOCK_API__(action, payload);
    }
    if (!CFG.WEB_APP_URL) {
      throw new Error('Backend URL is not configured yet.');
    }
    const body = Object.assign({ action: action }, payload);
    if (state.session && action !== 'auth.google') {
      body.session = state.session;
    }
    const resp = await fetch(CFG.WEB_APP_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body)
    });
    const json = await resp.json();
    if (!json.ok) {
      const code = json.error && json.error.code;
      const msg = (json.error && json.error.message) || 'Request failed';
      if (code === 'AUTH') {
        clearSession();
        showAuthView('Session expired. Please sign in again.');
      }
      throw new Error(msg);
    }
    return json.data;
  }

  function clearSession() {
    state.session = '';
    localStorage.removeItem(SESSION_KEY);
    clearBudgetCache();
  }

  function showAuthView(errMsg) {
    $('app-view').hidden = true;
    $('auth-view').hidden = false;
    $('config-warning').hidden = !!CFG.WEB_APP_URL || typeof window.__BUDGET_MOCK_API__ === 'function';
    const errEl = $('auth-error');
    if (errMsg) {
      errEl.textContent = errMsg;
      errEl.hidden = false;
    } else {
      errEl.hidden = true;
    }
    initGoogleSignIn();
  }

  function showAppView() {
    $('auth-view').hidden = true;
    $('app-view').hidden = false;
  }

  function initGoogleSignIn() {
    const wrap = $('gsi-button-wrap');
    if (!CFG.OAUTH_CLIENT_ID) return;
    if (!window.google || !window.google.accounts || !window.google.accounts.id) {
      setTimeout(initGoogleSignIn, 250);
      return;
    }
    wrap.innerHTML = '';
    window.google.accounts.id.initialize({
      client_id: CFG.OAUTH_CLIENT_ID,
      callback: async (response) => {
        try {
          $('auth-error').hidden = true;
          const res = await api('auth.google', {
            id_token: response.credential,
            device_label: navigator.userAgent.includes('iPhone') ? 'iPhone Safari' : 'Web'
          });
          state.session = res.session;
          localStorage.setItem(SESSION_KEY, res.session);
          showAppView();
          await loadBudget();
        } catch (err) {
          $('auth-error').textContent = err.message || 'Sign-in failed.';
          $('auth-error').hidden = false;
        }
      }
    });
    window.google.accounts.id.renderButton(wrap, {
      theme: 'outline',
      size: 'large',
      width: 280,
      text: 'signin_with',
      shape: 'pill'
    });
  }

  async function loadBudget(options) {
    const preserveScroll = !!(options && options.preserveScroll);
    const background = !!(options && options.background);
    const scrollY = preserveScroll ? window.scrollY : 0;
    $('month-label').textContent = formatMonthLabel(state.month);
    const refreshBtn = $('btn-refresh');
    refreshBtn.classList.add('is-spinning');
    state.loading = true;
    const hasVisibleMonth = !!(state.data && state.data.month === state.month);
    if (!hasVisibleMonth) restoreCachedBudget(state.month);
    const showingCached = !!(state.data && state.data.month === state.month);
    $('load-status').hidden = false;
    $('load-status').textContent = showingCached
      ? ('Updating ' + formatMonthLabel(state.month) + '…')
      : ('Loading ' + formatMonthLabel(state.month) + '…');
    $('load-error').hidden = true;
    const epoch = dataEpoch;
    try {
      const data = await api('budget.get', { month: state.month });
      if (epoch !== dataEpoch) return;
      applyBudgetData(data);
      if (preserveScroll || background || showingCached) restoreScroll(scrollY);
      else window.scrollTo(0, 0);
    } catch (err) {
      if (epoch !== dataEpoch) return;
      $('load-error-text').textContent = state.data
        ? ((err.message || 'Could not load this month.') + ' The last loaded month is still shown.')
        : (err.message || 'Could not load this month.');
      $('load-error').hidden = false;
      if (!state.data) $('app-view').classList.add('is-unloaded');
      showToast(err.message || 'Could not load budget');
    } finally {
      state.loading = false;
      $('load-status').hidden = true;
      refreshBtn.classList.remove('is-spinning');
    }
  }

  function renderAll() {
    if (!state.data) return;
    $('month-label').textContent = formatMonthLabel(state.data.month || state.month);
    renderSpendSummary();
    renderIncomePlan();
    renderPace();
    renderSweepRow();
    renderMoveReview();
    renderExcludedReview();
    renderBuckets(state.data.buckets || []);
    renderSinkingFunds(state.data.sinking_funds || []);
    renderTransactions(state.data.transactions || []);
    if (state.view === 'savings') renderSavingsOverview();
    if (state.view === 'savings-setup') renderSavingsSetup(false);
    if (state.view === 'moves') renderMovesScreen();
  }

  function viewApi() {
    return window.BudgetView;
  }

  function moneyCents(n) {
    return formatMoney(n, true);
  }

  function remainingLabel(planned, spent) {
    const left = viewApi().remainingAmount(planned, spent);
    return left < 0 ? moneyCents(Math.abs(left)) + ' over' : moneyCents(left);
  }

  function levelClass(level) {
    return 'lv-' + (level || 'green');
  }

  function monthName() {
    const ym = (state.data && state.data.month) || state.month;
    const parts = String(ym).split('-').map(Number);
    return new Intl.DateTimeFormat('en-US', { month: 'long' }).format(new Date(parts[0], parts[1] - 1, 1));
  }

  function setSpendView(view) {
    const next = view === 'planned' || view === 'spent' || view === 'remaining' ? view : 'all';
    state.spendView = next;
    document.querySelectorAll('#spend-view-toggle [data-spend-view]').forEach((btn) => {
      const on = btn.dataset.spendView === next;
      btn.setAttribute('aria-checked', on ? 'true' : 'false');
      btn.tabIndex = on ? 0 : -1;
    });
    if (state.data) {
      renderSpendSummary();
      renderBuckets(state.data.buckets || []);
    }
  }

  function renderSpendSummary() {
    const apiView = viewApi();
    const summary = (state.data && state.data.summary) || {};
    const month = apiView.monthSpendView((state.data && state.data.buckets) || [], summary);
    const savings = apiView.savingsView(summary);
    const view = state.spendView;
    const monthLabel = monthName();

    $('hero-caption').textContent = monthLabel + ' spending';
    document.body.dataset.spendView = view;

    const pctLabel = Math.round(month.ratio * 100) + '% of planned spent';
    const statusEl = $('hero-status');
    statusEl.textContent = pctLabel;
    statusEl.className = 'status-pill ' + levelClass(month.level);
    statusEl.hidden = view === 'planned';

    $('spend-tri').hidden = view !== 'all';
    $('spend-single').hidden = view === 'all';
    $('sum-planned').textContent = moneyCents(month.planned);
    $('sum-spent').textContent = moneyCents(month.spent);
    const remEl = $('sum-remaining');
    remEl.textContent = month.remaining < 0 ? moneyCents(Math.abs(month.remaining)) + ' over' : moneyCents(month.remaining);
    remEl.className = 'v tabular ' + levelClass(month.level) + '-text';

    if (view === 'planned') {
      $('single-total-label').textContent = 'Total planned';
      $('single-total-value').textContent = moneyCents(month.planned);
      $('single-total-value').className = 'v tabular';
    } else if (view === 'spent') {
      $('single-total-label').textContent = 'Total spent';
      $('single-total-value').textContent = moneyCents(month.spent);
      $('single-total-value').className = 'v tabular ' + levelClass(month.level) + '-text';
    } else if (view === 'remaining') {
      $('single-total-label').textContent = 'Total remaining';
      $('single-total-value').textContent = month.remaining < 0 ? moneyCents(Math.abs(month.remaining)) + ' over' : moneyCents(month.remaining);
      $('single-total-value').className = 'v tabular ' + levelClass(month.level) + '-text';
    }

    const showTrack = view !== 'planned';
    $('hero-progress-wrap').hidden = !showTrack;
    const width = apiView.progressWidth(month.spent, month.planned);
    const fillEl = $('hero-progress-fill');
    fillEl.style.width = width + '%';
    fillEl.className = 'progress-fill bar-' + month.level;
    $('hero-progress-wrap').setAttribute('aria-valuenow', String(Math.round(width)));

    const note = $('overspend-note');
    if (view !== 'planned' && month.overCategories.length) {
      note.hidden = false;
      note.innerHTML = '<span class="dot" aria-hidden="true"></span><span><strong></strong> <span class="note-copy"></span></span>';
      const text = apiView.overspendNote(month.overCategories, month.remaining);
      const strong = note.querySelector('strong');
      const copy = note.querySelector('.note-copy');
      const split = text.indexOf(': ');
      strong.textContent = split >= 0 ? text.slice(0, split + 1) : text;
      copy.textContent = split >= 0 ? text.slice(split + 2) : '';
    } else {
      note.hidden = true;
      note.textContent = '';
    }

    const otherNote = $('other-spend-note');
    if (month.otherSpent !== 0) {
      otherNote.hidden = false;
      otherNote.textContent = month.otherSpent > 0
        ? moneyCents(month.otherSpent) + ' of spending is not in a listed category and is included in the month total.'
        : moneyCents(Math.abs(month.otherSpent)) + ' of refunds or adjustments sit outside the listed categories and are included in the month total.';
    } else {
      otherNote.hidden = true;
      otherNote.textContent = '';
    }

    const sav = $('sav-val');
    if (view === 'planned') {
      sav.innerHTML = '<span class="sav-phrase"><strong>' + moneyCents(savings.planned) + '</strong> planned</span>';
    } else if (view === 'spent') {
      sav.innerHTML = '<span class="sav-phrase"><strong>' + moneyCents(savings.setAside) + '</strong> set aside</span>';
    } else if (view === 'remaining') {
      const savLeft = savings.remaining;
      sav.innerHTML = '<span class="sav-phrase"><strong>' + (savLeft < 0 ? moneyCents(Math.abs(savLeft)) + ' extra' : moneyCents(savLeft)) + '</strong></span>';
    } else {
      sav.innerHTML = '<span class="sav-phrase"><strong>' + moneyCents(savings.planned) + '</strong> planned</span> · <span class="sav-phrase"><strong>' + moneyCents(savings.setAside) + '</strong> set aside</span>';
    }
    $('btn-edit-savings').setAttribute('aria-label', 'Edit savings for this month. ' + sav.textContent);

    const left = Number(summary.left_to_spend || 0);
    const income = Number(summary.budgeted_income !== undefined ? summary.budgeted_income : (summary.income_total || 0));
    const assignedSavings = Number(summary.assigned_to_savings || 0);
    const spent = Number(summary.total_spent || 0);
    const amtEl = $('hero-amount');
    amtEl.textContent = left < 0 ? '-' + formatMoney(Math.abs(left)) : formatMoney(left);
    amtEl.className = 'plan-value tabular' + (left < 0 ? ' is-over' : ' is-ok');
    $('hero-spent-line').textContent = 'Income ' + formatMoney(income) + ' · Savings ' + formatMoney(assignedSavings) + ' · Spent ' + formatMoney(spent);
    $('hero-explain').textContent = 'Budgeted income − savings set aside − spent.';
    const compact = $('available-compact-amount');
    if (compact) {
      compact.textContent = left < 0 ? '-' + formatMoney(Math.abs(left)) : formatMoney(left);
      compact.className = 'tabular' + (left < 0 ? ' is-over' : '');
    }
  }

  function renderBuckets(buckets) {
    const container = $('buckets-list');
    const head = $('cat-col-head');
    container.innerHTML = '';
    if (head) {
      head.hidden = state.spendView !== 'all';
      container.appendChild(head);
    }

    const apiView = viewApi();
    const rows = apiView.displayedBuckets(buckets);
    const view = state.spendView;

    for (const b of rows) {
      const planned = Number(b.target || 0);
      const spent = Number(b.spent || 0);
      const level = apiView.spendLevel(spent, planned);

      const row = document.createElement('div');
      row.className = 'bucket-row cat-row' + (state.filterCategory === b.category ? ' is-filtered' : '');
      row.setAttribute('role', 'listitem');
      row.dataset.category = b.category;
      row.dataset.level = level;

      const line = document.createElement('div');
      line.className = 'cat-line';

      const mainBtn = document.createElement('button');
      mainBtn.type = 'button';
      mainBtn.className = 'bucket-main-btn';
      mainBtn.setAttribute('aria-pressed', state.filterCategory === b.category ? 'true' : 'false');
      mainBtn.setAttribute('aria-label', b.category + ', ' + moneyCents(planned) + ' planned, ' + moneyCents(spent) + ' spent, ' + remainingLabel(planned, spent) + ' remaining');
      mainBtn.addEventListener('click', () => {
        state.filterExcluded = false;
        state.filterNeedsReview = false;
        state.filterCategory = state.filterCategory === b.category ? '' : b.category;
        renderBuckets(state.data.buckets || []);
        renderTransactions(state.data.transactions || []);
        if (state.filterCategory) showTab('activity');
      });

      const iconWrap = document.createElement('span');
      iconWrap.className = 'bucket-icon cat-icon ' + levelClass(level);
      iconWrap.innerHTML = CATEGORY_ICONS[b.category] || DEFAULT_ICON;

      const nameEl = document.createElement('span');
      nameEl.className = 'bucket-name cat-name';
      nameEl.textContent = b.category;
      mainBtn.append(iconWrap, nameEl);

      const targetBtn = document.createElement('button');
      targetBtn.type = 'button';
      targetBtn.className = 'bucket-target-btn plan-btn tabular';
      targetBtn.textContent = moneyCents(planned);
      targetBtn.setAttribute('aria-label', 'Edit ' + b.category + ' planned amount');
      targetBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openTargetSheet(b);
      });

      line.appendChild(mainBtn);

      if (view === 'all') {
        const spentEl = document.createElement('span');
        spentEl.className = 'num tabular v-spent';
        spentEl.textContent = moneyCents(spent);
        const remEl = document.createElement('span');
        remEl.className = 'num rem tabular v-rem ' + levelClass(level) + '-text';
        remEl.textContent = remainingLabel(planned, spent);
        line.append(targetBtn, spentEl, remEl);
      } else if (view === 'planned') {
        targetBtn.classList.add('single-plan');
        line.appendChild(targetBtn);
      } else if (view === 'spent') {
        const spentEl = document.createElement('span');
        spentEl.className = 'single tabular v-spent ' + levelClass(level) + '-text';
        spentEl.textContent = moneyCents(spent);
        line.appendChild(spentEl);
      } else {
        const remEl = document.createElement('span');
        remEl.className = 'single tabular v-rem ' + levelClass(level) + '-text';
        remEl.textContent = remainingLabel(planned, spent);
        line.appendChild(remEl);
      }

      row.appendChild(line);

      if (view !== 'planned') {
        const track = document.createElement('div');
        track.className = 'progress-track cat-track';
        const fill = document.createElement('div');
        fill.className = 'progress-fill bar-' + level;
        fill.style.width = apiView.progressWidth(spent, planned) + '%';
        track.appendChild(fill);
        row.appendChild(track);
      }

      container.appendChild(row);
    }

    const summary = (state.data && state.data.summary) || {};
    const month = apiView.monthSpendView(buckets, summary);
    if (month.otherSpent !== 0) {
      const other = document.createElement('div');
      other.className = 'bucket-row cat-row other-spend-row';
      other.setAttribute('role', 'listitem');
      const line = document.createElement('div');
      line.className = 'cat-line';
      const name = document.createElement('span');
      name.className = 'cat-name other-name';
      name.textContent = 'Other spending';
      line.appendChild(name);
      const level = apiView.spendLevel(Math.max(0, month.otherSpent), 0);
      if (view === 'all') {
        const plan = document.createElement('span');
        plan.className = 'num tabular';
        plan.textContent = moneyCents(0);
        const spentEl = document.createElement('span');
        spentEl.className = 'num tabular';
        spentEl.textContent = moneyCents(month.otherSpent);
        const remEl = document.createElement('span');
        remEl.className = 'num rem tabular ' + levelClass(level) + '-text';
        remEl.textContent = remainingLabel(0, month.otherSpent);
        line.append(plan, spentEl, remEl);
      } else if (view === 'planned') {
        const plan = document.createElement('span');
        plan.className = 'single tabular';
        plan.textContent = moneyCents(0);
        line.appendChild(plan);
      } else if (view === 'spent') {
        const spentEl = document.createElement('span');
        spentEl.className = 'single tabular ' + levelClass(level) + '-text';
        spentEl.textContent = moneyCents(month.otherSpent);
        line.appendChild(spentEl);
      } else {
        const remEl = document.createElement('span');
        remEl.className = 'single tabular ' + levelClass(level) + '-text';
        remEl.textContent = remainingLabel(0, month.otherSpent);
        line.appendChild(remEl);
      }
      other.appendChild(line);
      container.appendChild(other);
    }
  }

  function renderTransactions(allTxs) {
    const chip = $('btn-clear-filter');
    if (state.filterNeedsReview) {
      $('filter-chip-label').textContent = 'Needs review';
      chip.hidden = false;
    } else if (state.filterExcluded) {
      $('filter-chip-label').textContent = 'Excluded';
      chip.hidden = false;
    } else if (state.filterCategory) {
      $('filter-chip-label').textContent = state.filterCategory;
      chip.hidden = false;
    } else {
      chip.hidden = true;
    }

    const filtered = state.filterNeedsReview
      ? allTxs.filter(needsReviewTx)
      : (state.filterExcluded
        ? allTxs.filter((t) => t.excluded === true)
        : (state.filterCategory
          ? allTxs.filter((t) => t.category === state.filterCategory)
          : allTxs));

    const listEl = $('tx-list');
    const emptyEl = $('tx-empty');
    listEl.innerHTML = '';

    if (!filtered.length) {
      listEl.hidden = true;
      emptyEl.hidden = false;
      return;
    }
    listEl.hidden = false;
    emptyEl.hidden = true;

    for (const tx of filtered) {
      const income = isIncomeTx(tx);
      const refund = isRefundTx(tx);
      const excluded = tx.excluded === true;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tx-row' + (excluded ? ' is-excluded' : '') + (income ? ' is-income' : '') + (refund ? ' is-refund' : '');
      btn.addEventListener('click', () => openTxSheet(tx));

      const info = document.createElement('span');
      info.className = 'tx-info';

      const desc = document.createElement('span');
      desc.className = 'tx-desc';
      desc.textContent = tx.description || tx.category;

      const meta = document.createElement('span');
      meta.className = 'tx-meta';
      const dateSpan = document.createElement('span');
      dateSpan.className = 'tabular';
      dateSpan.textContent = formatShortDate(tx.date);
      const pill = document.createElement('span');
      pill.className = 'tx-cat-pill' + (income ? ' tx-income-pill' : '');
      pill.textContent = income ? 'Income' : tx.category;
      meta.append(dateSpan, pill);
      if (refund) {
        const rfPill = document.createElement('span');
        rfPill.className = 'tx-cat-pill tx-refund-pill';
        rfPill.textContent = 'Refund';
        meta.appendChild(rfPill);
      }
      if (excluded) {
        const exPill = document.createElement('span');
        exPill.className = 'tx-cat-pill tx-excluded-pill';
        exPill.textContent = excludeReasonLabel(tx.exclude_reason);
        meta.appendChild(exPill);
      }
      if (tx.is_split) {
        const spPill = document.createElement('span');
        spPill.className = 'tx-cat-pill tx-split-pill';
        spPill.textContent = 'Split';
        meta.appendChild(spPill);
      }

      info.append(desc, meta);

      const amt = document.createElement('span');
      amt.className = 'tx-amount tabular' + (income || refund ? ' is-income' : '');
      amt.textContent = (income ? '+' : (refund ? '−' : '')) + formatMoney(tx.amount, true);

      btn.append(info, amt);
      listEl.appendChild(btn);
    }
  }

  function openLogSheet(type) {
    setLogType(type === 'income' ? 'income' : 'expense');
    const buckets = spendingBuckets((state.data && state.data.buckets) || []);
    const defaultCat = state.filterCategory || (buckets[0] && buckets[0].category) || 'Groceries';
    state.logSelectedCategory = defaultCat;

    $('log-amount').value = '';
    $('log-note').value = '';
    $('log-date').value = todayLocal();
    $('log-error').hidden = true;

    function pickLogCat(cat) {
      state.logSelectedCategory = cat;
      renderCategoryPills($('log-category-pills'), buckets, state.logSelectedCategory, pickLogCat);
    }
    renderCategoryPills($('log-category-pills'), buckets, state.logSelectedCategory, pickLogCat);

    const dlg = $('sheet-log');
    dlg.showModal();
    setTimeout(() => $('log-amount').focus(), 60);
  }

  function setLogType(type) {
    state.logType = type === 'income' ? 'income' : 'expense';
    const income = state.logType === 'income';
    document.querySelectorAll('#sheet-log [data-log-type]').forEach((btn) => {
      const active = btn.dataset.logType === state.logType;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', active ? 'true' : 'false');
    });
    $('log-category-field').hidden = income;
    $('sheet-log-title').textContent = income ? 'Log income' : 'Log expense';
    $('btn-save-log').textContent = income ? 'Save income' : 'Save expense';
    $('log-note').placeholder = income ? 'Source or note' : 'Merchant or note';
  }

  function renderCategoryPills(container, buckets, selectedCat, onPick) {
    container.innerHTML = '';
    for (const b of buckets) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cat-pill' + (b.category === selectedCat ? ' is-selected' : '');
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', b.category === selectedCat ? 'true' : 'false');

      const dot = document.createElement('span');
      dot.className = 'cat-pill-dot';
      dot.style.backgroundColor = b.color || '#475569';

      const name = document.createElement('span');
      name.className = 'cat-pill-name';
      name.textContent = b.category;

      btn.append(dot, name);
      btn.addEventListener('click', () => onPick(b.category));
      container.appendChild(btn);
    }
  }

  async function submitLogForm(e) {
    e.preventDefault();
    const rawAmt = String($('log-amount').value || '').replace(/[$,\s]/g, '');
    const amount = Number(rawAmt);
    const errEl = $('log-error');

    if (!isFinite(amount) || amount <= 0) {
      errEl.textContent = 'Enter an amount greater than $0.';
      errEl.hidden = false;
      $('log-amount').focus();
      return;
    }
    const loggingIncome = state.logType === 'income';
    if (!loggingIncome && !state.logSelectedCategory) {
      errEl.textContent = 'Choose a category.';
      errEl.hidden = false;
      return;
    }

    errEl.hidden = true;
    const saveBtn = $('btn-save-log');
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving…';

    try {
      const date = $('log-date').value || todayLocal();
      const description = $('log-note').value.trim();
      const payload = {
        amount: amount,
        category: loggingIncome ? 'Income' : state.logSelectedCategory,
        description: description,
        date: date
      };
      if (loggingIncome) payload.type = 'income';
      setSaveStatus('Saving…');
      const saved = await api('tx.add', payload);
      $('sheet-log').close();
      state.month = date.slice(0, 7);
      showToast(loggingIncome
        ? 'Logged income ' + formatMoney(amount, true)
        : 'Logged ' + formatMoney(amount, true) + ' in ' + state.logSelectedCategory);
      showTab('activity');
      await applyMutationResult(saved);
      setSaveStatus('');
    } catch (err) {
      errEl.textContent = err.message || 'Could not save expense.';
      errEl.hidden = false;
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = state.logType === 'income' ? 'Save income' : 'Save expense';
    }
  }

  function txFieldsDirty(tx) {
    if (!tx) return false;
    const amount = round2(parseMoneyInput($('tx-edit-amount').value));
    const date = $('tx-edit-date').value;
    const note = $('tx-edit-note').value.trim();
    const type = state.txEditType;
    const originalType = isIncomeTx(tx) ? 'income' : 'expense';
    return amount !== round2(tx.amount)
      || date !== String(tx.date || '').slice(0, 10)
      || note !== String(tx.description || '')
      || (!isRefundTx(tx) && type !== originalType);
  }

  function updateTxSaveButton() {
    const tx = state.editingTx;
    const remember = $('tx-remember').checked;
    const dirty = txFieldsDirty(tx);
    const catChanged = tx && state.txSelectedCategory && state.txSelectedCategory !== tx.category;
    $('btn-save-tx').hidden = !(remember || dirty || catChanged);
  }

  function setTxEditType(type) {
    const next = type === 'income' ? 'income' : 'expense';
    state.txEditType = next;
    document.querySelectorAll('#tx-type-toggle [data-tx-type]').forEach((btn) => {
      const active = btn.dataset.txType === next;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', active ? 'true' : 'false');
    });
    const income = next === 'income';
    $('tx-remember-box').hidden = income || isRefundTx(state.editingTx);
    $('btn-toggle-split').hidden = income;
    $('tx-category-field').hidden = income;
    $('tx-fund-field').hidden = income;
    updateTxSaveButton();
  }

  function fillTxEditFields(tx) {
    $('tx-edit-amount').value = Number(tx.amount || 0).toFixed(2);
    $('tx-edit-date').value = String(tx.date || '').slice(0, 10);
    $('tx-edit-note').value = tx.description || '';
    $('tx-edit-error').hidden = true;
    $('tx-type-toggle').hidden = isRefundTx(tx);
    setTxEditType(isIncomeTx(tx) ? 'income' : 'expense');
  }

  function openTxSheet(tx) {
    state.editingTx = tx;
    state.deleteConfirmArmed = false;
    state.txSelectedCategory = tx.category;
    $('sheet-tx-title').textContent = tx.description || tx.category;
    $('sheet-tx-sub').textContent = formatShortDate(tx.date) + ' · ' + (isRefundTx(tx) ? 'Refund ' : '') + formatMoney(tx.amount, true) + (tx.excluded ? ' · ' + excludeReasonLabel(tx.exclude_reason) : '');

    const delBtn = $('btn-delete-tx');
    delBtn.textContent = 'Delete transaction';
    delBtn.classList.remove('is-confirm');
    delBtn.disabled = false;

    $('tx-merchant-pattern').value = suggestMerchantKeyword(tx.description || '');
    setRemember(false);
    fillTxEditFields(tx);

    const income = isIncomeTx(tx);
    $('tx-remember-box').hidden = income;
    $('btn-toggle-split').hidden = income;
    resetSplitPanel();
    updateExcludeButton(tx);
    $('tx-category-field').hidden = income;
    $('tx-fund-field').hidden = income;
    state.txSelectedFundId = tx.fund_id || '';
    state.pendingFundMatch = null;
    $('tx-match-choice').hidden = true;
    $('btn-undo-fund-tx').hidden = !tx.fund_id;
    renderRefundBox(tx);

    const buckets = spendingBuckets((state.data && state.data.buckets) || []);
    const pick = async (newCat) => {
      state.txSelectedCategory = newCat;
      state.txSelectedFundId = '';
      if ($('tx-remember').checked || txFieldsDirty(tx) || state.txEditType === 'income') {
        renderCategoryPills($('tx-category-pills'), buckets, newCat, pick);
        updateRememberPreview();
        updateTxSaveButton();
        return;
      }
      if (newCat === tx.category && !tx.fund_id) {
        $('sheet-tx').close();
        return;
      }
      await applyTxCategory(tx, newCat, false);
    };
    renderCategoryPills($('tx-category-pills'), buckets, tx.fund_id ? '' : tx.category, pick);
    renderTxFundPills(tx);
    updateTxSaveButton();

    $('sheet-tx').showModal();
  }

  async function saveTxSheet() {
    const tx = state.editingTx;
    if (!tx) return;
    const errEl = $('tx-edit-error');
    const remember = $('tx-remember').checked;
    const amount = round2(parseMoneyInput($('tx-edit-amount').value));
    const date = $('tx-edit-date').value;
    const note = $('tx-edit-note').value.trim();
    if (!isFinite(amount) || amount <= 0) {
      errEl.textContent = 'Enter an amount greater than $0.';
      errEl.hidden = false;
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      errEl.textContent = 'Enter a valid date.';
      errEl.hidden = false;
      return;
    }
    const wantsIncome = !isRefundTx(tx) && state.txEditType === 'income';
    let newCat = state.txSelectedCategory || tx.category;
    if (wantsIncome) newCat = 'Income';
    else if (isIncomeCategoryName(newCat) || !newCat) {
      errEl.textContent = 'Choose a spending category for this expense.';
      errEl.hidden = false;
      return;
    }
    errEl.hidden = true;
    const btn = $('btn-save-tx');
    btn.disabled = true;
    try {
      const payload = {
        tx_id: tx.tx_id,
        amount: amount,
        date: date,
        description: note || tx.description || newCat,
        category: newCat,
        type: wantsIncome ? 'income' : 'expense'
      };
      if (wantsIncome || (tx.fund_id && newCat !== tx.category)) payload.fund_id = '';
      if (remember && !wantsIncome) {
        payload.remember_merchant = true;
        payload.merchant_pattern = $('tx-merchant-pattern').value.trim() || suggestMerchantKeyword(payload.description);
      }
      setSaveStatus('Saving…');
      const res = await api('tx.update', payload);
      $('sheet-tx').close();
      if (remember && res && res.rule_saved) {
        showToast('Saved transaction · remembered "' + payload.merchant_pattern + '"');
      } else {
        showToast('Saved transaction');
      }
      await applyMutationKeepingScroll(res);
      setSaveStatus('');
    } catch (err) {
      errEl.textContent = err.message || 'Could not save this transaction.';
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
    }
  }

  function isIncomeCategoryName(cat) {
    return String(cat || '').trim().toLowerCase() === 'income';
  }

  async function handleDeleteTx() {
    if (!state.editingTx) return;
    const delBtn = $('btn-delete-tx');
    if (!state.deleteConfirmArmed) {
      state.deleteConfirmArmed = true;
      delBtn.textContent = 'Tap again to confirm delete';
      delBtn.classList.add('is-confirm');
      return;
    }
    delBtn.disabled = true;
    delBtn.textContent = 'Deleting…';
    try {
      setSaveStatus('Saving…');
      const deleted = await api('tx.delete', { tx_id: state.editingTx.tx_id });
      $('sheet-tx').close();
      showToast('Transaction deleted');
      await applyMutationKeepingScroll(deleted);
      setSaveStatus('');
    } catch (err) {
      showToast(err.message || 'Could not delete transaction');
      delBtn.disabled = false;
      delBtn.textContent = 'Delete transaction';
      delBtn.classList.remove('is-confirm');
      state.deleteConfirmArmed = false;
    }
  }

  function openTargetSheet(bucket) {
    state.editingTargetBucket = bucket;
    const assignStatus = summaryOf().assign_status;
    const balancing = assignStatus && assignStatus !== 'balanced';
    state.targetScope = bucket.has_month_override || balancing ? 'month' : 'default';
    $('sheet-target-title').textContent = bucket.category;
    $('target-amount-label').textContent = 'Monthly target (' + formatMonthLabel(state.month) + ')';
    $('target-amount').value = String(bucket.target || 0);
    $('target-error').hidden = true;
    updateScopeButtons();
    $('sheet-target').showModal();
    setTimeout(() => $('target-amount').focus(), 60);
  }

  function updateScopeButtons() {
    document.querySelectorAll('#sheet-target .seg-btn').forEach((btn) => {
      const active = btn.dataset.scope === state.targetScope;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', active ? 'true' : 'false');
    });
  }

  async function submitTargetForm(e) {
    e.preventDefault();
    if (!state.editingTargetBucket) return;
    const raw = String($('target-amount').value || '').replace(/[$,\s]/g, '');
    const amt = Number(raw);
    const errEl = $('target-error');

    if (!isFinite(amt) || amt < 0) {
      errEl.textContent = 'Enter a target of $0 or more.';
      errEl.hidden = false;
      return;
    }

    errEl.hidden = true;
    const saveBtn = $('btn-save-target');
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving…';

    try {
      setSaveStatus('Saving…');
      const savedTarget = await api('target.save', {
        category: state.editingTargetBucket.category,
        target_amount: amt,
        scope: state.targetScope,
        month: state.month
      });
      $('sheet-target').close();
      showToast('Saved ' + formatMonthLabel(state.month) + ' ' + state.editingTargetBucket.category + ' target (' + formatMoney(amt) + ')');
      await applyMutationResult(savedTarget);
      setSaveStatus('');
    } catch (err) {
      errEl.textContent = err.message || 'Could not save target.';
      errEl.hidden = false;
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Save target';
    }
  }

  async function handleCsvFilesSelected(e) {
    const fileList = Array.from(e.target.files || []);
    e.target.value = '';
    if (!fileList.length) return;

    const btn = $('btn-sync-csv');
    const label = $('sync-csv-label');
    btn.disabled = true;
    label.textContent = 'Importing ' + fileList.length + '…';

    try {
      const texts = await Promise.all(fileList.map((f) => f.text()));
      const res = await api('csv.import', { files: texts });
      const imp = Number(res.imported_expenses !== undefined ? res.imported_expenses : (res.imported || 0));
      const inc = Number(res.imported_income || 0);
      const dupes = Number(res.duplicates_skipped || 0);
      const excl = Number(res.excluded || 0);
      const fmt = res.detected_format ? res.detected_format + ' · ' : '';
      const ignored = Number(res.ignored_payments_credits || 0);
      if (inc > 0) {
        showToast(fmt + imp + (imp === 1 ? ' expense, ' : ' expenses, ') + inc + ' income imported · Skipped ' + dupes + ' dupes · Excluded ' + (excl + ignored));
      } else {
        showToast(fmt + 'Imported ' + imp + ' · Skipped ' + dupes + ' dupes · Excluded ' + (excl + ignored) + ' transfers/payments');
      }
      if (Array.isArray(res.months_affected) && res.months_affected.length) {
        const latest = res.months_affected[res.months_affected.length - 1];
        if (latest && latest !== state.month && (imp > 0 || inc > 0)) {
          state.month = latest;
        }
      }
      showTab('activity');
      await applyMutationResult(res);
    } catch (err) {
      showToast(err.message || 'CSV import failed');
    } finally {
      btn.disabled = false;
      label.textContent = 'Sync CSV';
    }
  }


  // ── v2: Month pace ─────────────────────────────────────────────────────────
  function renderPace() {
    const marker = $('hero-pace-marker');
    const labelEl = $('hero-pace-label');
    const summary = (state.data && state.data.summary) || {};
    const paceApi = window.BudgetPace;
    if (!marker || !labelEl) return;
    if (!paceApi) { marker.hidden = true; labelEl.hidden = true; return; }
    const pace = paceApi.computePace({
      month: (state.data && state.data.month) || state.month,
      today: todayLocal(),
      totalTarget: Number(summary.spend_capacity !== undefined ? summary.spend_capacity : (summary.total_target || 0)),
      totalSpent: Number(summary.total_spent || 0)
    });
    if (pace.kind === 'current' && pace.markerPct !== null) {
      marker.hidden = false;
      marker.style.left = Math.min(100, Math.max(0, pace.markerPct)) + '%';
    } else {
      marker.hidden = true;
    }
    labelEl.hidden = false;
    labelEl.textContent = pace.label;
    labelEl.className = 'pace-label tabular is-' + pace.status;
  }

  // ── v2: Remember this merchant ─────────────────────────────────────────────
  function suggestMerchantKeyword(desc) {
    let s = String(desc || '').replace(/\s+/g, ' ').trim();
    s = s.replace(/^(SQ \*|TST\*|SP |PAYPAL \*|POS |PURCHASE )/i, '');
    s = s.replace(/\s*#\s*\d+.*$/, '');
    s = s.replace(/\s+\d{3,}.*$/, '');
    s = s.replace(/[\s\-*\/]+$/, '');
    s = s.trim();
    if (s.length < 3) s = String(desc || '').trim();
    return s.slice(0, 60);
  }

  function updateRememberPreview() {
    const kw = $('tx-merchant-pattern').value.trim() || suggestMerchantKeyword(state.editingTx && state.editingTx.description);
    $('tx-remember-preview').textContent = 'Future imports matching "' + kw + '" → ' + (state.txSelectedCategory || '');
  }

  function setRemember(on) {
    $('tx-remember').checked = on;
    $('tx-remember-detail').hidden = !on;
    if (on) updateRememberPreview();
    updateTxSaveButton();
  }

  function renderTxFundPills(tx) {
    const wrap = $('tx-fund-pills');
    wrap.innerHTML = '';
    const funds = (state.data && state.data.sinking_funds) || [];
    funds.forEach((fund) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cat-pill' + (tx.fund_id === fund.id ? ' is-selected' : '');
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', tx.fund_id === fund.id ? 'true' : 'false');
      const name = document.createElement('span');
      name.className = 'cat-pill-name';
      name.textContent = fund.name;
      btn.appendChild(name);
      btn.addEventListener('click', async () => {
        if (tx.fund_id === fund.id) {
          $('sheet-tx').close();
          return;
        }
        await applyTxFund(tx, fund.id);
      });
      wrap.appendChild(btn);
    });
  }

  function showMatchChoice(tx, fundId, res) {
    state.pendingFundMatch = { tx: tx, fundId: fundId, candidates: res.candidates || [] };
    $('tx-match-choice').hidden = false;
    $('tx-match-message').textContent = res.message || 'This amount may already be counted.';
  }

  async function finishTxFund(tx, fundId, extra) {
    const payload = Object.assign({ tx_id: tx.tx_id, fund_id: fundId }, extra || {});
    const res = await api('tx.update', payload);
    if (res && res.needs_match_choice) {
      showMatchChoice(tx, fundId, res);
      return;
    }
    $('sheet-tx').close();
    const fund = ((state.data && state.data.sinking_funds) || []).find((f) => f.id === fundId);
    showToast(res && res.fund_matched
      ? 'Linked to ' + ((fund && fund.name) || 'sinking fund') + ' · already counted'
      : 'Moved ' + formatMoney(tx.amount, true) + ' to ' + ((fund && fund.name) || 'sinking fund'));
    await applyMutationKeepingScroll(res);
  }

  async function applyTxFund(tx, fundId) {
    try {
      await finishTxFund(tx, fundId);
    } catch (err) {
      showToast(err.message || 'Could not move this transfer');
    }
  }

  async function resolveMatchChoice(action) {
    const pending = state.pendingFundMatch;
    if (!pending) return;
    const candidate = (pending.candidates || [])[0] || {};
    try {
      await finishTxFund(pending.tx, pending.fundId, {
        match_action: action,
        match_move_id: candidate.move_id || '',
        match_tx_id: candidate.tx_id || ''
      });
    } catch (err) {
      showToast(err.message || 'Could not move this transfer');
    }
  }

  async function undoTxFund() {
    const tx = state.editingTx;
    if (!tx || !tx.fund_id) return;
    try {
      const undone = await api('tx.update', { tx_id: tx.tx_id, fund_id: '' });
      $('sheet-tx').close();
      showToast('Undid sinking fund transfer');
      await applyMutationKeepingScroll(undone);
    } catch (err) {
      showToast(err.message || 'Could not undo this transfer');
    }
  }

  async function applyTxCategory(tx, newCat, remember) {
    const payload = { tx_id: tx.tx_id, category: newCat, fund_id: '' };
    if (remember) {
      payload.remember_merchant = true;
      payload.merchant_pattern = $('tx-merchant-pattern').value.trim() || suggestMerchantKeyword(tx.description);
    }
    try {
      const res = await api('tx.update', payload);
      $('sheet-tx').close();
      if (remember && res && res.rule_saved) {
        showToast((newCat !== tx.category ? 'Moved to ' + newCat + ' · ' : '') + 'Remembered "' + payload.merchant_pattern + '"');
      } else {
        showToast('Moved to ' + newCat);
      }
      await applyMutationKeepingScroll(res);
    } catch (err) {
      showToast(err.message || 'Could not update category');
    }
  }

  // ── v2: Sinking Funds ──────────────────────────────────────────────────────
  const FUND_ICONS = {
    gift: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 0 1 0 5"/></svg>',
    car: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 17H3v-5l2-5h14l2 5v5h-2"/><path d="M7 17h10"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/></svg>',
    wrench: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>',
    plane: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.8 19.2L16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/></svg>',
    heart: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>',
    home: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/></svg>',
    piggy: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 5c-1.5 0-2.8 1.4-3 2-3.5-1.5-11-.3-11 5 0 1.8 0 3 2 4.5V20h4v-2h3v2h4v-4c1-.5 1.7-1 2-2h2v-4h-2c0-1-.5-1.5-1-2V5z"/><path d="M2 9v1c0 1.1.9 2 2 2h1"/><path d="M16 11h.01"/></svg>'
  };
  const FUND_ICON_KEYS = ['gift', 'car', 'wrench', 'plane', 'heart', 'home', 'piggy'];

  function fundIcon(key) {
    return FUND_ICONS[key] || FUND_ICONS.piggy;
  }

  function renderSinkingFunds(funds) {
    const list = $('funds-list');
    const empty = $('funds-empty');
    list.innerHTML = '';
    const totalSaved = funds.reduce((s, f) => s + Number(f.saved_amount || 0), 0);
    const totalGoal = funds.reduce((s, f) => s + Number(f.goal_amount || 0), 0);
    $('funds-summary').textContent = funds.length ? formatMoney(totalSaved) + ' of ' + formatMoney(totalGoal) + ' saved' : '';

    if (!funds.length) {
      list.hidden = true;
      empty.hidden = false;
      return;
    }
    list.hidden = false;
    empty.hidden = true;

    for (const f of funds) {
      const saved = Number(f.saved_amount || 0);
      const goal = Number(f.goal_amount || 0);
      const pct = goal > 0 ? Math.min(100, (saved / goal) * 100) : 0;

      const item = document.createElement('div');
      item.className = 'fund-item';
      item.setAttribute('role', 'listitem');
      item.dataset.fundId = f.id;

      const row = document.createElement('div');
      row.className = 'fund-row';

      const main = document.createElement('button');
      main.type = 'button';
      main.className = 'fund-main-btn';
      main.setAttribute('aria-label', 'Edit ' + f.name + ' sinking fund');
      main.addEventListener('click', () => openFundSheet(f));

      const icon = document.createElement('span');
      icon.className = 'fund-icon';
      icon.innerHTML = fundIcon(f.icon);

      const body = document.createElement('span');
      body.className = 'fund-body';
      const top = document.createElement('span');
      top.className = 'fund-top';
      const name = document.createElement('span');
      name.className = 'fund-name';
      name.textContent = f.name;
      const amt = document.createElement('span');
      amt.className = 'fund-amt tabular';
      amt.textContent = formatMoney(saved) + ' / ' + formatMoney(goal);
      top.append(name);

      const track = document.createElement('span');
      track.className = 'progress-track fund-track';
      track.setAttribute('role', 'progressbar');
      track.setAttribute('aria-valuemin', '0');
      track.setAttribute('aria-valuemax', '100');
      track.setAttribute('aria-valuenow', String(Math.round(pct)));
      track.setAttribute('aria-label', f.name + ' progress');
      const fill = document.createElement('span');
      fill.className = 'progress-fill fund-fill' + (goal > 0 && saved >= goal ? ' is-complete' : '');
      fill.style.width = pct + '%';
      track.appendChild(fill);

      const mid = document.createElement('span');
      mid.className = 'fund-mid';
      mid.append(track, amt);

      const sub = document.createElement('span');
      sub.className = 'fund-sub tabular';
      const bits = [];
      if (f.account_name) bits.push('In ' + f.account_name);
      if (Number(f.pending_amount) > 0) bits.push(formatMoney(f.pending_amount, true) + ' pending');
      if (Number(f.monthly_target) > 0) bits.push(formatMoney(f.monthly_target) + '/mo');
      bits.push(Math.round(pct) + '%');
      if (f.target_date) bits.push('by ' + formatFundDate(f.target_date));
      sub.textContent = bits.join(' · ');

      body.append(top, mid, sub);
      main.append(icon, body);

      const actions = document.createElement('span');
      actions.className = 'fund-actions';
      const minus = document.createElement('button');
      minus.type = 'button';
      minus.className = 'fund-step-btn fund-spend-btn';
      minus.textContent = '−';
      minus.setAttribute('aria-label', 'Spend or return from ' + f.name);
      minus.addEventListener('click', () => openFundAdjustSheet(f, 'spend'));
      const plus = document.createElement('button');
      plus.type = 'button';
      plus.className = 'fund-step-btn fund-deposit-btn';
      plus.textContent = '+';
      plus.setAttribute('aria-label', 'Deposit to ' + f.name);
      plus.addEventListener('click', () => openFundAdjustSheet(f, 'deposit'));
      actions.append(minus, plus);

      row.append(main, actions);
      item.appendChild(row);
      if (f.account_is_manual && Number(f.pending_amount) > 0) {
        item.appendChild(renderManualPendingPanel(f, 'month'));
      }
      list.appendChild(item);
    }
  }

  function foldReserveAccount() {
    return accountById('fold_reserve');
  }

  function renderManualPendingPanel(fund, scope) {
    const pending = Number(fund.pending_amount || 0);
    const account = foldReserveAccount();
    const balanceSet = account && !account.balance_missing;
    const panel = document.createElement('div');
    panel.className = 'fund-pending-panel';
    panel.dataset.fundId = fund.id;
    const boxId = 'fold-add-balance-' + (scope || 'month') + '-' + fund.id;

    const badge = document.createElement('span');
    badge.className = 'fund-pending-badge';
    badge.textContent = 'Pending transfer · ' + formatMoney(pending, true);
    panel.appendChild(badge);

    const help = document.createElement('p');
    help.className = 'assign-help';
    help.textContent = balanceSet
      ? 'Tap Transferred after you move this money in Fold. Uncheck the box if you already updated the Fold Reserve balance.'
      : 'Fold Reserve has no balance yet. Leave the box off and set the balance on Savings accounts, or check it to start the recorded balance at this deposit.';
    panel.appendChild(help);

    const toggle = document.createElement('label');
    toggle.className = 'remember-toggle';
    toggle.setAttribute('for', boxId);
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.id = boxId;
    box.checked = !!balanceSet;
    box.dataset.fundId = fund.id;
    const sw = document.createElement('span');
    sw.className = 'remember-switch';
    sw.setAttribute('aria-hidden', 'true');
    const text = document.createElement('span');
    text.className = 'remember-text';
    text.textContent = 'Also add ' + formatMoney(pending, true) + ' to Fold Reserve balance';
    toggle.append(box, sw, text);
    panel.appendChild(toggle);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'action-btn action-primary fund-transferred-btn';
    btn.textContent = 'Transferred';
    btn.setAttribute('aria-label', 'Transferred: mark ' + formatMoney(pending, true) + ' moved to Fold Reserve for ' + fund.name);
    btn.addEventListener('click', () => completeManualTransfer(fund, box.checked, btn));
    panel.appendChild(btn);
    return panel;
  }

  async function completeManualTransfer(fund, updateBalance, btn) {
    if (btn) btn.disabled = true;
    try {
      const res = await api('fund.transfer.complete', {
        fund_id: fund.id,
        update_balance: !!updateBalance
      });
      const amount = res && res.amount ? res.amount : fund.pending_amount;
      let toast = 'Marked ' + formatMoney(amount, true) + ' transferred to Fold Reserve';
      if (updateBalance && res && res.balance !== null && res.balance !== undefined) {
        toast += ' · balance ' + formatMoney(res.balance, true);
      }
      showToast(toast);
      await applyMutationResult(res);
    } catch (err) {
      showToast(err.message || 'Could not mark the transfer.');
      if (btn) btn.disabled = false;
    }
  }

  function formatFundDate(s) {
    const parts = String(s).split('-').map(Number);
    if (parts.length < 2 || !parts[0]) return s;
    const d = new Date(parts[0], parts[1] - 1, parts[2] || 1);
    return new Intl.DateTimeFormat('en-US', parts.length >= 3 ? { month: 'short', year: 'numeric' } : { month: 'short', year: 'numeric' }).format(d);
  }

  function parseMoneyInput(v) {
    const raw = String(v || '').replace(/[$,\s]/g, '');
    if (!raw) return 0;
    return Number(raw);
  }

  function monthAvailable() {
    return Number(summaryOf().left_to_spend || 0);
  }

  function setFundUseMode(mode) {
    state.fundUseMode = mode === 'return' ? 'return' : 'spend';
    document.querySelectorAll('#fund-adjust-modes [data-fund-mode]').forEach((btn) => {
      const active = btn.dataset.fundMode === state.fundUseMode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', active ? 'true' : 'false');
    });
    renderFundAdjustCopy();
  }

  function renderFundAdjustCopy() {
    const fund = state.adjustingFund;
    if (!fund) return;
    const monthLabel = formatMonthLabel(state.month);
    const available = monthAvailable();
    const amount = parseMoneyInput($('fund-adjust-amount').value);
    const typed = isFinite(amount) && amount > 0 ? round2(amount) : 0;
    const source = $('fund-adjust-source');
    const preview = $('fund-adjust-preview');
    const saveBtn = $('btn-save-fund-adjust');
    const isDeposit = state.fundAdjustMode === 'deposit';
    const isReturn = !isDeposit && state.fundUseMode === 'return';

    const accountCard = $('fund-adjust-account');
    const summary = $('fund-adjust-summary');
    if (isDeposit) {
      $('sheet-fund-adjust-title').textContent = fund.account_name ? 'Deposit' : ('Deposit to ' + fund.name);
      source.hidden = !!fund.account_name;
      source.textContent = fund.account_name ? '' : ('This money comes from ' + monthLabel + '.');
      const after = round2(available - typed);
      preview.textContent = fund.account_name ? '' : ('Available now ' + formatMoney(available, true) + '. After this deposit ' + formatMoney(after, true) + '.');
      preview.hidden = !!fund.account_name;
      if (fund.account_name) {
        accountCard.hidden = false;
        $('fund-adjust-account-name').textContent = 'Goes to ' + fund.account_name;
        $('fund-adjust-account-help').textContent = fund.account_is_manual
          ? 'Shows as pending until you tap Transferred after moving the money in Fold'
          : 'Shows as pending until the transfer appears in the bank sync';
        summary.hidden = false;
        summary.innerHTML = '';
        [
          [formatMonthLabel(state.month).split(' ')[0] + ' left to spend', formatMoney(available, true) + ' → ' + formatMoney(after, true)],
          [fund.name, formatMoney(fund.saved_amount, true) + ' → ' + formatMoney(round2(Number(fund.saved_amount || 0) + typed), true)],
          ['Pending transfer to ' + fund.account_name.replace(' Family Saving', '').replace(' savings', ''), formatMoney(typed, true)]
        ].forEach((pair) => {
          const row = document.createElement('div');
          row.className = 'deposit-summary-row tabular';
          row.innerHTML = '<span></span><strong></strong>';
          row.firstChild.textContent = pair[0];
          row.lastChild.textContent = pair[1];
          summary.appendChild(row);
        });
      } else {
        accountCard.hidden = true;
        summary.hidden = true;
      }
      saveBtn.textContent = 'Save deposit';
      saveBtn.className = 'action-btn action-primary full-width';
    } else if (isReturn) {
      $('sheet-fund-adjust-title').textContent = 'Return from ' + fund.name;
      accountCard.hidden = true;
      summary.hidden = true;
      preview.hidden = false;
      source.hidden = false;
      source.textContent = 'This puts money back into ' + monthLabel + ' available to spend.';
      const after = round2(available + typed);
      preview.textContent = 'Available now ' + formatMoney(available, true) + '. After this return ' + formatMoney(after, true) + '.';
      saveBtn.textContent = 'Return to ' + monthLabel;
      saveBtn.className = 'action-btn action-primary full-width';
    } else {
      $('sheet-fund-adjust-title').textContent = 'Spend from ' + fund.name;
      accountCard.hidden = true;
      summary.hidden = true;
      preview.hidden = false;
      source.hidden = false;
      source.textContent = 'Spending uses money already set aside in this fund. ' + monthLabel + ' available stays the same.';
      preview.textContent = formatMoney(fund.saved_amount, true) + ' saved. ' + monthLabel + ' available stays ' + formatMoney(available, true) + '.';
      saveBtn.textContent = 'Save spend';
      saveBtn.className = 'action-btn action-secondary full-width';
    }
  }

  function openFundAdjustSheet(fund, mode) {
    state.adjustingFund = fund;
    state.fundAdjustMode = mode;
    state.fundUseMode = 'spend';
    const isDeposit = mode === 'deposit';
    $('sheet-fund-adjust-sub').textContent = fund.account_name
      ? (fund.name + ' · ' + formatMoney(fund.saved_amount, true) + ' saved')
      : (formatMoney(fund.saved_amount, true) + ' saved of ' + formatMoney(fund.goal_amount) + ' goal');
    $('fund-adjust-modes').hidden = isDeposit;
    setFundUseMode('spend');
    const input = $('fund-adjust-amount');
    const available = monthAvailable();
    if (isDeposit && Number(fund.monthly_target) > 0) {
      input.value = String(Math.min(Number(fund.monthly_target), Math.max(0, available)));
    } else {
      input.value = '';
    }
    $('fund-adjust-error').hidden = true;

    const quick = $('fund-adjust-quick');
    quick.innerHTML = '';
    const opts = [];
    if (fund.account_name && isDeposit) {
      [50, 100, 250].forEach((n) => opts.push(n));
    } else {
      if (isDeposit && Number(fund.monthly_target) > 0) opts.push(Number(fund.monthly_target));
      [25, 50, 100].forEach((n) => { if (!opts.includes(n)) opts.push(n); });
    }
    if (!isDeposit && Number(fund.saved_amount) > 0) opts.push(Number(fund.saved_amount));
    opts.slice(0, 4).forEach((n, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'quick-amount-btn tabular';
      const isAll = !isDeposit && i === Math.min(opts.length, 4) - 1 && n === Number(fund.saved_amount) && ![25, 50, 100].includes(n);
      b.textContent = isAll ? 'All ' + formatMoney(n) : formatMoney(n);
      b.addEventListener('click', () => { input.value = String(n); renderFundAdjustCopy(); });
      quick.appendChild(b);
    });

    renderFundAdjustCopy();
    $('sheet-fund-adjust').showModal();
    setTimeout(() => { input.focus(); input.select(); }, 60);
  }

  async function submitFundAdjust(e) {
    e.preventDefault();
    const fund = state.adjustingFund;
    if (!fund) return;
    const amount = parseMoneyInput($('fund-adjust-amount').value);
    const errEl = $('fund-adjust-error');
    const monthLabel = formatMonthLabel(state.month);
    const available = monthAvailable();
    if (!isFinite(amount) || amount <= 0) {
      errEl.textContent = 'Enter an amount greater than $0.';
      errEl.hidden = false;
      return;
    }
    const isDeposit = state.fundAdjustMode === 'deposit';
    const kind = isDeposit ? 'deposit' : state.fundUseMode;
    if (isDeposit && round2(amount) - available > 0.001) {
      errEl.textContent = monthLabel + ' has ' + formatMoney(available, true) + ' available to spend. Deposit ' + formatMoney(Math.max(0, available), true) + ' or less.';
      errEl.hidden = false;
      return;
    }
    if (!isDeposit && round2(amount) - Number(fund.saved_amount || 0) > 0.001) {
      errEl.textContent = fund.name + ' has only ' + formatMoney(fund.saved_amount, true) + ' saved.';
      errEl.hidden = false;
      return;
    }
    const btn = $('btn-save-fund-adjust');
    btn.disabled = true;
    try {
      const res = await api('fund.adjust', { id: fund.id, month: state.month, amount: amount, kind: kind });
      $('sheet-fund-adjust').close();
      const newSaved = res && res.fund ? res.fund.saved_amount : null;
      let toast = '';
      if (kind === 'deposit') toast = fund.account_name
        ? 'Deposited ' + formatMoney(amount, true) + ' to ' + fund.name + ' · pending transfer'
        : 'Deposited ' + formatMoney(amount, true) + ' to ' + fund.name + ' from ' + monthLabel;
      else if (kind === 'return') toast = 'Returned ' + formatMoney(amount, true) + ' from ' + fund.name + ' to ' + monthLabel;
      else toast = 'Spent ' + formatMoney(amount, true) + ' from ' + fund.name;
      if (newSaved !== null) toast += ' · ' + formatMoney(newSaved) + ' saved';
      showToast(toast);
      await applyMutationResult(res);
    } catch (err) {
      errEl.textContent = err.message || 'Could not update fund.';
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
    }
  }

  function renderFundIconPicker(selected) {
    const wrap = $('fund-icon-pills');
    wrap.innerHTML = '';
    for (const key of FUND_ICON_KEYS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'icon-pick-btn' + (key === selected ? ' is-selected' : '');
      b.dataset.icon = key;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', key === selected ? 'true' : 'false');
      b.setAttribute('aria-label', key + ' icon');
      b.innerHTML = fundIcon(key);
      b.addEventListener('click', () => {
        state.fundIcon = key;
        renderFundIconPicker(key);
      });
      wrap.appendChild(b);
    }
  }

  function belowMinimumWarning(account, allocatedOverride) {
    if (!account || account.balance_missing) return '';
    const balance = Number(account.balance || 0);
    const minimum = Number(account.minimum_balance || 0);
    const allocated = allocatedOverride !== undefined
      ? Number(allocatedOverride || 0)
      : Number(account.allocated || 0);
    if (balance - minimum < -0.001) {
      return 'Balance is ' + formatMoney(balance) + ', which is ' + formatMoney(minimum - balance) + ' below the ' + formatMoney(minimum) + ' minimum.';
    }
    const remaining = round2(balance - allocated);
    if (remaining - minimum < -0.001) {
      return 'After allocations, ' + formatMoney(remaining) + ' remains, which is below the ' + formatMoney(minimum) + ' minimum.';
    }
    if (account.below_minimum) {
      return 'This savings account is below its ' + formatMoney(minimum) + ' minimum.';
    }
    return '';
  }

  function fundDeleteConfirmLabel(fund) {
    const saved = Number((fund && fund.saved_amount) || 0);
    if (!(saved > 0)) return 'Tap again to confirm delete';
    const monthLabel = formatMonthLabel(state.month);
    if (fund && fund.account_id) {
      return 'Tap again to delete. This month\'s deposits return to ' + monthLabel + '; already saved money stays in savings and is not added to Available to spend.';
    }
    return 'Tap again to delete. This month\'s deposits return to ' + monthLabel + '; earlier saved money is not added to Available to spend.';
  }

  function renderFundAlreadyInSavings(isNew) {
    const box = $('fund-already-box');
    box.hidden = !isNew;
    if (!isNew) {
      $('fund-already-saved').checked = false;
      $('fund-saved-help').hidden = false;
      return;
    }
    const saved = parseMoneyInput($('fund-saved').value);
    if (!state.fundAlreadyInSavingsTouched) {
      $('fund-already-saved').checked = isFinite(saved) && saved > 0;
    }
    const on = $('fund-already-saved').checked;
    $('fund-saved-help').hidden = on;
    $('fund-saved-help').textContent = 'Saved so far comes from ' + formatMonthLabel(state.month) + '. Raising it uses that month\'s available money. Lowering it returns money to that month.';
    $('fund-already-help').textContent = on
      ? 'This opening balance is already saved. It counts toward the fund and linked savings account, and it does not come out of this month or create a pending transfer.'
      : 'Leave this off to take the opening balance from ' + formatMonthLabel(state.month) + ' as a new deposit.';
  }

  function openFundSheet(fund) {
    state.editingFund = fund || null;
    state.fundDeleteArmed = false;
    $('sheet-fund-title').textContent = fund ? 'Edit sinking fund' : 'Add sinking fund';
    $('fund-name').value = fund ? fund.name : '';
    $('fund-goal').value = fund ? String(fund.goal_amount || 0) : '';
    $('fund-saved').value = fund ? String(fund.saved_amount || 0) : '';
    $('fund-monthly').value = fund ? String(fund.monthly_target || 0) : '';
    $('fund-date').value = fund && /^\d{4}-\d{2}-\d{2}$/.test(fund.target_date || '') ? fund.target_date : (fund && /^\d{4}-\d{2}$/.test(fund.target_date || '') ? fund.target_date + '-01' : '');
    $('fund-error').hidden = true;
    $('fund-saved-help').hidden = false;
    $('fund-saved-help').textContent = 'Saved so far comes from ' + formatMonthLabel(state.month) + '. Raising it uses that month\'s available money. Lowering it returns money to that month.';
    state.fundIcon = fund && fund.icon ? fund.icon : 'piggy';
    state.fundAccountId = fund && isKnownSavingsAccount(fund.account_id) ? fund.account_id : '';
    state.fundAlreadyInSavingsTouched = false;
    renderFundAlreadyInSavings(!fund);
    renderFundAccountPicker(state.fundAccountId);
    renderFundIconPicker(state.fundIcon);
    const del = $('btn-delete-fund');
    del.hidden = !fund;
    del.disabled = false;
    del.textContent = 'Delete fund';
    del.classList.remove('is-confirm');
    $('sheet-fund').showModal();
    if (!fund) setTimeout(() => $('fund-name').focus(), 60);
  }

  async function submitFundForm(e) {
    e.preventDefault();
    const errEl = $('fund-error');
    const name = $('fund-name').value.trim();
    const goal = parseMoneyInput($('fund-goal').value);
    const saved = parseMoneyInput($('fund-saved').value);
    const monthly = parseMoneyInput($('fund-monthly').value);
    if (!name) { errEl.textContent = 'Enter a fund name.'; errEl.hidden = false; return; }
    if (![goal, saved, monthly].every((n) => isFinite(n) && n >= 0)) {
      errEl.textContent = 'Amounts must be $0 or more.';
      errEl.hidden = false;
      return;
    }
    const previousSaved = state.editingFund ? Number(state.editingFund.saved_amount || 0) : 0;
    const alreadyInSavings = !state.editingFund && $('fund-already-saved').checked && saved > 0;
    const increase = round2(saved - previousSaved);
    const available = monthAvailable();
    if (!alreadyInSavings && increase > 0 && increase - available > 0.001) {
      errEl.textContent = formatMonthLabel(state.month) + ' has ' + formatMoney(available, true) + ' available to spend. Saved so far can rise by ' + formatMoney(Math.max(0, available), true) + ' or less.';
      errEl.hidden = false;
      return;
    }
    const payload = {
      name: name,
      goal_amount: goal,
      saved_amount: saved,
      monthly_target: monthly,
      target_date: $('fund-date').value || '',
      icon: state.fundIcon || 'piggy',
      account_id: state.fundAccountId || '',
      month: state.month,
      already_in_savings: alreadyInSavings
    };
    if (state.editingFund) payload.id = state.editingFund.id;
    const btn = $('btn-save-fund');
    btn.disabled = true;
    try {
      const savedFund = await api('fund.save', payload);
      $('sheet-fund').close();
      showToast((state.editingFund ? 'Saved ' : 'Added ') + name + ' · ' + formatMonthLabel(state.month));
      await applyMutationResult(savedFund);
    } catch (err) {
      errEl.textContent = err.message || 'Could not save fund.';
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
    }
  }

  async function handleDeleteFund() {
    if (!state.editingFund) return;
    const del = $('btn-delete-fund');
    if (!state.fundDeleteArmed) {
      state.fundDeleteArmed = true;
      del.textContent = fundDeleteConfirmLabel(state.editingFund);
      del.classList.add('is-confirm');
      return;
    }
    del.disabled = true;
    try {
      const res = await api('fund.delete', { id: state.editingFund.id, month: state.month });
      $('sheet-fund').close();
      const returned = Number((res && res.returned) || 0);
      const historical = Number((res && res.historical) || 0);
      let toast = 'Deleted ' + state.editingFund.name;
      if (returned > 0) toast += ' · returned ' + formatMoney(returned, true) + ' to ' + formatMonthLabel(state.month);
      if (historical > 0) toast += ' · ' + formatMoney(historical, true) + ' already saved stays out of this month';
      showToast(toast);
      await applyMutationResult(res);
    } catch (err) {
      showToast(err.message || 'Could not delete fund');
      del.disabled = false;
    }
  }


  // ── v3: Income vs Spent · Net Surplus ─────────────────────────────────────
  function summaryOf() {
    return (state.data && state.data.summary) || {};
  }

  function excludeReasonLabel(reason) {
    const map = {
      user_excluded: 'Excluded by you',
      card_payoff: 'Card payment',
      internal_transfer: 'Transfer',
      savings_investment: 'Savings move',
      income_or_credit: 'Credit or refund',
      reimbursed_homeschool: 'Reimbursed',
      loan_disbursement: 'Loan deposit',
      sinking_fund: 'Sinking fund',
      refund: 'Refund',
      manual: 'Excluded'
    };
    if (String(reason || '').toLowerCase().indexOf('needs review:') === 0) return 'Needs review';
    return map[reason] || (reason ? String(reason).replace(/_/g, ' ') : 'Excluded');
  }

  function pendingMove() {
    return (state.data && state.data.pending_move) || null;
  }

  function renderMoveReview() {
    const pending = pendingMove();
    const count = Number((state.data && state.data.move_suggestion_count) || ((state.data && state.data.move_suggestions) || []).length || 0);
    const btn = $('btn-review-moves');
    if (pending) {
      btn.hidden = false;
      btn.textContent = 'A category move didn\'t finish';
      return;
    }
    if (!count) {
      btn.hidden = true;
      return;
    }
    btn.hidden = false;
    btn.textContent = count === 1
      ? '1 transaction can move to a new category'
      : count + ' transactions can move to new categories';
  }

  function renderExcludedReview() {
    const txs = (state.data && state.data.transactions) || [];
    const excluded = txs.filter((t) => t.excluded === true);
    const needs = txs.filter(needsReviewTx);
    const btn = $('btn-review-excluded');
    const viewBtn = $('btn-view-excluded');
    if (!needs.length) {
      btn.hidden = true;
    } else {
      btn.hidden = false;
      btn.textContent = needs.length === 1
        ? '1 transaction needs review'
        : needs.length + ' transactions need review';
    }
    if (!excluded.length) {
      viewBtn.hidden = true;
    } else {
      viewBtn.hidden = false;
      viewBtn.textContent = excluded.length === 1
        ? '1 excluded transaction · View'
        : excluded.length + ' excluded transactions · View';
    }
  }

  function renderIncomePlan() {
    const sm = summaryOf();
    const budgeted = Number(sm.budgeted_income !== undefined ? sm.budgeted_income : (sm.income_total || 0));
    const received = Number(sm.received_income !== undefined ? sm.received_income : (sm.income_total || 0));
    const mode = sm.income_mode === 'custom' ? 'custom' : 'actual';
    const savings = Number(sm.assigned_to_savings || 0);
    const leftAssign = Number(sm.left_to_assign !== undefined ? sm.left_to_assign : (budgeted - Number(sm.total_target || 0) - savings));
    const status = sm.assign_status || (Math.round(leftAssign * 100) === 0 ? 'balanced' : (leftAssign < 0 ? 'over' : 'left'));

    $('plan-budgeted').textContent = formatMoney(budgeted);
    $('plan-received-line').textContent = 'Received ' + formatMoney(received);
    $('plan-mode').textContent = mode === 'custom' ? 'Custom amount for this month' : 'Using received income';
    $('btn-log-income').hidden = received > 0;

    const mismatch = $('income-mismatch');
    const useActual = $('btn-use-actual-income');
    const compactMismatch = $('income-mismatch-compact');
    if (sm.income_mismatch) {
      mismatch.hidden = false;
      mismatch.textContent = 'Received income is ' + formatMoney(received) + ', but this month is budgeted at ' + formatMoney(budgeted) + '.';
      useActual.hidden = false;
      compactMismatch.hidden = state.incomeExpanded;
      compactMismatch.textContent = 'Received income differs from budgeted income';
    } else {
      mismatch.hidden = true;
      useActual.hidden = true;
      compactMismatch.hidden = true;
      compactMismatch.textContent = '';
    }

    const amountEl = $('assign-amount');
    const helpEl = $('assign-help');
    const labelEl = $('assign-label');
    const toggleStatus = $('income-toggle-status');
    if (status === 'balanced') {
      labelEl.textContent = 'Month balanced';
      amountEl.textContent = formatMoney(0);
      amountEl.className = 'plan-value tabular is-ok';
      helpEl.textContent = 'Every dollar of budgeted income is assigned to spending or savings.';
      toggleStatus.textContent = 'Month balanced';
      toggleStatus.className = 'balanced';
    } else if (status === 'over') {
      labelEl.textContent = 'Over-assigned';
      amountEl.textContent = formatMoney(Math.abs(leftAssign)) + ' over';
      amountEl.className = 'plan-value tabular is-over';
      helpEl.textContent = 'Assignments are higher than budgeted income. Lower a category or savings.';
      toggleStatus.textContent = formatMoney(Math.abs(leftAssign)) + ' over';
      toggleStatus.className = 'over';
    } else {
      labelEl.textContent = 'Left to assign';
      amountEl.textContent = formatMoney(leftAssign);
      amountEl.className = 'plan-value tabular';
      helpEl.textContent = received <= 0 && mode === 'actual'
        ? 'No income received yet. Log income or set a custom amount, then assign it.'
        : 'Tap Balance month to assign this leftover amount.';
      toggleStatus.textContent = formatMoney(leftAssign) + ' left';
      toggleStatus.className = '';
    }

    const fundsPlanned = viewApi().sinkingFundsPlanned((state.data && state.data.sinking_funds) || []);
    $('funds-planned-amount').textContent = formatMoney(fundsPlanned) + '/mo';

    $('income-plan').hidden = !state.incomeExpanded;
    $('btn-income-toggle').setAttribute('aria-expanded', state.incomeExpanded ? 'true' : 'false');
    $('btn-income-toggle').classList.toggle('is-open', state.incomeExpanded);
  }

  function setIncomeMode(mode) {
    state.incomeMode = mode === 'custom' ? 'custom' : 'actual';
    document.querySelectorAll('#sheet-income [data-income-mode]').forEach((btn) => {
      const active = btn.dataset.incomeMode === state.incomeMode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', active ? 'true' : 'false');
    });
    $('income-custom-field').hidden = state.incomeMode !== 'custom';
  }

  function openIncomeSheet() {
    const sm = summaryOf();
    const mode = sm.income_mode === 'custom' ? 'custom' : 'actual';
    $('sheet-income-sub').textContent = formatMonthLabel(state.month) + ' · received ' + formatMoney(sm.received_income || sm.income_total || 0);
    $('income-custom-amount').value = mode === 'custom' ? String(sm.budgeted_income || 0) : String(sm.received_income || sm.income_total || 0);
    $('income-error').hidden = true;
    setIncomeMode(mode);
    $('sheet-income').showModal();
    if (mode === 'custom') setTimeout(() => $('income-custom-amount').focus(), 60);
  }

  async function submitIncomeForm(e) {
    e.preventDefault();
    const errEl = $('income-error');
    const payload = { month: state.month, income_mode: state.incomeMode };
    if (state.incomeMode === 'custom') {
      const amt = parseMoneyInput($('income-custom-amount').value);
      if (!isFinite(amt) || amt < 0) {
        errEl.textContent = 'Enter a custom amount of $0 or more.';
        errEl.hidden = false;
        return;
      }
      payload.custom_amount = amt;
    }
    const btn = $('btn-save-income');
    btn.disabled = true;
    btn.textContent = 'Saving…';
    try {
      const saved = await api('income.save', payload);
      $('sheet-income').close();
      await applyMutationResult(saved);
      const savedAmt = state.incomeMode === 'custom' ? payload.custom_amount : (summaryOf().received_income || 0);
      showToast('Saved ' + formatMonthLabel(state.month) + ' income (' + formatMoney(state.incomeMode === 'custom' ? payload.custom_amount : savedAmt) + ')');
    } catch (err) {
      errEl.textContent = err.message || 'Could not save income.';
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Save income';
    }
  }

  async function useActualIncome() {
    try {
      const saved = await api('income.save', { month: state.month, income_mode: 'actual' });
      await applyMutationResult(saved);
      showToast(formatMonthLabel(state.month) + ' now uses received income');
    } catch (err) {
      showToast(err.message || 'Could not switch to received income');
    }
  }

  function updateBalanceStatus() {
    const income = Number(summaryOf().budgeted_income || 0);
    let assigned = parseMoneyInput(($('balance-savings') || {}).value);
    assigned += Number(summaryOf().fund_savings || 0);
    document.querySelectorAll('#balance-rows input[data-category]').forEach((inp) => {
      assigned += parseMoneyInput(inp.value) || 0;
    });
    const left = round2(income - assigned);
    const el = $('balance-status');
    if (Math.round(left * 100) === 0) el.textContent = 'Month balanced.';
    else if (left < 0) el.textContent = formatMoney(Math.abs(left)) + ' over-assigned.';
    else el.textContent = formatMoney(left) + ' left to assign.';
  }

  function openBalanceSheet() {
    const buckets = spendingBuckets((state.data && state.data.buckets) || []);
    const sm = summaryOf();
    $('sheet-balance-sub').textContent = formatMonthLabel(state.month) + ' · income ' + formatMoney(sm.budgeted_income || 0);
    const wrap = $('balance-rows');
    wrap.innerHTML = '';
    buckets.forEach((b) => {
      wrap.appendChild(balanceRow(b.category, b.target, b.category));
    });
    wrap.appendChild(balanceRow('Savings', sm.plan_savings !== undefined ? sm.plan_savings : (sm.assigned_to_savings || 0), ''));
    const fundNote = $('balance-fund-note');
    const fundSavings = Number(sm.fund_savings || 0);
    if (Math.round(fundSavings * 100) !== 0) {
      fundNote.hidden = false;
      fundNote.textContent = 'Sinking funds this month: ' + formatMoney(fundSavings, true) + '. Already counted in savings. The Savings field is extra savings only.';
    } else {
      fundNote.hidden = true;
      fundNote.textContent = '';
    }
    $('balance-error').hidden = true;
    updateBalanceStatus();
    $('sheet-balance').showModal();
  }

  function balanceRow(label, amount, category) {
    const row = document.createElement('label');
    row.className = 'balance-edit-row';
    const name = document.createElement('span');
    name.className = 'balance-edit-name';
    name.textContent = label;
    const input = document.createElement('input');
    input.type = 'text';
    input.inputMode = 'decimal';
    input.autocomplete = 'off';
    input.className = 'text-input tabular balance-edit-input';
    input.value = String(amount || 0);
    if (category) input.dataset.category = category;
    else input.id = 'balance-savings';
    input.setAttribute('aria-label', label + ' amount in dollars');
    input.addEventListener('input', updateBalanceStatus);
    row.append(name, input);
    return row;
  }

  async function submitBalanceForm(e) {
    e.preventDefault();
    const errEl = $('balance-error');
    const allocations = [];
    let invalid = false;
    document.querySelectorAll('#balance-rows input[data-category]').forEach((inp) => {
      const amt = parseMoneyInput(inp.value);
      if (!isFinite(amt) || amt < 0) invalid = true;
      allocations.push({ category: inp.dataset.category, target_amount: amt });
    });
    const savings = parseMoneyInput($('balance-savings').value);
    if (invalid || !isFinite(savings) || savings < 0) {
      errEl.textContent = 'Each amount must be $0 or more.';
      errEl.hidden = false;
      return;
    }
    const btn = $('btn-save-balance');
    btn.disabled = true;
    try {
      const savedPlan = await api('plan.save', { month: state.month, allocations: allocations, savings_amount: savings });
      $('sheet-balance').close();
      showToast('Saved ' + formatMonthLabel(state.month) + ' plan');
      await applyMutationResult(savedPlan);
    } catch (err) {
      errEl.textContent = err.message || 'Could not save this month.';
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
    }
  }

  function openSavingsSheet() {
    const sm = summaryOf();
    $('sheet-savings-sub').textContent = formatMonthLabel(state.month) + ' only';
    $('savings-assign-amount').value = String(sm.plan_savings !== undefined ? sm.plan_savings : (sm.assigned_to_savings || 0));
    $('savings-error').hidden = true;
    $('sheet-savings').showModal();
    setTimeout(() => $('savings-assign-amount').focus(), 60);
  }

  async function submitSavingsForm(e) {
    e.preventDefault();
    const errEl = $('savings-error');
    const amt = parseMoneyInput($('savings-assign-amount').value);
    if (!isFinite(amt) || amt < 0) {
      errEl.textContent = 'Enter a savings amount of $0 or more.';
      errEl.hidden = false;
      return;
    }
    const btn = $('btn-save-savings');
    btn.disabled = true;
    try {
      const savedSavings = await api('savings.save', { month: state.month, savings_amount: amt });
      $('sheet-savings').close();
      showToast('Saved ' + formatMonthLabel(state.month) + ' savings (' + formatMoney(amt) + ')');
      await applyMutationResult(savedSavings);
    } catch (err) {
      errEl.textContent = err.message || 'Could not save savings.';
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
    }
  }

  // ── v3: Month-end surplus sweep ───────────────────────────────────────────
  function sweepInfo() {
    const sm = summaryOf();
    const ms = (state.data && state.data.month_sweep) || { swept: false, total: 0 };
    const available = sm.sweep_available !== undefined
      ? Math.max(0, Number(sm.sweep_available || 0))
      : Math.max(0, Number(sm.left_to_spend || 0));
    return { swept: !!ms.swept, sweptTotal: Number(ms.total || 0), available: round2(available) };
  }

  function renderSweepRow() {
    const info = sweepInfo();
    const funds = (state.data && state.data.sinking_funds) || [];
    const row = $('sweep-row');
    const badge = $('sweep-badge');
    const btn = $('btn-open-sweep');
    badge.hidden = !info.swept;
    if (info.swept) badge.textContent = 'Swept ' + formatMoney(info.sweptTotal);
    const canSweep = info.available > 0 && funds.length > 0;
    btn.hidden = !canSweep;
    if (canSweep) {
      btn.textContent = info.swept
        ? 'Sweep ' + formatMoney(info.available) + ' more'
        : 'Sweep ' + formatMoney(info.available) + ' to Sinking Funds';
    }
    row.hidden = badge.hidden && btn.hidden;
  }

  function renderSweepFundPills() {
    const funds = (state.data && state.data.sinking_funds) || [];
    const wrap = $('sweep-fund-pills');
    wrap.innerHTML = '';
    for (const f of funds) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cat-pill' + (f.id === state.sweepFundId ? ' is-selected' : '');
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', f.id === state.sweepFundId ? 'true' : 'false');
      b.dataset.fundId = f.id;
      const name = document.createElement('span');
      name.className = 'cat-pill-name';
      name.textContent = f.name;
      b.appendChild(name);
      b.addEventListener('click', () => {
        state.sweepFundId = f.id;
        renderSweepFundPills();
      });
      wrap.appendChild(b);
    }
  }

  function renderSweepFundAmounts() {
    const funds = (state.data && state.data.sinking_funds) || [];
    const wrap = $('sweep-fund-amounts');
    wrap.innerHTML = '';
    for (const f of funds) {
      const row = document.createElement('label');
      row.className = 'sweep-fund-row';
      const name = document.createElement('span');
      name.className = 'sweep-fund-name';
      name.textContent = f.name;
      const inputWrap = document.createElement('span');
      inputWrap.className = 'amount-input-wrap sweep-fund-input';
      const prefix = document.createElement('span');
      prefix.className = 'amount-prefix';
      prefix.textContent = '$';
      const input = document.createElement('input');
      input.type = 'text';
      input.inputMode = 'decimal';
      input.autocomplete = 'off';
      input.placeholder = '0';
      input.className = 'text-input tabular';
      input.dataset.fundId = f.id;
      input.setAttribute('aria-label', 'Amount for ' + f.name);
      input.addEventListener('input', updateSweepAllocated);
      inputWrap.append(prefix, input);
      row.append(name, inputWrap);
      wrap.appendChild(row);
    }
    updateSweepAllocated();
  }

  function sweepAllocationsFromInputs() {
    const out = [];
    document.querySelectorAll('#sweep-fund-amounts input[data-fund-id]').forEach((inp) => {
      const v = parseMoneyInput(inp.value);
      if (isFinite(v) && v > 0) out.push({ fund_id: inp.dataset.fundId, amount: round2(v) });
    });
    return out;
  }

  function updateSweepAllocated() {
    const allocs = sweepAllocationsFromInputs();
    const sum = round2(allocs.reduce((s, a) => s + a.amount, 0));
    const target = parseMoneyInput($('sweep-amount').value);
    $('sweep-allocated').textContent = 'Allocated ' + formatMoney(sum, true) + (isFinite(target) ? ' of ' + formatMoney(target, true) : '');
  }

  function setSweepSplit(on) {
    state.sweepSplit = !!on;
    $('sweep-split').checked = !!on;
    $('sweep-single-field').hidden = !!on;
    $('sweep-multi-field').hidden = !on;
    if (on) updateSweepAllocated();
  }

  function openSweepSheet() {
    const info = sweepInfo();
    const funds = (state.data && state.data.sinking_funds) || [];
    if (!funds.length) { showToast('Add a sinking fund first'); return; }
    state.sweepFundId = funds.some((f) => f.id === state.sweepFundId) ? state.sweepFundId : funds[0].id;
    $('sheet-sweep-sub').textContent = 'This money comes from ' + formatMonthLabel(state.month) + ' · ' + formatMoney(info.available, true) + ' available' + (info.swept ? ' · already swept ' + formatMoney(info.sweptTotal, true) : '');
    $('sweep-amount').value = info.available > 0 ? info.available.toFixed(2) : '';
    $('sweep-error').hidden = true;
    setSweepSplit(false);
    renderSweepFundPills();
    renderSweepFundAmounts();
    $('sheet-sweep').showModal();
  }

  async function submitSweepForm(e) {
    e.preventDefault();
    const errEl = $('sweep-error');
    const amount = parseMoneyInput($('sweep-amount').value);
    let allocations = [];
    if (!isFinite(amount) || amount <= 0) {
      errEl.textContent = 'Enter an amount greater than $0.';
      errEl.hidden = false;
      return;
    }
    const sweepAvailable = sweepInfo().available;
    if (round2(amount) - sweepAvailable > 0.001) {
      errEl.textContent = formatMonthLabel(state.month) + ' has ' + formatMoney(sweepAvailable, true) + ' available to sweep. Sweep ' + formatMoney(sweepAvailable, true) + ' or less.';
      errEl.hidden = false;
      return;
    }
    if (state.sweepSplit) {
      allocations = sweepAllocationsFromInputs();
      const sum = round2(allocations.reduce((s, a) => s + a.amount, 0));
      if (!allocations.length) {
        errEl.textContent = 'Enter an amount for at least one fund.';
        errEl.hidden = false;
        return;
      }
      if (Math.round(sum * 100) !== Math.round(amount * 100)) {
        errEl.textContent = 'Fund amounts add up to ' + formatMoney(sum, true) + ', but the sweep amount is ' + formatMoney(amount, true) + '.';
        errEl.hidden = false;
        return;
      }
    } else {
      if (!state.sweepFundId) {
        errEl.textContent = 'Pick a sinking fund.';
        errEl.hidden = false;
        return;
      }
      allocations = [{ fund_id: state.sweepFundId, amount: round2(amount) }];
    }
    errEl.hidden = true;
    const btn = $('btn-sweep-submit');
    btn.disabled = true;
    btn.textContent = 'Sweeping…';
    try {
      const res = await api('surplus.sweep', { month: state.month, allocations: allocations });
      $('sheet-sweep').close();
      const total = res && res.total !== undefined ? res.total : allocations.reduce((s, a) => s + a.amount, 0);
      showToast('Swept ' + formatMoney(total, true) + ' to ' + (allocations.length === 1 ? 'Sinking Funds' : allocations.length + ' funds'));
      await applyMutationResult(res);
    } catch (err) {
      errEl.textContent = err.message || 'Could not sweep surplus.';
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Sweep to Funds';
    }
  }

  // ── v3: Exclude / Reimbursed + Split ──────────────────────────────────────
  function updateExcludeButton(tx) {
    const btn = $('btn-toggle-exclude');
    const excluded = !!(tx && tx.excluded === true);
    btn.textContent = excluded ? 'Restore to budget' : 'Exclude / Reimbursed';
    btn.setAttribute('aria-pressed', excluded ? 'true' : 'false');
    btn.classList.toggle('is-active', excluded);
    btn.disabled = false;
  }

  async function toggleExcludeTx() {
    const tx = state.editingTx;
    if (!tx) return;
    const next = !(tx.excluded === true);
    const btn = $('btn-toggle-exclude');
    btn.disabled = true;
    try {
      const excluded = await api('tx.update', { tx_id: tx.tx_id, excluded: next });
      $('sheet-tx').close();
      showToast(next ? 'Excluded from totals' : 'Restored to budget');
      await applyMutationKeepingScroll(excluded);
    } catch (err) {
      showToast(err.message || 'Could not update transaction');
      btn.disabled = false;
    }
  }

  function resetSplitPanel() {
    $('tx-split-panel').hidden = true;
    $('btn-toggle-split').setAttribute('aria-expanded', 'false');
    $('btn-toggle-split').classList.remove('is-active');
    $('split-amount').value = '';
    $('split-error').hidden = true;
    updateSplitRemainder();
  }

  function updateSplitRemainder() {
    const tx = state.editingTx;
    const total = tx ? Math.abs(Number(tx.amount || 0)) : 0;
    const part1 = parseMoneyInput($('split-amount').value);
    const el = $('split-remainder');
    if (!isFinite(part1) || part1 <= 0) {
      el.textContent = formatMoney(total, true);
      return;
    }
    el.textContent = formatMoney(Math.max(0, round2(total - round2(part1))), true);
  }

  function renderSplitPills() {
    const buckets = spendingBuckets((state.data && state.data.buckets) || []);
    const pick1 = (c) => { state.splitCat1 = c; renderSplitPills(); };
    const pick2 = (c) => { state.splitCat2 = c; renderSplitPills(); };
    renderCategoryPills($('split-cat1-pills'), buckets, state.splitCat1, pick1);
    renderCategoryPills($('split-cat2-pills'), buckets, state.splitCat2, pick2);
  }

  function toggleSplitPanel() {
    const tx = state.editingTx;
    if (!tx) return;
    const panel = $('tx-split-panel');
    const open = panel.hidden;
    if (!open) { resetSplitPanel(); return; }
    panel.hidden = false;
    $('btn-toggle-split').setAttribute('aria-expanded', 'true');
    $('btn-toggle-split').classList.add('is-active');
    const buckets = spendingBuckets((state.data && state.data.buckets) || []);
    state.splitCat1 = buckets.some((b) => b.category === tx.category) ? tx.category : (buckets[0] && buckets[0].category) || '';
    const other = buckets.find((b) => b.category !== state.splitCat1);
    state.splitCat2 = other ? other.category : state.splitCat1;
    const half = Math.floor(Math.abs(Number(tx.amount || 0)) * 100 / 2) / 100;
    $('split-amount').value = half > 0 ? half.toFixed(2) : '';
    $('split-error').hidden = true;
    renderSplitPills();
    updateSplitRemainder();
    setTimeout(() => panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 30);
  }

  async function submitSplitTx() {
    const tx = state.editingTx;
    if (!tx) return;
    const errEl = $('split-error');
    const total = round2(Math.abs(tx.amount));
    const part1 = round2(parseMoneyInput($('split-amount').value));
    if (!isFinite(part1) || part1 <= 0 || part1 >= total) {
      errEl.textContent = 'Part 1 must be more than $0 and less than ' + formatMoney(total, true) + '.';
      errEl.hidden = false;
      return;
    }
    if (!state.splitCat1 || !state.splitCat2) {
      errEl.textContent = 'Pick both categories.';
      errEl.hidden = false;
      return;
    }
    errEl.hidden = true;
    const btn = $('btn-split-tx');
    btn.disabled = true;
    try {
      const split = await api('tx.split', {
        id: tx.tx_id,
        part1_amount: part1,
        part1_category: state.splitCat1,
        part2_category: state.splitCat2
      });
      $('sheet-tx').close();
      showToast('Split into ' + formatMoney(part1, true) + ' ' + state.splitCat1 + ' + ' + formatMoney(round2(total - part1), true) + ' ' + state.splitCat2);
      await applyMutationKeepingScroll(split);
    } catch (err) {
      errEl.textContent = err.message || 'Could not split transaction.';
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
    }
  }

  function savingsAccounts() {
    return (state.data && state.data.savings_accounts) || [];
  }

  function accountById(id) {
    return savingsAccounts().find((a) => a.account_id === id) || null;
  }

  function formatUpdated(iso) {
    if (!iso) return 'Balance not updated yet';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return 'Updated ' + iso;
    return 'Updated ' + new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d);
  }

  function showTab(tab) {
    const next = tab === 'activity' || tab === 'funds' ? tab : 'budget';
    state.tab = next;
    ['budget', 'activity', 'funds'].forEach((name) => {
      const panel = $('panel-' + name);
      const btn = $('tab-' + name);
      if (panel) panel.hidden = name !== next;
      if (btn) {
        btn.classList.toggle('is-active', name === next);
        if (name === next) btn.setAttribute('aria-current', 'page');
        else btn.removeAttribute('aria-current');
      }
    });
    window.scrollTo(0, 0);
  }

  function showMonthView() {
    state.view = 'month';
    $('savings-view').hidden = true;
    $('savings-setup-view').hidden = true;
    $('moves-view').hidden = true;
    $('app-view').hidden = false;
    showTab(state.tab || 'budget');
  }

  function showSavingsView() {
    state.view = 'savings';
    $('app-view').hidden = true;
    $('savings-setup-view').hidden = true;
    $('moves-view').hidden = true;
    $('savings-view').hidden = false;
    renderSavingsOverview();
  }

  function showSavingsSetup(accountId) {
    state.view = 'savings-setup';
    if (accountId) state.savingsAccountId = accountId;
    $('app-view').hidden = true;
    $('savings-view').hidden = true;
    $('moves-view').hidden = true;
    $('savings-setup-view').hidden = false;
    renderSavingsSetup(true);
  }

  function renderAllocBar(account) {
    const bar = document.createElement('div');
    bar.className = 'alloc-bar';
    const balance = account.balance_missing ? 0 : Number(account.balance || 0);
    const min = Number(account.minimum_balance || 0);
    const funds = account.funds || [];
    if (balance > 0) {
      const minSeg = document.createElement('span');
      minSeg.className = 'alloc-seg is-min';
      minSeg.style.width = Math.min(100, (min / balance) * 100) + '%';
      bar.appendChild(minSeg);
      funds.forEach((f, i) => {
        const seg = document.createElement('span');
        seg.className = 'alloc-seg';
        seg.style.background = FUND_BAR_COLORS[i % FUND_BAR_COLORS.length];
        seg.style.width = Math.max(0, (Number(f.saved_amount || 0) / balance) * 100) + '%';
        bar.appendChild(seg);
      });
      const used = min + funds.reduce((s, f) => s + Number(f.saved_amount || 0), 0);
      const free = Math.max(0, balance - used);
      if (free > 0) {
        const seg = document.createElement('span');
        seg.className = 'alloc-seg is-free';
        seg.style.width = (free / balance) * 100 + '%';
        bar.appendChild(seg);
      }
    }
    return bar;
  }

  function renderSavingsOverview() {
    const wrap = $('savings-overview');
    wrap.innerHTML = '';
    const accounts = savingsAccounts();
    accounts.forEach((account) => {
      const card = document.createElement('section');
      card.className = 'hero-card savings-account-card';
      const head = document.createElement('div');
      head.className = 'savings-account-head';
      head.innerHTML = '<span class="savings-account-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/></svg></span>';
      const titles = document.createElement('div');
      titles.innerHTML = '<div class="savings-account-name"></div><div class="savings-account-meta"></div><div class="savings-account-updated"></div>';
      titles.children[0].textContent = account.name;
      if (account.is_manual) {
        const pill = document.createElement('span');
        pill.className = 'manual-pill';
        pill.textContent = 'Manual';
        titles.children[0].appendChild(pill);
      }
      titles.children[1].textContent = account.is_manual
        ? (account.balance_missing ? 'No Fold Reserve balance set yet' : 'Manual balance, not synced from the bank')
        : (account.balance_missing ? 'No balance from bank sync yet' : 'Actual balance from bank sync');
      titles.children[2].textContent = account.balance_missing ? '' : formatUpdated(account.last_updated);
      head.appendChild(titles);
      card.appendChild(head);

      const label = document.createElement('div');
      label.className = 'savings-balance-label';
      label.textContent = 'Actual balance';
      const bal = document.createElement('div');
      bal.className = 'savings-balance tabular' + (account.balance_missing ? ' missing-balance' : '');
      bal.textContent = account.balance_missing ? 'Balance unavailable' : formatMoney(account.balance);
      card.append(label, bal);
      if (!account.balance_missing) card.appendChild(renderAllocBar(account));

      const minLine = document.createElement('div');
      minLine.className = 'savings-line';
      minLine.innerHTML = '<span>Minimum balance, kept aside</span><strong class="tabular"></strong>';
      minLine.lastChild.textContent = formatMoney(account.minimum_balance);
      const avail = document.createElement('div');
      avail.className = 'savings-line';
      avail.innerHTML = '<span>Available for sinking funds</span><strong class="tabular"></strong>';
      avail.lastChild.textContent = account.available_for_funds === null
        ? (account.is_manual ? 'Set a Fold Reserve balance' : 'Waiting for bank sync')
        : formatMoney(account.available_for_funds);
      card.append(minLine, avail);
      if (account.is_manual) {
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.className = 'action-btn action-secondary full-width savings-edit-balance';
        edit.textContent = account.balance_missing ? 'Set Fold Reserve balance' : 'Edit Fold Reserve balance';
        edit.setAttribute('aria-label', (account.balance_missing ? 'Set' : 'Edit') + ' Fold Reserve balance and minimum');
        edit.addEventListener('click', openFoldBalanceSheet);
        card.appendChild(edit);
      }
      wrap.appendChild(card);

      const assignHead = document.createElement('div');
      assignHead.className = 'section-head';
      assignHead.innerHTML = '<h2 class="section-title"></h2>';
      assignHead.firstChild.textContent = account.available_for_funds === null
        ? 'Allocations'
        : ('Where the ' + formatMoney(account.available_for_funds) + ' is assigned');
      const adjust = document.createElement('button');
      adjust.type = 'button';
      adjust.className = 'text-btn';
      adjust.textContent = 'Adjust';
      adjust.addEventListener('click', () => showSavingsSetup(account.account_id));
      assignHead.appendChild(adjust);
      wrap.appendChild(assignHead);

      const list = document.createElement('div');
      list.className = 'surface-list';
      (account.funds || []).forEach((f, i) => {
        const row = document.createElement('div');
        row.className = 'savings-assign-row';
        row.innerHTML = '<span class="fund-icon"></span><span class="color-dot"></span><span class="fund-name"></span><strong class="tabular"></strong>';
        row.querySelector('.fund-icon').innerHTML = fundIcon(f.icon);
        row.querySelector('.color-dot').style.background = FUND_BAR_COLORS[i % FUND_BAR_COLORS.length];
        row.querySelector('.fund-name').textContent = f.name;
        row.querySelector('strong').textContent = formatMoney(f.saved_amount);
        list.appendChild(row);
      });
      const unassigned = document.createElement('div');
      unassigned.className = 'savings-assign-row';
      unassigned.innerHTML = '<span class="fund-icon"></span><span><span class="fund-name">Unassigned</span><div class="fund-account-sub">Not set aside for a fund yet</div></span><strong class="tabular"></strong>';
      unassigned.querySelector('strong').textContent = account.unassigned === null ? '—' : formatMoney(account.unassigned);
      list.appendChild(unassigned);
      wrap.appendChild(list);

      const belowWarn = belowMinimumWarning(account);
      if (belowWarn) {
        const warn = document.createElement('p');
        warn.className = 'inline-alert';
        warn.setAttribute('role', 'alert');
        warn.textContent = belowWarn;
        wrap.appendChild(warn);
      }
      if (account.over_allocated) {
        const warn = document.createElement('p');
        warn.className = 'inline-alert';
        warn.setAttribute('role', 'alert');
        warn.textContent = 'Allocations exceed the ' + formatMoney(account.available_for_funds) + ' above the minimum by ' + formatMoney(account.over_amount) + '.';
        wrap.appendChild(warn);
      }
      if (account.pending_total > 0) {
        const pending = document.createElement('p');
        pending.className = 'assign-help';
        pending.textContent = account.is_manual
          ? (formatMoney(account.pending_total, true) + ' is pending transfer until you tap Transferred.')
          : (formatMoney(account.pending_total, true) + ' is pending transfer until the bank sync shows it.');
        wrap.appendChild(pending);
        if (account.is_manual) {
          const actions = document.createElement('div');
          actions.className = 'savings-pending-actions';
          (account.funds || []).forEach((linked) => {
            if (!(Number(linked.pending_amount) > 0)) return;
            const fund = ((state.data && state.data.sinking_funds) || []).find((f) => f.id === linked.id) || linked;
            actions.appendChild(renderManualPendingPanel(Object.assign({}, fund, {
              pending_amount: linked.pending_amount,
              account_is_manual: true,
              name: linked.name
            }), 'savings'));
          });
          wrap.appendChild(actions);
        }
      }
    });
    const note = document.createElement('p');
    note.className = 'assign-help';
    note.textContent = 'Assigning money that\'s already in savings doesn\'t change this month\'s left to spend.';
    wrap.appendChild(note);
  }

  function renderFundAccountPicker(selected) {
    const wrap = $('fund-account-pills');
    wrap.innerHTML = '';
    const options = [{ account_id: '', name: 'Not linked' }].concat(SAVINGS_ACCOUNTS);
    options.forEach((acct) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cat-pill' + ((selected || '') === acct.account_id ? ' is-selected' : '');
      btn.setAttribute('role', 'radio');
      btn.textContent = acct.name;
      btn.addEventListener('click', () => {
        state.fundAccountId = acct.account_id;
        renderFundAccountPicker(acct.account_id);
      });
      wrap.appendChild(btn);
    });
  }

  function setupAllocationsFromInputs() {
    const out = [];
    document.querySelectorAll('#setup-fund-rows input[data-fund-id]').forEach((inp) => {
      out.push({ fund_id: inp.dataset.fundId, amount: round2(parseMoneyInput(inp.value) || 0) });
    });
    return out;
  }

  function updateSetupMath() {
    const account = accountById(state.savingsAccountId);
    if (!account) return;
    const minimum = parseMoneyInput($('setup-minimum').value) || 0;
    const allocs = setupAllocationsFromInputs();
    const allocated = round2(allocs.reduce((s, a) => s + a.amount, 0));
    const available = account.balance_missing ? null : round2(Math.max(0, Number(account.balance) - minimum));
    const unassigned = available === null ? null : round2(available - allocated);
    $('setup-minimum-help').textContent = account.balance_missing
      ? (account.is_manual
        ? 'Kept aside before any sinking funds are counted. Set the Fold Reserve balance first.'
        : 'Kept aside before any sinking funds are counted. Bank balance is not available yet.')
      : ('Kept aside before any sinking funds are counted. ' + formatMoney(account.balance) + ' − ' + formatMoney(minimum) + ' = ' + formatMoney(available) + ' available.');
    $('setup-assign-heading').textContent = available === null ? 'Assign sinking funds' : ('Assign the ' + formatMoney(available));
    const bar = $('setup-alloc-bar');
    bar.innerHTML = '';
    const fake = Object.assign({}, account, {
      minimum_balance: minimum,
      funds: allocs.map((a) => {
        const fund = ((state.data && state.data.sinking_funds) || []).find((f) => f.id === a.fund_id) || {};
        return { saved_amount: a.amount, name: fund.name };
      })
    });
    if (!account.balance_missing) bar.appendChild(renderAllocBar(fake));
    const line = document.createElement('div');
    line.className = 'savings-line';
    line.innerHTML = '<span></span><strong class="tabular"></strong>';
    line.firstChild.textContent = available === null ? 'Unassigned' : ('Unassigned of ' + formatMoney(available));
    line.lastChild.textContent = unassigned === null ? '—' : formatMoney(unassigned);
    bar.appendChild(line);
    const warn = $('setup-over-warning');
    const fakeAccount = Object.assign({}, account, {
      minimum_balance: minimum,
      allocated: allocated,
      available_for_funds: available,
      below_minimum: !account.balance_missing && (
        Number(account.balance) - minimum < -0.001
        || Number(account.balance) - allocated - minimum < -0.001
      )
    });
    const belowWarn = belowMinimumWarning(fakeAccount, allocated);
    if (belowWarn) {
      warn.hidden = false;
      warn.textContent = belowWarn;
    } else if (available !== null && allocated - available > 0.001) {
      warn.hidden = false;
      warn.textContent = 'Allocations exceed the ' + formatMoney(available) + ' above the minimum by ' + formatMoney(allocated - available) + '.';
    } else {
      warn.hidden = true;
    }
  }

  function openFoldBalanceSheet() {
    const account = foldReserveAccount();
    if (!account) return;
    $('fold-balance-amount').value = account.balance_missing ? '' : String(account.balance);
    $('fold-minimum-amount').value = String(account.minimum_balance || 0);
    $('fold-balance-error').hidden = true;
    $('sheet-fold-balance').showModal();
    setTimeout(() => $('fold-balance-amount').focus(), 60);
  }

  async function submitFoldBalance(e) {
    e.preventDefault();
    const errEl = $('fold-balance-error');
    const balance = parseMoneyInput($('fold-balance-amount').value);
    const minimum = parseMoneyInput($('fold-minimum-amount').value);
    if ($('fold-balance-amount').value.trim() === '' || !isFinite(balance) || balance < 0) {
      errEl.textContent = 'Enter a Fold Reserve balance of $0 or more.';
      errEl.hidden = false;
      return;
    }
    if (!isFinite(minimum) || minimum < 0) {
      errEl.textContent = 'Enter a minimum balance of $0 or more.';
      errEl.hidden = false;
      return;
    }
    const btn = $('btn-save-fold-balance');
    btn.disabled = true;
    try {
      const savedFold = await api('savings.balance.save', {
        account_id: 'fold_reserve',
        balance: balance,
        minimum_balance: minimum
      });
      $('sheet-fold-balance').close();
      showToast('Saved Fold Reserve balance (' + formatMoney(balance, true) + ')');
      await applyMutationResult(savedFold);
      if (savedFold && Array.isArray(savedFold.savings_accounts) && state.data) {
        state.data.savings_accounts = savedFold.savings_accounts;
        writeBudgetCache(state.data);
      }
      if (state.view === 'savings') renderSavingsOverview();
      if (state.view === 'savings-setup') renderSavingsSetup(true);
    } catch (err) {
      errEl.textContent = err.message || 'Could not save Fold Reserve.';
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
    }
  }

  function renderSavingsSetup(resetFields) {
    const list = $('setup-account-list');
    list.innerHTML = '';
    savingsAccounts().forEach((account) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'setup-account-row' + (account.account_id === state.savingsAccountId ? ' is-selected' : '');
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', account.account_id === state.savingsAccountId ? 'true' : 'false');
      btn.innerHTML = '<span class="setup-radio" aria-hidden="true"></span><span class="fund-name"></span><strong class="tabular"></strong>';
      btn.querySelector('.fund-name').textContent = account.name;
      btn.querySelector('strong').textContent = account.balance_missing ? 'Unavailable' : formatMoney(account.balance);
      btn.addEventListener('click', () => {
        state.savingsAccountId = account.account_id;
        renderSavingsSetup(true);
      });
      list.appendChild(btn);
    });
    const account = accountById(state.savingsAccountId) || savingsAccounts()[0];
    if (account && resetFields) $('setup-minimum').value = String(account.minimum_balance || 0);
    const funds = ((state.data && state.data.sinking_funds) || []).filter((f) => f.account_id === state.savingsAccountId);
    const rows = $('setup-fund-rows');
    rows.innerHTML = '';
    $('setup-empty-funds').hidden = funds.length > 0;
    funds.forEach((f, i) => {
      const row = document.createElement('label');
      row.className = 'setup-fund-row';
      row.innerHTML = '<span class="fund-icon"></span><span class="color-dot"></span><span class="fund-name"></span><span class="setup-fund-input"><span class="amount-prefix">$</span><input class="setup-amount-input tabular" inputmode="decimal" /></span>';
      row.querySelector('.fund-icon').innerHTML = fundIcon(f.icon);
      row.querySelector('.color-dot').style.background = FUND_BAR_COLORS[i % FUND_BAR_COLORS.length];
      row.querySelector('.fund-name').textContent = f.name;
      const input = row.querySelector('input');
      input.dataset.fundId = f.id;
      input.value = String(f.saved_amount || 0);
      input.setAttribute('aria-label', f.name + ' allocation');
      input.addEventListener('input', updateSetupMath);
      rows.appendChild(row);
    });
    $('setup-error').hidden = true;
    updateSetupMath();
  }

  async function saveAllocations() {
    const errEl = $('setup-error');
    const minimum = parseMoneyInput($('setup-minimum').value);
    if (!isFinite(minimum) || minimum < 0) {
      errEl.textContent = 'Enter a minimum balance of $0 or more.';
      errEl.hidden = false;
      return;
    }
    const allocations = setupAllocationsFromInputs();
    if (allocations.some((a) => !isFinite(a.amount) || a.amount < 0)) {
      errEl.textContent = 'Each allocation must be $0 or more.';
      errEl.hidden = false;
      return;
    }
    const btn = $('btn-save-allocations');
    btn.disabled = true;
    try {
      const res = await api('savings.allocate', {
        account_id: state.savingsAccountId,
        minimum_balance: minimum,
        allocations: allocations
      });
      await applyMutationResult(res);
      showSavingsView();
      showToast(res && res.warning ? res.warning : 'Saved allocations · month left to spend unchanged');
    } catch (err) {
      errEl.textContent = err.message || 'Could not save allocations.';
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
    }
  }

  function canMarkRefund(tx) {
    if (!tx || isIncomeTx(tx) || tx.fund_id) return false;
    if (tx.refund_eligible === true) return true;
    if (tx.refund_eligible === false) return false;
    const reason = String(tx.exclude_reason || '').toLowerCase();
    if (tx.excluded !== true || tx.direction !== 'in') return false;
    if (reason === 'user_excluded' || reason === 'card_payoff' || reason === 'internal_transfer' || reason === 'savings_investment' || reason === 'sinking_fund' || reason === 'loan_disbursement') return false;
    if (/\b(cashback|cash back|reward|micro.?deposit|acctverify|verification)\b/i.test(tx.description || '')) return false;
    if (isRefundTx(tx)) return false;
    return reason.indexOf('card refund/credit') !== -1 || /\b(refund|reversal)\b/i.test(tx.description || '');
  }

  function renderRefundBox(tx) {
    const box = $('tx-refund-box');
    const show = canMarkRefund(tx);
    box.hidden = !show;
    if (!show) return;
    const buckets = spendingBuckets((state.data && state.data.buckets) || []);
    const suggested = tx.suggested_refund_category || '';
    state.refundCategory = buckets.some((b) => b.category === suggested) ? suggested : '';
    const pick = (cat) => {
      state.refundCategory = cat;
      renderCategoryPills($('tx-refund-pills'), buckets, state.refundCategory, pick);
      $('btn-mark-refund').disabled = !state.refundCategory;
    };
    renderCategoryPills($('tx-refund-pills'), buckets, state.refundCategory, pick);
    $('btn-mark-refund').disabled = !state.refundCategory;
  }

  async function markTxRefund() {
    const tx = state.editingTx;
    if (!tx || !state.refundCategory) {
      showToast('Choose a category for this refund');
      return;
    }
    const btn = $('btn-mark-refund');
    btn.disabled = true;
    try {
      const refunded = await api('tx.refund', { tx_id: tx.tx_id, category: state.refundCategory, mark_refund: true });
      $('sheet-tx').close();
      state.filterNeedsReview = false;
      state.filterExcluded = false;
      showToast('Refund counted in ' + state.refundCategory);
      await applyMutationKeepingScroll(refunded);
    } catch (err) {
      showToast(err.message || 'Could not mark this refund');
    } finally {
      btn.disabled = false;
    }
  }

  function selectedMoveIds() {
    return Object.keys(state.moveSelected).filter((id) => state.moveSelected[id]);
  }

  function moveSuggestions() {
    return (state.data && state.data.move_suggestions) || [];
  }

  function showMovesView() {
    state.view = 'moves';
    state.moveTargets = true;
    state.moveRequestId = '';
    state.applyingMoves = false;
    const selected = {};
    moveSuggestions().forEach((s) => { selected[s.tx_id] = !!s.selected; });
    state.moveSelected = selected;
    $('app-view').hidden = true;
    $('savings-view').hidden = true;
    $('savings-setup-view').hidden = true;
    $('moves-view').hidden = false;
    renderMovesScreen();
  }

  function previewMovesLocal() {
    const suggestions = moveSuggestions();
    const selected = selectedMoveIds();
    const buckets = spendingBuckets((state.data && state.data.buckets) || []);
    const before = {};
    buckets.forEach((b) => { before[b.category] = Number(b.target || 0); });
    const after = Object.assign({}, before);
    if (state.moveTargets) {
      const wantFrom = {};
      const wantTo = {};
      suggestions.forEach((s) => {
        if (!state.moveSelected[s.tx_id]) return;
        wantFrom[s.from_category] = round2((wantFrom[s.from_category] || 0) + Number(s.amount || 0));
        wantTo[s.to_category] = round2((wantTo[s.to_category] || 0) + Number(s.amount || 0));
      });
      let taken = 0;
      Object.keys(wantFrom).forEach((cat) => {
        const avail = Math.max(0, Number(after[cat] || 0));
        const take = Math.min(avail, wantFrom[cat]);
        after[cat] = round2(avail - take);
        taken += take;
      });
      const requested = Object.keys(wantTo).reduce((s, c) => s + wantTo[c], 0);
      const dest = Object.keys(wantTo);
      let assigned = 0;
      dest.forEach((cat, idx) => {
        const add = !requested ? 0 : (idx === dest.length - 1 ? round2(taken - assigned) : round2(taken * (wantTo[cat] / requested)));
        after[cat] = round2(Number(after[cat] || 0) + Math.max(0, add));
        assigned = round2(assigned + Math.max(0, add));
      });
    }
    return { before: before, after: after, selectedCount: selected.length, selectedAmount: suggestions.filter((s) => state.moveSelected[s.tx_id]).reduce((s, t) => s + Number(t.amount || 0), 0) };
  }

  function renderPendingMoves() {
    const pending = pendingMove();
    const notice = $('moves-pending');
    const list = $('moves-pending-list');
    const finishBtn = $('btn-finish-moves');
    const applyBtn = $('btn-apply-moves');
    list.innerHTML = '';
    if (!pending) {
      notice.hidden = true;
      list.hidden = true;
      finishBtn.hidden = true;
      applyBtn.hidden = false;
      $('moves-target-field').hidden = false;
      $('moves-help').hidden = false;
      $('moves-help').textContent = 'Clear matches are selected. Uncheck any you want to leave. Nothing moves until you tap Apply.';
      return false;
    }
    notice.hidden = false;
    notice.textContent = 'This month has an unfinished category move. Finish it before applying a different selection.';
    list.hidden = false;
    (pending.moves || []).forEach((row) => {
      const item = document.createElement('div');
      item.className = 'move-row';
      const body = document.createElement('span');
      body.className = 'move-body';
      const title = document.createElement('span');
      title.className = 'move-title';
      title.textContent = row.description || row.to_category;
      const meta = document.createElement('span');
      meta.className = 'move-meta';
      meta.textContent = (row.from_category || '') + ' → ' + (row.to_category || '') + (row.done ? ' · moved' : ' · not moved yet');
      body.append(title, meta);
      const amt = document.createElement('strong');
      amt.className = 'tabular';
      amt.textContent = formatMoney(row.amount, true);
      item.append(body, amt);
      list.appendChild(item);
    });
    finishBtn.hidden = false;
    finishBtn.disabled = state.applyingMoves;
    applyBtn.hidden = true;
    $('moves-target-field').hidden = true;
    $('moves-preview').hidden = true;
    $('moves-help').hidden = false;
    $('moves-help').textContent = pending.move_targets
      ? 'Finish this move to complete the remaining transactions and this month\'s targets.'
      : 'Finish this move to complete the remaining transactions. Targets stay as they are.';
    return true;
  }

  function renderMovesScreen() {
    $('moves-month-label').textContent = formatMonthLabel(state.month);
    const wrap = $('moves-groups');
    wrap.innerHTML = '';
    const suggestions = moveSuggestions();
    const empty = $('moves-empty');
    const unfinished = renderPendingMoves();
    if (!suggestions.length) {
      empty.hidden = unfinished;
      $('moves-apply-bar').hidden = !unfinished;
      if (unfinished) updateMovesSummary();
      return;
    }
    empty.hidden = true;
    $('moves-apply-bar').hidden = false;
    const groupOrder = ['Medical', 'Utilities', 'Insurance', 'Debt', 'Subscriptions', 'Clothing', 'Gifts & Holidays'];
    const groups = {};
    suggestions.forEach((s) => {
      if (!groups[s.to_category]) groups[s.to_category] = [];
      groups[s.to_category].push(s);
    });
    groupOrder.concat(Object.keys(groups).filter((cat) => groupOrder.indexOf(cat) === -1)).forEach((cat) => {
      if (!groups[cat]) return;
      const section = document.createElement('section');
      section.className = 'section';
      const head = document.createElement('h2');
      head.className = 'section-title';
      head.textContent = cat;
      section.appendChild(head);
      const list = document.createElement('div');
      list.className = 'surface-list';
      groups[cat].forEach((s) => {
        const row = document.createElement('label');
        row.className = 'move-row';
        const check = document.createElement('input');
        check.type = 'checkbox';
        check.checked = !!state.moveSelected[s.tx_id];
        check.setAttribute('aria-label', 'Move ' + (s.description || 'transaction') + ' to ' + s.to_category);
        check.addEventListener('change', () => {
          state.moveSelected[s.tx_id] = check.checked;
          updateMovesSummary();
        });
        const body = document.createElement('span');
        body.className = 'move-body';
        const title = document.createElement('span');
        title.className = 'move-title';
        title.textContent = s.description || s.to_category;
        const meta = document.createElement('span');
        meta.className = 'move-meta';
        meta.textContent = formatShortDate(s.date) + ' · ' + s.from_category + ' → ' + s.to_category;
        body.append(title, meta);
        if (!s.clear && s.reason) {
          const why = document.createElement('span');
          why.className = 'move-reason';
          why.textContent = s.reason;
          body.appendChild(why);
        }
        const amt = document.createElement('strong');
        amt.className = 'tabular';
        amt.textContent = formatMoney(s.amount, true);
        row.append(check, body, amt);
        list.appendChild(row);
      });
      section.appendChild(list);
      wrap.appendChild(section);
    });
    updateMovesSummary();
  }

  function updateMovesSummary() {
    document.querySelectorAll('#moves-target-mode [data-move-targets]').forEach((btn) => {
      const on = btn.dataset.moveTargets === 'yes';
      const active = state.moveTargets ? on : !on;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', active ? 'true' : 'false');
    });
    const preview = previewMovesLocal();
    const pending = pendingMove();
    const summary = $('moves-summary');
    summary.textContent = pending
      ? 'Finish the unfinished move first'
      : preview.selectedCount
        ? preview.selectedCount + (preview.selectedCount === 1 ? ' transaction · ' : ' transactions · ') + formatMoney(preview.selectedAmount, true)
        : 'No transactions selected';
    const rows = $('moves-preview-rows');
    rows.innerHTML = '';
    const cats = {};
    Object.keys(preview.before).forEach((c) => { cats[c] = true; });
    Object.keys(preview.after).forEach((c) => { cats[c] = true; });
    Object.keys(cats).sort().forEach((cat) => {
      if (Math.round((preview.before[cat] || 0) * 100) === Math.round((preview.after[cat] || 0) * 100)) return;
      const row = document.createElement('div');
      row.className = 'deposit-summary-row tabular';
      row.innerHTML = '<span></span><strong></strong>';
      row.firstChild.textContent = cat;
      row.lastChild.textContent = formatMoney(preview.before[cat] || 0) + ' → ' + formatMoney(preview.after[cat] || 0);
      rows.appendChild(row);
    });
    $('moves-preview').hidden = !!pending || !state.moveTargets || !rows.children.length;
    const btn = $('btn-apply-moves');
    btn.disabled = !!pending || preview.selectedCount === 0 || state.applyingMoves;
    btn.textContent = preview.selectedCount
      ? 'Apply ' + preview.selectedCount + (preview.selectedCount === 1 ? ' move' : ' moves')
      : 'Apply moves';
    const finishBtn = $('btn-finish-moves');
    if (finishBtn) finishBtn.disabled = !pending || state.applyingMoves;
  }

  async function finishPendingMoves() {
    if (state.applyingMoves || !pendingMove()) return;
    state.applyingMoves = true;
    updateMovesSummary();
    $('moves-error').hidden = true;
    try {
      const res = await api('moves.apply', {
        month: state.month,
        finish_pending: true
      });
      await applyMutationResult(res);
      showMonthView();
      showToast('Finished the unfinished move in ' + formatMonthLabel(state.month));
    } catch (err) {
      $('moves-error').textContent = err.message || 'Could not finish this move.';
      $('moves-error').hidden = false;
    } finally {
      state.applyingMoves = false;
      if (state.view === 'moves') updateMovesSummary();
    }
  }

  async function applyMoves() {
    if (state.applyingMoves) return;
    if (pendingMove()) {
      $('moves-error').textContent = 'Finish the unfinished category move first.';
      $('moves-error').hidden = false;
      return;
    }
    const ids = selectedMoveIds();
    if (!ids.length) return;
    state.applyingMoves = true;
    updateMovesSummary();
    if (!state.moveRequestId) state.moveRequestId = 'mv-' + Date.now() + '-' + Math.random().toString(16).slice(2);
    $('moves-error').hidden = true;
    try {
      const res = await api('moves.apply', {
        month: state.month,
        tx_ids: ids,
        move_targets: state.moveTargets,
        request_id: state.moveRequestId
      });
      await applyMutationResult(res);
      showMonthView();
      showToast('Moved ' + (res.moved_count || ids.length) + ' in ' + formatMonthLabel(state.month));
    } catch (err) {
      $('moves-error').textContent = err.message || 'Could not apply these moves.';
      $('moves-error').hidden = false;
      try { await loadBudget(); } catch (loadErr) {}
    } finally {
      state.applyingMoves = false;
      if (state.view === 'moves') renderMovesScreen();
    }
  }

  function wireEvents() {
    $('btn-prev-month').addEventListener('click', () => {
      state.month = shiftMonth(state.month, -1);
      state.filterCategory = '';
      state.filterExcluded = false;
      state.filterNeedsReview = false;
      restoreCachedBudget(state.month);
      loadBudget({ background: true });
    });

    $('btn-next-month').addEventListener('click', () => {
      state.month = shiftMonth(state.month, 1);
      state.filterCategory = '';
      state.filterExcluded = false;
      state.filterNeedsReview = false;
      restoreCachedBudget(state.month);
      loadBudget({ background: true });
    });

    $('btn-refresh').addEventListener('click', loadBudget);
    $('btn-retry-load').addEventListener('click', loadBudget);
    $('btn-edit-income').addEventListener('click', openIncomeSheet);
    $('btn-edit-savings').addEventListener('click', openSavingsSheet);
    $('btn-income-toggle').addEventListener('click', () => {
      state.incomeExpanded = !state.incomeExpanded;
      renderIncomePlan();
    });
    document.querySelectorAll('#spend-view-toggle [data-spend-view]').forEach((btn) => {
      btn.addEventListener('click', () => setSpendView(btn.dataset.spendView));
    });
    $('spend-view-toggle').addEventListener('keydown', (e) => {
      const order = ['all', 'planned', 'spent', 'remaining'];
      const idx = order.indexOf(state.spendView);
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        setSpendView(order[(idx + 1) % order.length]);
        document.querySelector('#spend-view-toggle [aria-checked="true"]').focus();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        setSpendView(order[(idx + order.length - 1) % order.length]);
        document.querySelector('#spend-view-toggle [aria-checked="true"]').focus();
      }
    });
    $('btn-use-actual-income').addEventListener('click', useActualIncome);
    $('btn-balance-month').addEventListener('click', openBalanceSheet);
    $('btn-review-excluded').addEventListener('click', () => {
      state.filterCategory = '';
      state.filterExcluded = false;
      state.filterNeedsReview = true;
      renderTransactions(state.data.transactions || []);
      showTab('activity');
    });
    $('btn-view-excluded').addEventListener('click', () => {
      state.filterCategory = '';
      state.filterNeedsReview = false;
      state.filterExcluded = true;
      renderTransactions(state.data.transactions || []);
      showTab('activity');
    });
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => showTab(btn.dataset.tab));
    });
    $('btn-review-moves').addEventListener('click', showMovesView);
    $('btn-moves-back').addEventListener('click', showMonthView);
    $('btn-apply-moves').addEventListener('click', applyMoves);
    $('btn-finish-moves').addEventListener('click', finishPendingMoves);
    $('btn-mark-refund').addEventListener('click', markTxRefund);
    document.querySelectorAll('#moves-target-mode [data-move-targets]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.moveTargets = btn.dataset.moveTargets === 'yes';
        updateMovesSummary();
      });
    });
    $('form-income').addEventListener('submit', submitIncomeForm);
    $('form-balance').addEventListener('submit', submitBalanceForm);
    document.querySelectorAll('#sheet-income [data-income-mode]').forEach((btn) => {
      btn.addEventListener('click', () => setIncomeMode(btn.dataset.incomeMode));
    });

    $('btn-signout').addEventListener('click', async () => {
      try { await api('auth.logout'); } catch (_) {}
      clearSession();
      showAuthView();
    });

    $('btn-clear-filter').addEventListener('click', () => {
      state.filterCategory = '';
      state.filterExcluded = false;
      state.filterNeedsReview = false;
      renderBuckets(state.data.buckets || []);
      renderTransactions(state.data.transactions || []);
    });

    $('btn-open-log').addEventListener('click', () => openLogSheet('expense'));
    $('btn-log-income').addEventListener('click', () => openLogSheet('income'));
    document.querySelectorAll('#sheet-log [data-log-type]').forEach((btn) => {
      btn.addEventListener('click', () => setLogType(btn.dataset.logType));
    });
    $('month-label').addEventListener('click', () => {
      const cur = currentMonthLocal();
      if (state.month !== cur) {
        state.month = cur;
        state.filterCategory = '';
        restoreCachedBudget(state.month);
        loadBudget({ background: true });
      }
    });
    $('btn-open-sweep').addEventListener('click', openSweepSheet);
    $('form-sweep').addEventListener('submit', submitSweepForm);
    $('sweep-split').addEventListener('change', (e) => setSweepSplit(e.target.checked));
    $('sweep-amount').addEventListener('input', updateSweepAllocated);
    $('btn-toggle-exclude').addEventListener('click', toggleExcludeTx);
    $('btn-toggle-split').addEventListener('click', toggleSplitPanel);
    $('split-amount').addEventListener('input', updateSplitRemainder);
    $('btn-split-tx').addEventListener('click', submitSplitTx);
    $('form-log').addEventListener('submit', submitLogForm);
    $('btn-delete-tx').addEventListener('click', handleDeleteTx);
    $('btn-save-tx').addEventListener('click', saveTxSheet);
    $('tx-remember').addEventListener('change', (e) => setRemember(e.target.checked));
    $('tx-merchant-pattern').addEventListener('input', updateRememberPreview);
    $('tx-edit-amount').addEventListener('input', updateTxSaveButton);
    $('tx-edit-date').addEventListener('input', updateTxSaveButton);
    $('tx-edit-note').addEventListener('input', updateTxSaveButton);
    document.querySelectorAll('#tx-type-toggle [data-tx-type]').forEach((btn) => {
      btn.addEventListener('click', () => setTxEditType(btn.dataset.txType));
    });
    ['input', 'change', 'blur'].forEach((evt) => {
      $('fund-saved').addEventListener(evt, () => renderFundAlreadyInSavings(!state.editingFund));
    });
    $('fund-already-saved').addEventListener('change', () => {
      state.fundAlreadyInSavingsTouched = true;
      renderFundAlreadyInSavings(!state.editingFund);
    });
    $('btn-open-savings').addEventListener('click', showSavingsView);
    $('btn-savings-back').addEventListener('click', () => {
      state.tab = 'funds';
      showMonthView();
    });
    $('btn-setup-back').addEventListener('click', showSavingsView);
    $('btn-save-allocations').addEventListener('click', saveAllocations);
    $('setup-minimum').addEventListener('input', updateSetupMath);
    $('btn-undo-fund-tx').addEventListener('click', undoTxFund);
    $('btn-match-link').addEventListener('click', () => resolveMatchChoice('link'));
    $('btn-match-separate').addEventListener('click', () => resolveMatchChoice('separate'));
    $('btn-add-fund').addEventListener('click', () => openFundSheet(null));
    $('form-fund').addEventListener('submit', submitFundForm);
    $('btn-delete-fund').addEventListener('click', handleDeleteFund);
    $('form-fund-adjust').addEventListener('submit', submitFundAdjust);
    $('form-fold-balance').addEventListener('submit', submitFoldBalance);
    $('fund-adjust-amount').addEventListener('input', renderFundAdjustCopy);
    document.querySelectorAll('#fund-adjust-modes [data-fund-mode]').forEach((btn) => {
      btn.addEventListener('click', () => setFundUseMode(btn.dataset.fundMode));
    });
    $('form-target').addEventListener('submit', submitTargetForm);

    document.querySelectorAll('#sheet-target .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.targetScope = btn.dataset.scope;
        updateScopeButtons();
      });
    });

    $('btn-sync-csv').addEventListener('click', () => $('csv-file-input').click());
    $('csv-file-input').addEventListener('change', handleCsvFilesSelected);

    document.querySelectorAll('.sheet-close').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dlg = $(btn.dataset.close);
        if (dlg && dlg.open) dlg.close();
      });
    });

    document.querySelectorAll('dialog.sheet').forEach((dlg) => {
      dlg.addEventListener('click', (e) => {
        if (e.target === dlg) dlg.close();
      });
    });
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((reg) => {
      const check = () => reg.update().catch(() => {});
      check();
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check();
      });
    }).catch(() => {});
  }

  function boot() {
    wireEvents();
    setSpendView('all');
    registerServiceWorker();
    if (state.session || typeof window.__BUDGET_MOCK_API__ === 'function' || (CFG.WEB_APP_URL && String(CFG.WEB_APP_URL).charAt(0) === '/')) {
      if (!state.session && CFG.WEB_APP_URL && String(CFG.WEB_APP_URL).charAt(0) === '/') {
        state.session = 'test-session';
      }
      showAppView();
      restoreCachedBudget(state.month);
      loadBudget({ background: !!state.data });
    } else {
      showAuthView();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
