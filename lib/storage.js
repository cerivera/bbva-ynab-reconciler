// chrome.storage.local wrapper

const KEYS = {
  BBVA_TRANSACTIONS: 'bbva_transactions',
  BBVA_CAPTURED_AT: 'bbva_captured_at',
  YNAB_TRANSACTIONS: 'ynab_transactions',
  YNAB_CAPTURED_AT: 'ynab_captured_at',
};

async function saveBBVA(transactions) {
  await chrome.storage.local.set({
    [KEYS.BBVA_TRANSACTIONS]: transactions,
    [KEYS.BBVA_CAPTURED_AT]: Date.now(),
  });
}

async function saveYNAB(transactions) {
  await chrome.storage.local.set({
    [KEYS.YNAB_TRANSACTIONS]: transactions,
    [KEYS.YNAB_CAPTURED_AT]: Date.now(),
  });
}

async function loadBBVA() {
  const data = await chrome.storage.local.get([KEYS.BBVA_TRANSACTIONS, KEYS.BBVA_CAPTURED_AT]);
  return {
    transactions: data[KEYS.BBVA_TRANSACTIONS] || null,
    capturedAt: data[KEYS.BBVA_CAPTURED_AT] || null,
  };
}

async function loadYNAB() {
  const data = await chrome.storage.local.get([KEYS.YNAB_TRANSACTIONS, KEYS.YNAB_CAPTURED_AT]);
  return {
    transactions: data[KEYS.YNAB_TRANSACTIONS] || null,
    capturedAt: data[KEYS.YNAB_CAPTURED_AT] || null,
  };
}

async function clearAll() {
  await chrome.storage.local.remove(Object.values(KEYS));
}
