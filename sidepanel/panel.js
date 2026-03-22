// Side panel logic — capture, reconcile, render report

const bbvaCaptureBtn = document.getElementById('bbva-capture-btn');
const ynabCaptureBtn = document.getElementById('ynab-capture-btn');
const reconcileBtn = document.getElementById('reconcile-btn');
const clearBtn = document.getElementById('clear-btn');
const bbvaStatus = document.getElementById('bbva-status');
const ynabStatus = document.getElementById('ynab-status');
const reportSection = document.getElementById('report-section');

// ── State ──

let bbvaData = null;
let ynabData = null;

// ── Init ──

loadStoredData();

// ── Capture buttons ──

bbvaCaptureBtn.addEventListener('click', async () => {
  bbvaCaptureBtn.disabled = true;
  bbvaCaptureBtn.textContent = 'Scraping...';

  try {
    const response = await sendToContentScript('SCRAPE_BBVA');
    if (response && response.error) {
      throw new Error(response.error);
    }
    if (response && response.transactions && response.transactions.length > 0) {
      const existing = bbvaData ? bbvaData.transactions : [];
      const merged = mergeTransactions(existing, response.transactions);
      const newCount = merged.length - existing.length;
      bbvaData = { transactions: merged, capturedAt: Date.now() };
      await chrome.storage.local.set({
        bbva_transactions: merged,
        bbva_captured_at: Date.now(),
      });
      updateStatus(newCount > 0 ? `+${newCount} new` : 'no new');
    } else {
      bbvaStatus.textContent = 'No transactions found — make sure you\'re on the BBVA transactions page';
      bbvaStatus.className = 'capture-status status-error';
    }
  } catch (err) {
    bbvaStatus.textContent = 'Error: ' + err.message;
    bbvaStatus.className = 'capture-status status-error';
  }

  bbvaCaptureBtn.disabled = false;
  bbvaCaptureBtn.textContent = 'Capture Transactions';
});

ynabCaptureBtn.addEventListener('click', async () => {
  ynabCaptureBtn.disabled = true;
  ynabCaptureBtn.textContent = 'Scraping...';

  try {
    const response = await sendToContentScript('SCRAPE_YNAB');
    if (response && response.error) {
      throw new Error(response.error);
    }
    if (response && response.transactions && response.transactions.length > 0) {
      const existing = ynabData ? ynabData.transactions : [];
      const merged = mergeTransactions(existing, response.transactions);
      const newCount = merged.length - existing.length;
      ynabData = { transactions: merged, capturedAt: Date.now() };
      await chrome.storage.local.set({
        ynab_transactions: merged,
        ynab_captured_at: Date.now(),
      });
      updateStatus(newCount > 0 ? `+${newCount} new` : 'no new');
    } else {
      ynabStatus.textContent = 'No transactions found — make sure you\'re on the YNAB register';
      ynabStatus.className = 'capture-status status-error';
    }
  } catch (err) {
    ynabStatus.textContent = 'Error: ' + err.message;
    ynabStatus.className = 'capture-status status-error';
  }

  ynabCaptureBtn.disabled = false;
  ynabCaptureBtn.textContent = 'Capture Transactions';
});

// ── Reconcile ──

reconcileBtn.addEventListener('click', () => {
  if (!bbvaData || !ynabData) return;

  // Parse dates from ISO strings back to Date objects
  const bbvaParsed = bbvaData.transactions.map(t => ({
    ...t,
    date: t.date ? new Date(t.date) : null,
  }));
  const ynabParsed = ynabData.transactions.map(t => ({
    ...t,
    date: t.date ? new Date(t.date) : null,
  }));

  const result = reconcile(bbvaParsed, ynabParsed);
  renderReport(result);
});

// ── Clear ──

clearBtn.addEventListener('click', async () => {
  await chrome.storage.local.remove([
    'bbva_transactions', 'bbva_captured_at',
    'ynab_transactions', 'ynab_captured_at',
  ]);
  bbvaData = null;
  ynabData = null;
  reportSection.classList.add('hidden');
  updateStatus();
});

// ── Clear YNAB transactions ──

async function clearYnabTransactions(rowIds, triggerBtn) {
  if (!rowIds.length) return;
  const origText = triggerBtn.textContent;
  triggerBtn.disabled = true;
  triggerBtn.textContent = 'Clearing...';

  try {
    const response = await sendToContentScript({ type: 'CLEAR_YNAB', rowIds });
    if (response && response.error) {
      throw new Error(response.error);
    }
    const results = response.results || [];
    const ok = results.filter(r => r.ok).length;
    const failed = results.filter(r => !r.ok);

    if (failed.length > 0) {
      triggerBtn.textContent = `${ok} cleared, ${failed.length} failed (scroll to them)`;
    } else {
      triggerBtn.textContent = 'Cleared!';
      // Mark the cards as done
      for (const r of results) {
        const card = document.querySelector(`.tx-clearable[data-row-id="${r.rowId}"]`);
        if (card) card.style.opacity = '0.4';
      }
    }
    setTimeout(() => {
      triggerBtn.textContent = origText;
      triggerBtn.disabled = false;
    }, 3000);
  } catch (err) {
    triggerBtn.textContent = 'Error: ' + err.message;
    triggerBtn.disabled = false;
  }
}

// ── Merge & deduplicate ──

function txKey(t) {
  // Composite key: date + amount + description/payee
  const d = t.date || '';
  const a = (t.amount || 0).toFixed(2);
  const desc = (t.description || t.payee || '').trim().toLowerCase();
  return `${d}|${a}|${desc}`;
}

function mergeTransactions(existing, incoming) {
  const seen = new Map();
  // Index existing — track count per key for true duplicates vs repeat purchases
  for (const t of existing) {
    const k = txKey(t);
    seen.set(k, (seen.get(k) || 0) + 1);
  }
  const merged = [...existing];
  const incomingCounts = new Map();
  for (const t of incoming) {
    const k = txKey(t);
    incomingCounts.set(k, (incomingCounts.get(k) || 0) + 1);
    const existingCount = seen.get(k) || 0;
    const incomingCountSoFar = incomingCounts.get(k);
    // Only add if incoming has more of this key than existing
    if (incomingCountSoFar > existingCount) {
      merged.push(t);
      seen.set(k, existingCount + 1);
    }
  }
  return merged;
}

// ── Helpers ──

function sendToContentScript(typeOrMessage) {
  const message = typeof typeOrMessage === 'string' ? { type: typeOrMessage } : typeOrMessage;
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(message, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(response);
      }
    });
  });
}

async function loadStoredData() {
  const data = await chrome.storage.local.get([
    'bbva_transactions', 'bbva_captured_at',
    'ynab_transactions', 'ynab_captured_at',
  ]);

  if (data.bbva_transactions) {
    bbvaData = { transactions: data.bbva_transactions, capturedAt: data.bbva_captured_at };
  }
  if (data.ynab_transactions) {
    ynabData = { transactions: data.ynab_transactions, capturedAt: data.ynab_captured_at };
  }
  updateStatus();
}

function updateStatus(captureInfo) {
  if (bbvaData) {
    const ago = timeAgo(bbvaData.capturedAt);
    const extra = captureInfo ? ` (${captureInfo})` : '';
    bbvaStatus.textContent = `${bbvaData.transactions.length} transactions${extra} — ${ago}`;
    bbvaStatus.className = 'capture-status status-ok';
  } else {
    bbvaStatus.textContent = 'No data';
    bbvaStatus.className = 'capture-status';
  }

  if (ynabData) {
    const ago = timeAgo(ynabData.capturedAt);
    const extra = captureInfo ? ` (${captureInfo})` : '';
    ynabStatus.textContent = `${ynabData.transactions.length} transactions${extra} — ${ago}`;
    ynabStatus.className = 'capture-status status-ok';
  } else {
    ynabStatus.textContent = 'No data';
    ynabStatus.className = 'capture-status';
  }

  reconcileBtn.disabled = !(bbvaData && ynabData);
}

function timeAgo(ts) {
  if (!ts) return '';
  const diff = Date.now() - ts;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function fmtDate(date) {
  if (!date) return '??';
  const d = date instanceof Date ? date : new Date(date);
  const day = String(d.getUTCDate()).padStart(2, '0');
  const mon = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${day}/${mon}`;
}

function fmtAmount(n) {
  if (n === undefined || n === null || isNaN(n)) return '??';
  return n.toFixed(2) + ' €';
}

function esc(str) {
  const div = document.createElement('div');
  div.textContent = str || '';
  return div.innerHTML;
}

// ── Report rendering ──

function renderReport(result) {
  const { matched, amountMismatches, missingFromYnab, phantomYnab, summary } = result;

  // Summary
  document.getElementById('summary').innerHTML = `
    <div class="stat-grid">
      <div class="stat"><span class="stat-value">${summary.bbvaCount}</span><span class="stat-label">BBVA txns</span></div>
      <div class="stat"><span class="stat-value">${summary.ynabCount}</span><span class="stat-label">YNAB txns</span></div>
      <div class="stat"><span class="stat-value">${summary.matchedCount}</span><span class="stat-label">Matched</span></div>
      <div class="stat"><span class="stat-value">${summary.missingFromYnabCount}</span><span class="stat-label">Missing</span></div>
      <div class="stat-wide">
        <span class="stat-label">BBVA total</span> <span class="stat-value">${fmtAmount(summary.bbvaTotal)}</span>
      </div>
      <div class="stat-wide">
        <span class="stat-label">YNAB total</span> <span class="stat-value">${fmtAmount(summary.ynabTotal)}</span>
      </div>
      <div class="stat-wide ${summary.netDifference !== 0 ? 'stat-warn' : ''}">
        <span class="stat-label">Difference</span> <span class="stat-value">${fmtAmount(summary.netDifference)}</span>
      </div>
    </div>
  `;

  // Ready to clear: matched to a posted (non-pending) BBVA transaction, but not yet cleared in YNAB
  const clearable = matched.filter(m => !m.bbva.pending && !m.ynab.cleared && m.confidence === 'exact');
  document.getElementById('clearable-count').textContent = clearable.length;
  document.getElementById('clearable-body').innerHTML = clearable.length === 0
    ? '<p class="empty">Nothing to clear — all matched transactions are already cleared or still pending</p>'
    : (clearable.length > 1
        ? `<button class="btn btn-primary btn-clear-all" style="margin-bottom:8px">Clear All ${clearable.length} Transactions</button>`
        : ''
      ) + clearable.map(m => `
      <div class="tx-card tx-clearable" data-row-id="${esc(m.ynab.rowId || '')}">
        <div class="tx-row">
          <span class="tx-date">${fmtDate(m.ynab.date)}</span>
          <span class="tx-amount">${fmtAmount(m.ynab.amount)}</span>
          <span class="tx-desc">${esc(m.ynab.payee)}</span>
          <span class="confidence-badge">${m.confidence}</span>
          <button class="btn-copy btn-clear-one" data-row-id="${esc(m.ynab.rowId || '')}">Clear</button>
        </div>
        <div class="tx-category">${esc(m.ynab.category)}</div>
      </div>
    `).join('');

  // Wire up clear buttons
  document.querySelectorAll('.btn-clear-one').forEach(btn => {
    btn.addEventListener('click', () => clearYnabTransactions([btn.dataset.rowId], btn));
  });
  const clearAllBtn = document.querySelector('.btn-clear-all');
  if (clearAllBtn) {
    const allRowIds = clearable.map(m => m.ynab.rowId).filter(Boolean);
    clearAllBtn.addEventListener('click', () => clearYnabTransactions(allRowIds, clearAllBtn));
  }

  // Missing from YNAB
  document.getElementById('missing-count').textContent = missingFromYnab.length;
  document.getElementById('missing-body').innerHTML = missingFromYnab.length === 0
    ? '<p class="empty">None — all BBVA transactions have a YNAB match</p>'
    : missingFromYnab.map(t => `
      <div class="tx-card tx-missing">
        <div class="tx-row">
          <span class="tx-date">${fmtDate(t.date)}</span>
          <span class="tx-amount">${fmtAmount(t.amount)}</span>
          ${t.pending ? '<span class="pending-badge">pending</span>' : ''}
          <button class="btn-copy" data-amount="${Math.abs(t.amount).toFixed(2)}" title="Copy amount">Copy</button>
        </div>
        <div class="tx-desc">${esc(t.description)}</div>
      </div>
    `).join('');

  // Amount mismatches
  document.getElementById('mismatch-count').textContent = amountMismatches.length;
  document.getElementById('mismatch-body').innerHTML = amountMismatches.length === 0
    ? '<p class="empty">None</p>'
    : amountMismatches.map(m => `
      <div class="tx-card tx-mismatch">
        <div class="tx-row">
          <span class="tx-date">${fmtDate(m.bbva.date)}</span>
          <span class="tx-label">BBVA:</span> <span class="tx-amount">${fmtAmount(m.bbva.amount)}</span>
        </div>
        <div class="tx-row">
          <span class="tx-date">${fmtDate(m.ynab.date)}</span>
          <span class="tx-label">YNAB:</span> <span class="tx-amount">${fmtAmount(m.ynab.amount)}</span>
        </div>
        <div class="tx-diff">Diff: ${fmtAmount(m.diff)}</div>
        <div class="tx-desc">${esc(m.bbva.description)} / ${esc(m.ynab.payee)}</div>
      </div>
    `).join('');

  // Phantom YNAB — only show uncleared ones
  const phantomUncleared = phantomYnab.filter(t => !t.cleared);
  document.getElementById('phantom-count').textContent = phantomUncleared.length;
  document.getElementById('phantom-body').innerHTML = phantomUncleared.length === 0
    ? '<p class="empty">None</p>'
    : phantomUncleared.map(t => `
      <div class="tx-card tx-phantom">
        <div class="tx-row">
          <span class="tx-date">${fmtDate(t.date)}</span>
          <span class="tx-amount">${fmtAmount(t.amount)}</span>
        </div>
        <div class="tx-desc">${esc(t.payee)}</div>
        <div class="tx-category">${esc(t.category)}</div>
      </div>
    `).join('');

  // Matched
  document.getElementById('matched-count').textContent = matched.length;
  document.getElementById('matched-body').innerHTML = matched.length === 0
    ? '<p class="empty">None</p>'
    : matched.map(m => `
      <div class="tx-card tx-matched confidence-${m.confidence}">
        <div class="tx-row">
          <span class="tx-date">${fmtDate(m.bbva.date)}</span>
          <span class="tx-amount">${fmtAmount(m.bbva.amount)}</span>
          <span class="tx-desc">${esc(m.bbva.description)}</span>
          ${m.bbva.pending ? '<span class="pending-badge">pending</span>' : ''}
        </div>
        <div class="tx-row tx-match-pair">
          <span class="tx-date">${fmtDate(m.ynab.date)}</span>
          <span class="tx-amount">${fmtAmount(m.ynab.amount)}</span>
          <span class="tx-desc">${esc(m.ynab.payee)}</span>
          <span class="confidence-badge">${m.confidence}</span>
        </div>
      </div>
    `).join('');

  reportSection.classList.remove('hidden');

  // Wire up copy buttons
  document.querySelectorAll('.btn-copy').forEach(btn => {
    btn.addEventListener('click', () => {
      navigator.clipboard.writeText(btn.dataset.amount).then(() => {
        btn.textContent = 'Copied!';
        setTimeout(() => { btn.textContent = 'Copy'; }, 1500);
      });
    });
  });
}
