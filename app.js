(() => {
  'use strict';

  const SESSION_KEY = 'fb_session_v1';
  const CFG = window.BUDGET_CONFIG || {};

  const state = {
    session: localStorage.getItem(SESSION_KEY) || '',
    month: currentMonthLocal(),
    data: null,
    filterCategory: '',
    logSelectedCategory: '',
    editingTx: null,
    deleteConfirmArmed: false,
    editingTargetBucket: null,
    targetScope: 'default'
  };

  const CATEGORY_ICONS = {
    'Groceries': '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/></svg>',
    'Dining': '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3zm0 0v7"/></svg>',
    'Gas & Auto': '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 22V6a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16"/><path d="M3 11h12"/><path d="M15 7h2a2 2 0 0 1 2 2v7a2 2 0 0 0 2 2"/><path d="M2 22h14"/></svg>',
    'Bills & Home': '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9 21v-6h6v6"/></svg>',
    'Shopping & Family': '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>',
    'Fun & Trips': '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2L11 13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>',
    'Giving & Misc': '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>'
  };

  const DEFAULT_ICON = '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg>';

  const $ = (id) => document.getElementById(id);

  const fmtWhole = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  const fmtCents = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });

  function formatMoney(n, forceCents) {
    const num = Number(n || 0);
    if (forceCents || Math.abs(num % 1) > 0.001) return fmtCents.format(num);
    return fmtWhole.format(num);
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

  async function loadBudget() {
    $('month-label').textContent = formatMonthLabel(state.month);
    const refreshBtn = $('btn-refresh');
    refreshBtn.classList.add('is-spinning');
    try {
      const data = await api('budget.get', { month: state.month });
      state.data = data;
      renderAll();
    } catch (err) {
      showToast(err.message || 'Could not load budget');
    } finally {
      refreshBtn.classList.remove('is-spinning');
    }
  }

  function renderAll() {
    if (!state.data) return;
    $('month-label').textContent = formatMonthLabel(state.data.month || state.month);
    renderHero(state.data.summary);
    renderBuckets(state.data.buckets || []);
    renderTransactions(state.data.transactions || []);
  }

  function renderHero(summary) {
    const left = Number(summary.left_to_spend || 0);
    const spent = Number(summary.total_spent || 0);
    const target = Number(summary.total_target || 0);
    const pct = Number(summary.pct_spent || 0);

    let level = 'ok';
    let label = 'On track';
    if (left < 0 || pct > 100) {
      level = 'over';
      label = 'Over budget';
    } else if (pct >= 85) {
      level = 'warn';
      label = 'Almost at limit';
    }

    const amtEl = $('hero-amount');
    amtEl.textContent = left < 0 ? '-' + formatMoney(Math.abs(left)) : formatMoney(left);
    amtEl.className = 'hero-amount tabular is-' + level;

    const statusEl = $('hero-status');
    statusEl.textContent = label;
    statusEl.className = 'status-pill status-' + level;

    $('hero-spent-line').textContent = formatMoney(spent) + ' spent of ' + formatMoney(target);
    $('hero-pct').textContent = Math.round(pct) + '%';

    const clamped = Math.min(100, Math.max(0, pct));
    const fillEl = $('hero-progress-fill');
    fillEl.style.width = clamped + '%';
    fillEl.className = 'progress-fill' + (level !== 'ok' ? ' is-' + level : '');
    $('hero-progress-wrap').setAttribute('aria-valuenow', String(Math.round(clamped)));
  }

  function renderBuckets(buckets) {
    const container = $('buckets-list');
    container.innerHTML = '';

    for (const b of buckets) {
      const pct = Number(b.pct || 0);
      const left = Number(b.left || 0);
      let level = 'ok';
      if (left < 0 || pct > 100) level = 'over';
      else if (pct >= 85) level = 'warn';

      const row = document.createElement('div');
      row.className = 'bucket-row' + (state.filterCategory === b.category ? ' is-filtered' : '');
      row.setAttribute('role', 'listitem');

      const mainBtn = document.createElement('button');
      mainBtn.type = 'button';
      mainBtn.className = 'bucket-main-btn';
      mainBtn.setAttribute('aria-pressed', state.filterCategory === b.category ? 'true' : 'false');
      mainBtn.addEventListener('click', () => {
        state.filterCategory = state.filterCategory === b.category ? '' : b.category;
        renderBuckets(state.data.buckets || []);
        renderTransactions(state.data.transactions || []);
      });

      const iconWrap = document.createElement('span');
      iconWrap.className = 'bucket-icon';
      iconWrap.style.color = b.color || '#475569';
      iconWrap.innerHTML = CATEGORY_ICONS[b.category] || DEFAULT_ICON;

      const body = document.createElement('span');
      body.className = 'bucket-body';

      const top = document.createElement('span');
      top.className = 'bucket-top';

      const nameEl = document.createElement('span');
      nameEl.className = 'bucket-name';
      nameEl.textContent = b.category;

      const leftEl = document.createElement('span');
      leftEl.className = 'bucket-left tabular' + (level !== 'ok' ? ' is-' + level : '');
      leftEl.textContent = left < 0 ? formatMoney(Math.abs(left)) + ' over' : formatMoney(left) + ' left';

      top.append(nameEl, leftEl);

      const track = document.createElement('span');
      track.className = 'progress-track';
      const fill = document.createElement('span');
      fill.className = 'progress-fill' + (level !== 'ok' ? ' is-' + level : '');
      fill.style.width = Math.min(100, Math.max(0, pct)) + '%';
      if (level === 'ok' && b.color) fill.style.backgroundColor = b.color;
      track.appendChild(fill);

      const sub = document.createElement('span');
      sub.className = 'bucket-sub tabular';
      sub.textContent = formatMoney(b.spent) + ' of ' + formatMoney(b.target);

      body.append(top, track, sub);
      mainBtn.append(iconWrap, body);

      const targetBtn = document.createElement('button');
      targetBtn.type = 'button';
      targetBtn.className = 'bucket-target-btn tabular';
      targetBtn.textContent = formatMoney(b.target);
      targetBtn.setAttribute('aria-label', 'Edit ' + b.category + ' monthly target');
      targetBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openTargetSheet(b);
      });

      row.append(mainBtn, targetBtn);
      container.appendChild(row);
    }
  }

  function renderTransactions(allTxs) {
    const chip = $('btn-clear-filter');
    if (state.filterCategory) {
      $('filter-chip-label').textContent = state.filterCategory;
      chip.hidden = false;
    } else {
      chip.hidden = true;
    }

    const filtered = state.filterCategory
      ? allTxs.filter((t) => t.category === state.filterCategory)
      : allTxs;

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
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tx-row';
      btn.setAttribute('role', 'listitem');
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
      pill.className = 'tx-cat-pill';
      pill.textContent = tx.category;
      meta.append(dateSpan, pill);

      info.append(desc, meta);

      const amt = document.createElement('span');
      amt.className = 'tx-amount tabular';
      amt.textContent = formatMoney(tx.amount, true);

      btn.append(info, amt);
      listEl.appendChild(btn);
    }
  }

  function openLogSheet() {
    const buckets = (state.data && state.data.buckets) || [];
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
    if (!state.logSelectedCategory) {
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
      await api('tx.add', {
        amount: amount,
        category: state.logSelectedCategory,
        description: description,
        date: date
      });
      $('sheet-log').close();
      state.month = date.slice(0, 7);
      showToast('Logged ' + formatMoney(amount, true) + ' in ' + state.logSelectedCategory);
      await loadBudget();
    } catch (err) {
      errEl.textContent = err.message || 'Could not save expense.';
      errEl.hidden = false;
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Save expense';
    }
  }

  function openTxSheet(tx) {
    state.editingTx = tx;
    state.deleteConfirmArmed = false;
    $('sheet-tx-title').textContent = tx.description || tx.category;
    $('sheet-tx-sub').textContent = formatShortDate(tx.date) + ' · ' + formatMoney(tx.amount, true);

    const delBtn = $('btn-delete-tx');
    delBtn.textContent = 'Delete transaction';
    delBtn.classList.remove('is-confirm');
    delBtn.disabled = false;

    const buckets = (state.data && state.data.buckets) || [];
    renderCategoryPills($('tx-category-pills'), buckets, tx.category, async (newCat) => {
      if (newCat === tx.category) {
        $('sheet-tx').close();
        return;
      }
      try {
        await api('tx.update', { tx_id: tx.tx_id, category: newCat });
        $('sheet-tx').close();
        showToast('Moved to ' + newCat);
        await loadBudget();
      } catch (err) {
        showToast(err.message || 'Could not update category');
      }
    });

    $('sheet-tx').showModal();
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
      await api('tx.delete', { tx_id: state.editingTx.tx_id });
      $('sheet-tx').close();
      showToast('Transaction deleted');
      await loadBudget();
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
    state.targetScope = bucket.has_month_override ? 'month' : 'default';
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
      await api('target.save', {
        category: state.editingTargetBucket.category,
        target_amount: amt,
        scope: state.targetScope,
        month: state.month
      });
      $('sheet-target').close();
      showToast('Saved ' + state.editingTargetBucket.category + ' target (' + formatMoney(amt) + ')');
      await loadBudget();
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
      const imp = Number(res.imported || 0);
      const dupes = Number(res.duplicates_skipped || 0);
      const excl = Number(res.excluded || 0);
      showToast('Imported ' + imp + ' · Skipped ' + dupes + ' dupes · Excluded ' + excl + ' transfers');
      if (Array.isArray(res.months_affected) && res.months_affected.length) {
        const latest = res.months_affected[res.months_affected.length - 1];
        if (latest && latest !== state.month && imp > 0) {
          state.month = latest;
        }
      }
      await loadBudget();
    } catch (err) {
      showToast(err.message || 'CSV import failed');
    } finally {
      btn.disabled = false;
      label.textContent = 'Sync Fold CSV';
    }
  }

  function wireEvents() {
    $('btn-prev-month').addEventListener('click', () => {
      state.month = shiftMonth(state.month, -1);
      state.filterCategory = '';
      loadBudget();
    });

    $('btn-next-month').addEventListener('click', () => {
      state.month = shiftMonth(state.month, 1);
      state.filterCategory = '';
      loadBudget();
    });

    $('btn-refresh').addEventListener('click', loadBudget);

    $('btn-signout').addEventListener('click', async () => {
      try { await api('auth.logout'); } catch (_) {}
      clearSession();
      showAuthView();
    });

    $('btn-clear-filter').addEventListener('click', () => {
      state.filterCategory = '';
      renderBuckets(state.data.buckets || []);
      renderTransactions(state.data.transactions || []);
    });

    $('btn-open-log').addEventListener('click', openLogSheet);
    $('form-log').addEventListener('submit', submitLogForm);
    $('btn-delete-tx').addEventListener('click', handleDeleteTx);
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
    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  function boot() {
    wireEvents();
    registerServiceWorker();
    if (state.session || typeof window.__BUDGET_MOCK_API__ === 'function') {
      showAppView();
      loadBudget();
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
