// DOM scraping logic for YNAB (app.ynab.com)
// YNAB is an Ember.js SPA with virtual scrolling.

// ============================================================
// SELECTORS — update these when YNAB changes their DOM
// ============================================================

// Each transaction row (excludes sub-transactions and scheduled)
const YNAB_TX_ROW = '.ynab-grid-body-row.ynab-grid-body-parent';

// The scrollable register body
const YNAB_REGISTER = '.ynab-grid-body';

// Within a row: cells
const YNAB_TX_DATE = '.ynab-grid-cell-date .date-string';
const YNAB_TX_PAYEE = '.ynab-grid-cell-payeeName .ynab-grid-cell-inner-payee-name';
const YNAB_TX_CATEGORY = '.ynab-grid-cell-subCategoryName span';
const YNAB_TX_OUTFLOW = '.ynab-grid-cell-outflow .currency';
const YNAB_TX_INFLOW = '.ynab-grid-cell-inflow .currency';
const YNAB_TX_CLEARED = '.ynab-grid-cell-cleared .is-cleared';

// ============================================================

const DEBUG = false;

/**
 * Wait for the YNAB register to appear.
 */
function waitForRegister(timeout = 10000) {
  return new Promise((resolve) => {
    const existing = document.querySelector(YNAB_TX_ROW);
    if (existing) {
      resolve();
      return;
    }

    const observer = new MutationObserver(() => {
      if (document.querySelector(YNAB_TX_ROW)) {
        observer.disconnect();
        resolve();
      }
    });

    observer.observe(document.body, { childList: true, subtree: true });

    setTimeout(() => {
      observer.disconnect();
      resolve();
    }, timeout);
  });
}

/**
 * Parse an amount from YNAB. Handles € symbol and both EU/US formatting.
 * YNAB with EU locale shows amounts like "€24.91" or "€1,868.42"
 */
function parseAmount(text) {
  if (!text) return 0;
  let cleaned = text.replace(/[€$£¥\s\u00a0]/g, '').trim();
  if (!cleaned || cleaned === '—' || cleaned === '-') return 0;

  // Detect format: if there's a comma followed by exactly 2 digits at end, it's EU decimal
  if (/,\d{2}$/.test(cleaned) && !/\.\d{2}$/.test(cleaned)) {
    // European: 1.234,56
    cleaned = cleaned.replace(/\./g, '').replace(',', '.');
  } else {
    // US or simple: 1,234.56 or 24.91
    cleaned = cleaned.replace(/,/g, '');
  }

  return parseFloat(cleaned) || 0;
}

/**
 * Parse a date from YNAB. User's YNAB is set to DD/MM/YYYY format.
 */
function parseDate(text) {
  if (!text) return null;
  const cleaned = text.trim();

  const match = cleaned.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
  if (!match) return null;

  const a = parseInt(match[1], 10);
  const b = parseInt(match[2], 10);
  let year = parseInt(match[3], 10);
  if (year < 100) year += 2000;

  // User's YNAB uses DD/MM/YYYY
  return new Date(Date.UTC(year, b - 1, a));
}

/**
 * Scroll through the YNAB register to load all virtualized rows.
 */
async function scrollToLoadAll() {
  const grid = document.querySelector(YNAB_REGISTER);
  if (!grid) return;

  // First scroll to bottom to load all rows
  let lastCount = 0;
  let stableRounds = 0;

  for (let i = 0; i < 50; i++) {
    grid.scrollTop = grid.scrollHeight;
    await new Promise(r => setTimeout(r, 300));
    const count = document.querySelectorAll(YNAB_TX_ROW).length;
    if (count === lastCount) {
      stableRounds++;
      if (stableRounds >= 3) break;
    } else {
      stableRounds = 0;
      lastCount = count;
    }
  }

  // Scroll back to top and wait for re-render
  grid.scrollTop = 0;
  await new Promise(r => setTimeout(r, 500));
}

/**
 * Scrape all visible transaction rows.
 */
function scrapeTransactions() {
  const rows = document.querySelectorAll(YNAB_TX_ROW);

  if (DEBUG) {
    console.log('[YNAB Scraper] Found', rows.length, 'transaction rows');
    if (rows.length === 0) {
      console.log('[YNAB Scraper] Page HTML sample:', document.body.innerHTML.substring(0, 5000));
    }
  }

  const transactions = [];

  for (const row of rows) {
    const rawText = row.innerText || row.textContent || '';
    const rowId = row.getAttribute('data-row-id') || '';

    const dateEl = row.querySelector(YNAB_TX_DATE);
    const payeeEl = row.querySelector(YNAB_TX_PAYEE);
    const categoryEl = row.querySelector(YNAB_TX_CATEGORY);
    const outflowEl = row.querySelector(YNAB_TX_OUTFLOW);
    const inflowEl = row.querySelector(YNAB_TX_INFLOW);
    const clearedEl = row.querySelector(YNAB_TX_CLEARED);

    const dateText = dateEl ? (dateEl.innerText || dateEl.textContent).trim() : '';
    const payee = payeeEl ? (payeeEl.innerText || payeeEl.textContent).trim() : '';
    const category = categoryEl ? (categoryEl.innerText || categoryEl.textContent).trim() : '';
    const outflow = parseAmount(outflowEl ? (outflowEl.innerText || outflowEl.textContent) : '');
    const inflow = parseAmount(inflowEl ? (inflowEl.innerText || inflowEl.textContent) : '');
    const cleared = !!clearedEl;

    // Normalize: charges (outflow) as negative, credits (inflow) as positive
    // to match BBVA convention where charges are negative
    const amount = inflow > 0 ? inflow : -outflow;

    const date = parseDate(dateText);

    if (DEBUG) {
      console.log('[YNAB Scraper] Row:', { dateText, payee, outflow, inflow, amount, category, cleared });
    }

    // Skip rows with zero amount and no payee (empty/placeholder rows)
    if (amount === 0 && !payee) continue;


    transactions.push({
      date: date ? date.toISOString() : null,
      payee,
      category,
      amount,
      cleared,
      rowId,
      raw: rawText.trim().substring(0, 500),
    });
  }

  return transactions;
}

// Guard against double injection (programmatic + declarative)
if (!window._ynabScraperLoaded) {
  window._ynabScraperLoaded = true;

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === 'SCRAPE_YNAB') {
      waitForRegister(5000).then(() => {
        // No auto-scrolling — user scrolls manually and captures multiple times.
        // Each capture grabs what's currently visible; the panel merges them.
        const transactions = scrapeTransactions();
        sendResponse({ transactions, count: transactions.length });
      });
      return true; // async response
    }

    if (message.type === 'CLEAR_YNAB') {
      const { rowIds } = message;
      const results = [];
      for (const rowId of rowIds) {
        const row = document.querySelector(`[data-row-id="${rowId}"]`);
        if (!row) {
          results.push({ rowId, ok: false, error: 'Row not visible — scroll to it and retry' });
          continue;
        }
        // Find the cleared button (uncleared = ynab-cleared without is-cleared)
        const btn = row.querySelector('.ynab-grid-cell-cleared button.ynab-cleared');
        if (!btn) {
          results.push({ rowId, ok: false, error: 'Clear button not found' });
          continue;
        }
        if (btn.classList.contains('is-cleared')) {
          results.push({ rowId, ok: true, error: 'Already cleared' });
          continue;
        }
        btn.click();
        results.push({ rowId, ok: true });
      }
      sendResponse({ results });
      return true;
    }
  });
}
