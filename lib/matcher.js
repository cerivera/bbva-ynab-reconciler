// Reconciliation/matching algorithm

/**
 * Match confidence levels
 */
const CONFIDENCE = {
  EXACT: 'exact',         // exact amount, ±2 days
  PROBABLE: 'probable',   // exact amount, ±5 days
  ROUNDING: 'rounding',   // amount within ±€0.02, ±2 days
};

/**
 * Run the matching algorithm.
 *
 * Strategy: greedy closest-date matching. When multiple YNAB candidates share
 * the same amount (repeat purchases), pick the one with the closest date
 * instead of flagging as ambiguous.
 *
 * @param {Array} bbvaTransactions - parsed BBVA transactions with { date: Date, amount: number, ... }
 * @param {Array} ynabTransactions - parsed YNAB transactions with { date: Date, amount: number, ... }
 * @returns {{ matched, missingFromYnab, phantomYnab, amountMismatches, summary }}
 */
function reconcile(bbvaTransactions, ynabTransactions) {
  const bbva = bbvaTransactions.map((t, i) => ({ ...t, _idx: i }));
  const ynab = ynabTransactions.map((t, i) => ({ ...t, _idx: i }));

  // Determine BBVA date range and filter YNAB to only transactions within that range
  const bbvaDates = bbva.map(t => t.date).filter(d => d);
  const minDate = bbvaDates.length > 0 ? new Date(Math.min(...bbvaDates)) : null;
  const maxDate = bbvaDates.length > 0 ? new Date(Math.max(...bbvaDates)) : null;

  const ynabInRange = minDate && maxDate
    ? ynab.filter(t => {
        if (!t.date) return true; // keep dateless transactions for matching
        // Allow ±5 day buffer around the BBVA date range to account for posting delays
        const bufferMs = 5 * 86400000;
        return t.date.getTime() >= minDate.getTime() - bufferMs &&
               t.date.getTime() <= maxDate.getTime() + bufferMs;
      })
    : ynab;

  const usedYnab = new Set();
  const usedBbva = new Set();
  const matched = [];
  const amountMismatches = [];

  // Build all possible exact-amount pairs, sorted by date proximity
  const pairs = [];
  for (const bt of bbva) {
    for (const yt of ynabInRange) {
      const amountDiff = Math.abs(Math.abs(bt.amount) - Math.abs(yt.amount));
      const days = daysDiffCalc(bt.date, yt.date);
      if (amountDiff === 0 && days <= 5) {
        pairs.push({ bt, yt, days, amountDiff });
      }
    }
  }
  // Sort: closest dates first
  pairs.sort((a, b) => a.days - b.days);

  // Greedy match: assign closest pairs first
  for (const p of pairs) {
    if (usedBbva.has(p.bt._idx) || usedYnab.has(p.yt._idx)) continue;
    const confidence = p.days <= 2 ? CONFIDENCE.EXACT : CONFIDENCE.PROBABLE;
    matched.push({ bbva: p.bt, ynab: p.yt, confidence });
    usedBbva.add(p.bt._idx);
    usedYnab.add(p.yt._idx);
  }

  // Rounding matches (±€0.02, ±2 days) for remaining unmatched
  const roundingPairs = [];
  for (const bt of bbva) {
    if (usedBbva.has(bt._idx)) continue;
    for (const yt of ynabInRange) {
      if (usedYnab.has(yt._idx)) continue;
      const amountDiff = Math.abs(Math.abs(bt.amount) - Math.abs(yt.amount));
      const days = daysDiffCalc(bt.date, yt.date);
      if (amountDiff > 0 && amountDiff <= 0.02 && days <= 2) {
        roundingPairs.push({ bt, yt, days, amountDiff });
      }
    }
  }
  roundingPairs.sort((a, b) => a.amountDiff - b.amountDiff || a.days - b.days);

  for (const p of roundingPairs) {
    if (usedBbva.has(p.bt._idx) || usedYnab.has(p.yt._idx)) continue;
    amountMismatches.push({ bbva: p.bt, ynab: p.yt, diff: p.amountDiff });
    usedBbva.add(p.bt._idx);
    usedYnab.add(p.yt._idx);
  }

  // Missing from YNAB: unmatched BBVA transactions
  const missingFromYnab = bbva.filter(bt => !usedBbva.has(bt._idx));

  // Phantom YNAB: unmatched YNAB transactions within the BBVA date range
  const phantomYnab = ynabInRange.filter(yt => !usedYnab.has(yt._idx));

  // Summary stats (use only in-range YNAB for totals)
  const bbvaTotal = bbva.reduce((sum, t) => sum + t.amount, 0);
  const ynabTotal = ynabInRange.reduce((sum, t) => sum + t.amount, 0);

  const summary = {
    bbvaCount: bbva.length,
    ynabCount: ynabInRange.length,
    matchedCount: matched.length,
    mismatchCount: amountMismatches.length,
    missingFromYnabCount: missingFromYnab.length,
    phantomYnabCount: phantomYnab.length,
    bbvaTotal: Math.round(bbvaTotal * 100) / 100,
    ynabTotal: Math.round(ynabTotal * 100) / 100,
    netDifference: Math.round((bbvaTotal - ynabTotal) * 100) / 100,
  };

  return { matched, amountMismatches, missingFromYnab, phantomYnab, summary };
}

function daysDiffCalc(a, b) {
  if (!a || !b) return Infinity;
  const msPerDay = 86400000;
  return Math.abs(Math.round((a.getTime() - b.getTime()) / msPerDay));
}
