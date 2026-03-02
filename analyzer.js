/**
 * analyzer.js
 * -----------
 * Core analysis engine for AI Trust & Risk Analyzer.
 *
 * Exposes a pure‐function module that receives raw page data and returns
 * a structured trust report.  All heuristic weights live here so they can
 * be tuned or replaced with ML models later.
 */

// eslint-disable-next-line no-var
var TrustAnalyzer = (() => {
  'use strict';

  /* ====================================================================
   *  CONFIGURATION — single source of truth for all scoring parameters
   * ==================================================================== */

  const CONFIG = {

    /* --- Weight of each category towards the final score (must sum to 1) --- */
    weights: {
      https:           0.25,
      externalScripts: 0.25,
      urgency:         0.25,
      privacy:         0.25,
    },

    /* --- HTTPS ------------------------------------------------------------ */
    https: {
      fullScore: 100,   // score when site uses HTTPS
      failScore: 0,     // score when site uses plain HTTP
    },

    /* --- External scripts / trackers -------------------------------------- */
    externalScripts: {
      /**
       * Known tracker / ad‑network domain fragments.
       * A script whose src contains any of these is counted as a tracker.
       */
      trackerPatterns: [
        'google-analytics.com',
        'googletagmanager.com',
        'doubleclick.net',
        'facebook.net',
        'fbcdn.net',
        'connect.facebook',
        'analytics',
        'tracker',
        'adservice',
        'adsense',
        'adserver',
        'hotjar.com',
        'mixpanel.com',
        'segment.com',
        'amplitude.com',
        'fullstory.com',
        'crazyegg.com',
        'mouseflow.com',
        'newrelic.com',
        'sentry.io',
        'clarity.ms',
        'pinterest.com/ct',
        'ads-twitter.com',
        'snap.licdn.com',
        'tiktok.com',
      ],
      /** Deduction curve:  score = max(0, 100 − count × penalty) */
      penaltyPerTracker: 10,
    },

    /* --- Urgency / scarcity language -------------------------------------- */
    urgency: {
      phrases: [
        'only \\d+ left',
        'hurry',
        'limited time',
        'act now',
        'don\'t miss',
        'expires soon',
        'last chance',
        'exclusive deal',
        'ending soon',
        'buy now',
        'order now',
        'while supplies last',
        'going fast',
        'selling out',
        'flash sale',
        'today only',
        'one time offer',
        'claim your',
        'urgent',
        'immediately',
        'before it\'s gone',
        'once in a lifetime',
        'risk.free',
        'no obligation',
        'sign up now',
        'register today',
        'special offer',
        'don\'t wait',
        'call now',
        'free trial',
        'guaranteed',
        'limited offer',
        'only \\d+ remaining',
        'spots left',
        'price goes up',
      ],
      penaltyPerHit: 12,
    },

    /* --- Privacy‑risk keywords -------------------------------------------- */
    privacy: {
      phrases: [
        'enter your ssn',
        'social security',
        'credit card number',
        'bank account',
        'routing number',
        'enter your password',
        'verify your identity',
        'confirm your account',
        'update your payment',
        'click here to verify',
        'personal information',
        'date of birth',
        'mother\'s maiden name',
        'security question',
        'wire transfer',
        'western union',
        'bitcoin payment',
        'cryptocurrency payment',
        'gift card',
        'we need your',
        'send money',
        'account suspended',
        'unusual activity',
        'verify immediately',
        'confirm identity',
      ],
      penaltyPerHit: 15,
    },
  };

  /* ====================================================================
   *  INTERNAL HELPERS
   * ==================================================================== */

  /**
   * Count regex matches of a list of patterns inside a text string.
   * Returns { count, matched } where matched is the list of pattern strings
   * that were found at least once.
   */
  function _countPatternMatches(text, patterns) {
    const matched = [];
    let count = 0;
    for (const raw of patterns) {
      const re = new RegExp(raw, 'gi');
      const hits = text.match(re);
      if (hits) {
        count += hits.length;
        matched.push(raw.replace(/\\/g, ''));
      }
    }
    return { count, matched };
  }

  /**
   * Clamp a numeric value between min and max.
   */
  function _clamp(value, min = 0, max = 100) {
    return Math.max(min, Math.min(max, value));
  }

  /* ====================================================================
   *  PUBLIC ANALYSIS API
   * ==================================================================== */

  /**
   * Analyze raw page data and produce a trust report.
   *
   * @param {Object} pageData
   * @param {string}   pageData.url          – full URL of the page
   * @param {string}   pageData.bodyText     – visible text content
   * @param {string[]} pageData.scriptSrcs   – list of all <script src="…"> URLs
   * @returns {Object} report
   */
  function analyze(pageData) {
    const { url = '', bodyText = '', scriptSrcs = [] } = pageData;
    const reasons = [];

    /* --- 1. HTTPS check ------------------------------------------------- */
    const isHttps = url.startsWith('https://');
    const httpsScore = isHttps ? CONFIG.https.fullScore : CONFIG.https.failScore;
    if (isHttps) {
      reasons.push({ text: 'HTTPS connection verified — encrypted and secure', severity: 'none' });
    } else {
      reasons.push({ text: 'Site does not use HTTPS — connection is not secure', severity: 'high' });
    }

    /* --- 2. External scripts / trackers --------------------------------- */
    const pageDomain = _extractDomain(url);
    const externalScripts = scriptSrcs.filter(src => {
      try {
        const scriptDomain = _extractDomain(src.startsWith('//') ? 'https:' + src : src);
        return scriptDomain && scriptDomain !== pageDomain;
      } catch {
        return false;
      }
    });

    let trackerCount = 0;
    const trackerNames = new Set();
    for (const src of externalScripts) {
      for (const pattern of CONFIG.externalScripts.trackerPatterns) {
        if (src.toLowerCase().includes(pattern.toLowerCase())) {
          trackerCount++;
          trackerNames.add(pattern);
          break; // count each script only once
        }
      }
    }

    const externalScriptScore = _clamp(
      100 - trackerCount * CONFIG.externalScripts.penaltyPerTracker,
    );

    if (trackerCount > 0) {
      reasons.push({
        text: `${trackerCount} external tracker${trackerCount > 1 ? 's' : ''} detected`,
        severity: trackerCount >= 5 ? 'high' : trackerCount >= 2 ? 'medium' : 'low',
      });
    }
    if (externalScripts.length > trackerCount) {
      const otherCount = externalScripts.length - trackerCount;
      reasons.push({
        text: `${otherCount} other external script${otherCount > 1 ? 's' : ''} loaded`,
        severity: 'low',
      });
    }
    if (trackerCount === 0 && externalScripts.length === 0) {
      reasons.push({ text: 'No external trackers or third-party scripts detected', severity: 'none' });
    }

    /* --- 3. Urgency language -------------------------------------------- */
    const urgencyResult = _countPatternMatches(bodyText, CONFIG.urgency.phrases);
    const urgencyScore  = _clamp(100 - urgencyResult.count * CONFIG.urgency.penaltyPerHit);
    if (urgencyResult.count > 0) {
      const examples = urgencyResult.matched.slice(0, 3).map(s => `\u201c${s}\u201d`).join(', ');
      reasons.push({
        text: `Urgency / scarcity wording found (${urgencyResult.count} hit${urgencyResult.count > 1 ? 's' : ''}): ${examples}`,
        severity: urgencyResult.count >= 4 ? 'high' : urgencyResult.count >= 2 ? 'medium' : 'low',
      });
    } else {
      reasons.push({ text: 'No urgency or manipulative language detected', severity: 'none' });
    }

    /* --- 4. Privacy‑risk keywords --------------------------------------- */
    const privacyResult = _countPatternMatches(bodyText, CONFIG.privacy.phrases);
    const privacyScore  = _clamp(100 - privacyResult.count * CONFIG.privacy.penaltyPerHit);
    if (privacyResult.count > 0) {
      const examples = privacyResult.matched.slice(0, 3).map(s => `\u201c${s}\u201d`).join(', ');
      reasons.push({
        text: `Privacy\u2011risk keywords present (${privacyResult.count} hit${privacyResult.count > 1 ? 's' : ''}): ${examples}`,
        severity: privacyResult.count >= 3 ? 'high' : privacyResult.count >= 1 ? 'medium' : 'low',
      });
    } else {
      reasons.push({ text: 'No privacy-risk keywords found', severity: 'none' });
    }

    /* --- Weighted final score ------------------------------------------- */
    const finalScore = Math.round(
      CONFIG.weights.https           * httpsScore +
      CONFIG.weights.externalScripts * externalScriptScore +
      CONFIG.weights.urgency         * urgencyScore +
      CONFIG.weights.privacy         * privacyScore,
    );

    const trustScore = _clamp(finalScore);

    /* --- Risk level ----------------------------------------------------- */
    let riskLevel;
    if (trustScore >= 80)      riskLevel = 'Low';
    else if (trustScore >= 50) riskLevel = 'Medium';
    else                       riskLevel = 'High';

    /* --- If no issues, add a positive note ------------------------------ */
    if (reasons.length === 0) {
      reasons.push({ text: 'No issues detected — site appears trustworthy', severity: 'none' });
    }

    return {
      trustScore,
      riskLevel,
      reasons,
      details: {
        httpsScore,
        externalScriptScore,
        urgencyScore,
        privacyScore,
        trackerCount,
        externalScriptCount: externalScripts.length,
        urgencyHits: urgencyResult.count,
        urgencyMatched: urgencyResult.matched,
        privacyHits: privacyResult.count,
        privacyMatched: privacyResult.matched,
        trackerNames: [...trackerNames],
      },
    };
  }

  /**
   * Extract the hostname / domain from a URL string.
   */
  function _extractDomain(url) {
    try {
      return new URL(url).hostname;
    } catch {
      return '';
    }
  }

  /* --- Public interface -------------------------------------------------- */
  return { analyze };
})();
