// DOM scraping logic for BBVA (www.bbva.es)
// Selectors are defined as constants for easy updating when the site changes.

// ============================================================
// SELECTORS — update these when BBVA changes their DOM
// ============================================================

// Each transaction row — has data-amount, data-concept, data-date attributes
const BBVA_TX_ROW = 'tr[data-testid="transactions-table-movement-row"]';

// Fallback: if the testid changes, try rows with data-amount attribute
const BBVA_TX_ROW_FALLBACK = 'tr[data-amount]';

// Pending transactions have a badge: <span class="c-badge" data-status="error">Pendiente</span>
const BBVA_PENDING_BADGE = '.c-badge[data-status="error"]';

// ============================================================

const DEBUG = false;

/**
 * Wait for transaction rows to appear in the DOM.
 */
function waitForTransactions(timeout = 10000) {
  return new Promise((resolve) => {
    const existing = document.querySelector(BBVA_TX_ROW) || document.querySelector(BBVA_TX_ROW_FALLBACK);
    if (existing) {
      resolve();
      return;
    }

    const observer = new MutationObserver(() => {
      const el = document.querySelector(BBVA_TX_ROW) || document.querySelector(BBVA_TX_ROW_FALLBACK);
      if (el) {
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
 * Parse a date string in DD/MM/YYYY format.
 */
function parseDate(text) {
  if (!text) return null;
  const match = text.trim().match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
  if (!match) return null;
  const day = parseInt(match[1], 10);
  const month = parseInt(match[2], 10) - 1;
  let year = parseInt(match[3], 10);
  if (year < 100) year += 2000;
  return new Date(Date.UTC(year, month, day));
}

/**
 * Scrape all visible transactions from the page using data attributes.
 */
function scrapeTransactions() {
  let rows = document.querySelectorAll(BBVA_TX_ROW);
  if (rows.length === 0) {
    rows = document.querySelectorAll(BBVA_TX_ROW_FALLBACK);
  }

  if (DEBUG) {
    console.log('[BBVA Scraper] Found', rows.length, 'transaction rows');
    if (rows.length === 0) {
      console.log('[BBVA Scraper] Page HTML sample:', document.body.innerHTML.substring(0, 5000));
    }
  }

  const transactions = [];

  for (const row of rows) {
    const pending = !!row.querySelector(BBVA_PENDING_BADGE);

    // Use data attributes directly — much more reliable than parsing nested DOM
    const amountAttr = row.getAttribute('data-amount');
    const concept = row.getAttribute('data-concept') || '';
    const dateAttr = row.getAttribute('data-date') || '';

    const amount = amountAttr !== null ? parseFloat(amountAttr) : NaN;
    const date = parseDate(dateAttr);
    const rawText = row.innerText || row.textContent || '';

    if (DEBUG) {
      console.log('[BBVA Scraper] Row attrs:', { dateAttr, concept, amountAttr, amount, pending });
    }

    if (!isNaN(amount)) {
      transactions.push({
        date: date ? date.toISOString() : null,
        description: concept.trim(),
        amount,
        pending,
        raw: rawText.trim().substring(0, 500),
      });
    }
  }

  return transactions;
}

// Guard against double injection (programmatic + declarative)
if (!window._bbvaScraperLoaded) {
  window._bbvaScraperLoaded = true;

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === 'SCRAPE_BBVA') {
      waitForTransactions(5000).then(() => {
        const transactions = scrapeTransactions();
        sendResponse({ transactions, count: transactions.length });
      });
      return true; // async response
    }
  });
}
