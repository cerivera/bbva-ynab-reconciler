// Service worker — handles side panel lifecycle and message routing

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

// Map message types to their content scripts
const SCRIPT_MAP = {
  SCRAPE_BBVA: 'content-scripts/bbva-scraper.js',
  SCRAPE_YNAB: 'content-scripts/ynab-scraper.js',
  CLEAR_YNAB: 'content-scripts/ynab-scraper.js',
};

// Route messages between side panel and content scripts
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const scriptFile = SCRIPT_MAP[message.type];
  if (!scriptFile) return;

  chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
    const tab = tabs[0];
    if (!tab) {
      sendResponse({ error: 'No active tab found' });
      return;
    }

    // Try sending directly first (content script may already be injected)
    try {
      const response = await chrome.tabs.sendMessage(tab.id, message);
      sendResponse(response);
    } catch (e) {
      // Content script not injected — inject it programmatically, then retry
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: [scriptFile],
        });
        // Wait a moment for the listener to register
        await new Promise(r => setTimeout(r, 100));
        const response = await chrome.tabs.sendMessage(tab.id, message);
        sendResponse(response);
      } catch (e2) {
        sendResponse({ error: 'Failed to reach content script: ' + e2.message });
      }
    }
  });

  return true; // keep message channel open for async response
});
