// Date and amount normalization utilities

/**
 * Parse a European-format amount string (e.g., "1.234,56" or "-1.234,56 €")
 * Returns a number (negative for charges).
 */
function parseEuropeanAmount(text) {
  if (!text) return NaN;
  let cleaned = text.replace(/[€\s]/g, '').trim();
  // European: dots are thousands separators, comma is decimal
  cleaned = cleaned.replace(/\./g, '').replace(',', '.');
  return parseFloat(cleaned);
}

/**
 * Parse a US-format amount string (e.g., "$1,234.56" or "1,234.56")
 * Returns a number.
 */
function parseUSAmount(text) {
  if (!text) return NaN;
  let cleaned = text.replace(/[$€\s]/g, '').trim();
  // US: commas are thousands separators, dot is decimal
  cleaned = cleaned.replace(/,/g, '');
  return parseFloat(cleaned);
}

/**
 * Parse a date string in DD/MM/YYYY format (BBVA).
 * Returns a Date object (midnight UTC).
 */
function parseDDMMYYYY(text) {
  if (!text) return null;
  const cleaned = text.trim();
  const match = cleaned.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
  if (!match) return null;
  const day = parseInt(match[1], 10);
  const month = parseInt(match[2], 10) - 1;
  let year = parseInt(match[3], 10);
  if (year < 100) year += 2000;
  return new Date(Date.UTC(year, month, day));
}

/**
 * Parse a date from YNAB's register.
 * YNAB can show dates in various locale formats. This tries common ones.
 * Returns a Date object (midnight UTC).
 */
function parseYNABDate(text) {
  if (!text) return null;
  const cleaned = text.trim();

  // Try MM/DD/YYYY (US default)
  let match = cleaned.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
  if (match) {
    const a = parseInt(match[1], 10);
    const b = parseInt(match[2], 10);
    let year = parseInt(match[3], 10);
    if (year < 100) year += 2000;

    // If first number > 12, it's DD/MM/YYYY
    if (a > 12) {
      return new Date(Date.UTC(year, b - 1, a));
    }
    // Default to MM/DD/YYYY
    return new Date(Date.UTC(year, a - 1, b));
  }

  // Try "Mon DD, YYYY" or "DD Mon YYYY" (e.g., "Mar 15, 2026" or "15 Mar 2026")
  const months = {
    jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
    jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11
  };
  match = cleaned.match(/(\w{3})\s+(\d{1,2}),?\s*(\d{4})/i);
  if (match) {
    const mon = months[match[1].toLowerCase()];
    if (mon !== undefined) {
      return new Date(Date.UTC(parseInt(match[3], 10), mon, parseInt(match[2], 10)));
    }
  }
  match = cleaned.match(/(\d{1,2})\s+(\w{3})\s+(\d{4})/i);
  if (match) {
    const mon = months[match[2].toLowerCase()];
    if (mon !== undefined) {
      return new Date(Date.UTC(parseInt(match[3], 10), mon, parseInt(match[1], 10)));
    }
  }

  return null;
}

/**
 * Format a Date object as YYYY-MM-DD for display/comparison.
 */
function formatDate(date) {
  if (!date) return '??';
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Get the difference in days between two dates.
 */
function daysDiff(a, b) {
  if (!a || !b) return Infinity;
  const msPerDay = 86400000;
  return Math.abs(Math.round((a.getTime() - b.getTime()) / msPerDay));
}

// Export for use in other modules (or globalThis for content scripts)
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { parseEuropeanAmount, parseUSAmount, parseDDMMYYYY, parseYNABDate, formatDate, daysDiff };
}
