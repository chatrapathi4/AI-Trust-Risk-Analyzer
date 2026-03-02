/**
 * content.js
 * ----------
 * Content script injected into every page.
 *
 * Responsibilities:
 *   1. Extract page signals (URL, visible text, script sources).
 *   2. Run TrustAnalyzer.analyze() with the collected data.
 *   3. Respond to messages from the popup with the analysis report.
 *
 * Communication: popup.js  ──(message)──►  content.js  ──(response)──►  popup.js
 */

(() => {
  'use strict';

  /* ====================================================================
   *  DATA EXTRACTION
   * ==================================================================== */

  /**
   * Collect all relevant signals from the current page.
   * @returns {Object} pageData consumed by TrustAnalyzer.analyze()
   */
  function extractPageData() {
    /* --- Visible body text (strip excessive whitespace) --- */
    const bodyText = (document.body?.innerText || '').replace(/\s+/g, ' ').trim();

    /* --- Script src attributes --- */
    const scriptElements = Array.from(document.querySelectorAll('script[src]'));
    const scriptSrcs = scriptElements.map(el => el.getAttribute('src')).filter(Boolean);

    return {
      url: window.location.href,
      bodyText,
      scriptSrcs,
    };
  }

  /* ====================================================================
   *  MESSAGE LISTENER
   * ==================================================================== */

  chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
    if (request.action === 'analyze') {
      try {
        const pageData = extractPageData();
        const report = TrustAnalyzer.analyze(pageData);
        sendResponse({ success: true, report });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    }
    // Return true to keep the message channel open for async sendResponse
    return true;
  });
})();
