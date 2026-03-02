/**
 * popup.js
 * --------
 * Controller for the extension popup.
 *
 * Responsibilities:
 *   1. Orchestrate the "feel-real" loading experience with step messages.
 *   2. Send an "analyze" message to the active tab's content script.
 *   3. Render trust report with animated rings, counters, & risk theming.
 *   4. Provide a collapsible "Why this score?" explanation section.
 *   5. Offer a Demo Mode for academic presentations.
 *
 * All analysis logic lives in analyzer.js & content.js — this file is
 * purely UI orchestration and rendering.
 */

(() => {
  'use strict';

  /* ====================================================================
   *  DOM REFERENCES
   * ==================================================================== */

  const dom = {
    /* State sections */
    loading:        document.getElementById('loading'),
    results:        document.getElementById('results'),
    error:          document.getElementById('error'),
    errorText:      document.getElementById('errorText'),
    retryBtn:       document.getElementById('retryBtn'),

    /* Loading text */
    loadingText:    document.getElementById('loadingText'),
    loadingSubtext: document.getElementById('loadingSubtext'),

    /* Hero ring */
    heroArc:        document.getElementById('heroArc'),
    heroCap:        document.getElementById('heroCap'),
    heroGlow:       document.getElementById('heroGlow'),
    heroScore:      document.getElementById('heroScore'),

    /* Risk pill */
    riskPill:       document.getElementById('riskPill'),
    riskDot:        document.getElementById('riskDot'),
    riskText:       document.getElementById('riskText'),

    /* Explain toggle & section */
    explainToggle:  document.getElementById('explainToggle'),
    explainSection: document.getElementById('explainSection'),
    reasonsList:    document.getElementById('reasonsList'),

    /* Demo mode */
    demoBtn:        document.getElementById('demoBtn'),
    demoPanel:      document.getElementById('demoPanel'),

    /* Footer */
    footerTime:     document.getElementById('footerTime'),

    /* Analysis timing */
    heroTiming:     document.getElementById('heroTiming'),
  };

  /* ====================================================================
   *  CONSTANTS
   * ==================================================================== */

  const CIRC_HERO = 2 * Math.PI * 84;   // main ring  r=84  → 527.79
  const CIRC_MINI = 2 * Math.PI * 21;   // mini rings r=21  → 131.95

  /** Category detail key → DOM slug */
  const CAT_SLUGS = {
    httpsScore:          'https',
    externalScriptScore: 'trackers',
    urgencyScore:        'urgency',
    privacyScore:        'privacy',
  };

  /** Sequential loading-step messages shown during analysis */
  const LOADING_STEPS = [
    { text: 'Analyzing website\u2026',  sub: 'Initializing scan' },
    { text: 'Checking security\u2026',  sub: 'Verifying HTTPS & certificates' },
    { text: 'Scanning trackers\u2026',  sub: 'Detecting external scripts' },
    { text: 'Analyzing content\u2026',  sub: 'Running NLP risk detection' },
    { text: 'Generating report\u2026',  sub: 'Calculating trust score' },
  ];

  /* ====================================================================
   *  DEMO PROFILES — pre‑built data for presentation demos
   * ==================================================================== */

  const DEMO_PROFILES = {
    safe: {
      trustScore: 94,
      riskLevel: 'Low',
      reasons: [
        { text: 'HTTPS connection verified \u2014 encrypted and secure', severity: 'none' },
        { text: 'No external trackers or third-party scripts detected', severity: 'none' },
        { text: 'No urgency or manipulative language detected', severity: 'none' },
        { text: 'No privacy-risk keywords found', severity: 'none' },
      ],
      details: {
        httpsScore: 100, externalScriptScore: 100,
        urgencyScore: 88, privacyScore: 90,
      },
    },
    medium: {
      trustScore: 63,
      riskLevel: 'Medium',
      reasons: [
        { text: 'HTTPS connection verified \u2014 encrypted and secure', severity: 'none' },
        { text: '3 external trackers detected', severity: 'medium' },
        { text: 'Urgency / scarcity wording found (2 hits): \u201climited time\u201d, \u201churry\u201d', severity: 'medium' },
        { text: 'Privacy\u2011risk keywords present (1 hit): \u201cpersonal information\u201d', severity: 'low' },
      ],
      details: {
        httpsScore: 100, externalScriptScore: 70,
        urgencyScore: 50, privacyScore: 55,
      },
    },
    high: {
      trustScore: 24,
      riskLevel: 'High',
      reasons: [
        { text: 'Site does not use HTTPS \u2014 connection is not secure', severity: 'high' },
        { text: '7 external trackers detected', severity: 'high' },
        { text: 'Urgency / scarcity wording found (5 hits): \u201cact now\u201d, \u201climited time\u201d, \u201churry\u201d', severity: 'high' },
        { text: 'Privacy\u2011risk keywords present (4 hits): \u201ccredit card number\u201d, \u201cverify your identity\u201d, \u201caccount suspended\u201d', severity: 'high' },
      ],
      details: {
        httpsScore: 0, externalScriptScore: 20,
        urgencyScore: 15, privacyScore: 25,
      },
    },
  };

  /* ====================================================================
   *  STATE
   * ==================================================================== */

  let isDemo       = false;
  let explainOpen  = false;
  let analysisT0   = 0;         // timestamp when analysis starts

  /* ====================================================================
   *  ENTRY POINT & EVENT WIRING
   * ==================================================================== */

  init();

  /* Retry button */
  dom.retryBtn.addEventListener('click', () => {
    showState('loading');
    init();
  });

  /* "Why this score?" toggle */
  dom.explainToggle.addEventListener('click', () => {
    explainOpen = !explainOpen;
    dom.explainSection.classList.toggle('explain-section--open', explainOpen);
    dom.explainToggle.classList.toggle('explain-toggle--open', explainOpen);
    dom.explainToggle.querySelector('.explain-toggle__text').textContent =
      explainOpen ? 'Hide details' : 'Why this score?';
  });

  /* Demo panel open / close */
  dom.demoBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    dom.demoPanel.classList.toggle('demo-panel--open');
  });

  /* Click outside to close demo panel */
  document.addEventListener('click', () => {
    if (dom.demoPanel.classList.contains('demo-panel--open')) {
      dom.demoPanel.classList.remove('demo-panel--open');
    }
  });

  /* Demo profile selection */
  dom.demoPanel.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-demo]');
    if (!btn) return;
    e.stopPropagation();
    const profile = DEMO_PROFILES[btn.dataset.demo];
    if (!profile) return;
    isDemo = true;
    dom.demoPanel.classList.remove('demo-panel--open');
    showState('loading');
    runLoadingSteps().then(() => renderReport(profile));
  });

  /* ====================================================================
   *  CORE — INITIALIZATION & ANALYSIS
   * ==================================================================== */

  async function init() {
    isDemo = false;
    analysisT0 = performance.now();
    resetExplainSection();

    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

      if (!tab?.id || tab.url?.startsWith('chrome://') || tab.url?.startsWith('chrome-extension://')) {
        showError('Cannot analyze internal Chrome pages.');
        return;
      }

      /* Inject scripts (idempotent) */
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ['analyzer.js', 'content.js'],
        });
      } catch { /* already injected — OK */ }

      /* Run analysis & loading animation in parallel; render when both done */
      let analysisResult = null;
      let analysisError  = null;

      const analysisPromise = new Promise((resolve) => {
        chrome.tabs.sendMessage(tab.id, { action: 'analyze' }, (response) => {
          if (chrome.runtime.lastError) {
            analysisError = 'Could not connect to the page. Try refreshing it.';
          } else if (!response || !response.success) {
            analysisError = response?.error || 'Analysis failed. Please try again.';
          } else {
            analysisResult = response.report;
          }
          resolve();
        });
      });

      const delayPromise = runLoadingSteps();

      await Promise.all([analysisPromise, delayPromise]);

      if (analysisError) {
        showError(analysisError);
      } else {
        renderReport(analysisResult);
      }

    } catch (err) {
      showError(err.message);
    }
  }

  /* ====================================================================
   *  LOADING STEPS ANIMATION — cycles through messages for ~1.8 s
   * ==================================================================== */

  function runLoadingSteps() {
    return new Promise((resolve) => {
      let step = 0;
      const interval = setInterval(() => {
        if (step < LOADING_STEPS.length) {
          dom.loadingText.textContent    = LOADING_STEPS[step].text;
          dom.loadingSubtext.textContent = LOADING_STEPS[step].sub;
          step++;
        }
      }, 350);

      setTimeout(() => {
        clearInterval(interval);
        resolve();
      }, 1800);
    });
  }

  /* ====================================================================
   *  RENDERING
   * ==================================================================== */

  function renderReport(report) {
    const { trustScore, riskLevel, reasons, details } = report;

    /* ── Body risk class ─────────────────────────────────────────────── */
    document.body.classList.remove('risk-low', 'risk-medium', 'risk-high');
    document.body.classList.add(`risk-${riskLevel.toLowerCase()}`);

    /* ── Hero ring ───────────────────────────────────────────────────── */
    animateHeroRing(trustScore);
    /* ── Timing text ─────────────────────────────────────────────────────────── */
    if (isDemo) {
      dom.heroTiming.textContent = 'Demo mode';
    } else {
      const elapsed = ((performance.now() - analysisT0) / 1000).toFixed(1);
      dom.heroTiming.textContent = `Analyzed in ${elapsed}s`;
    }
    /* ── Risk pill ───────────────────────────────────────────────────── */
    dom.riskText.textContent = `${riskLevel} Risk`;

    /* ── Mini-card rings ─────────────────────────────────────────────── */
    animateMiniCards(details);

    /* ── Reasons list (inside collapsible explain section) ────────────── */
    renderReasons(reasons);

    /* ── Reset explain section for new results ───────────────────────── */
    resetExplainSection();

    /* ── Footer ──────────────────────────────────────────────────────── */
    dom.footerTime.textContent =
      `${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;

    /* ── Show results ────────────────────────────────────────────────── */
    showState('results');
  }

  /* ── Hero ring animation ───────────────────────────────────────────── */

  function animateHeroRing(score) {
    const target = CIRC_HERO * (1 - score / 100);

    /* Reset to fully hidden */
    dom.heroArc.style.strokeDasharray  = CIRC_HERO;
    dom.heroArc.style.strokeDashoffset = CIRC_HERO;
    dom.heroCap.setAttribute('opacity', '0');

    /* Force reflow so CSS transition fires */
    void dom.heroArc.getBoundingClientRect();

    /* Animate arc fill */
    dom.heroArc.style.strokeDashoffset = target;

    /* Show end-cap after arc mostly filled */
    if (score > 4) {
      setTimeout(() => dom.heroCap.setAttribute('opacity', '1'), 950);
    }

    /* Animate score counter (0 → score) */
    animateCounter(dom.heroScore, 0, score, 1200);
  }

  /* ── Mini-card ring animations ─────────────────────────────────────── */

  function animateMiniCards(details) {
    for (const [key, slug] of Object.entries(CAT_SLUGS)) {
      const value = details[key] ?? 0;
      const arc   = document.getElementById(`mArc-${slug}`);
      const label = document.getElementById(`mVal-${slug}`);

      if (arc) {
        const target = CIRC_MINI * (1 - value / 100);
        arc.style.strokeDasharray  = CIRC_MINI;
        arc.style.strokeDashoffset = CIRC_MINI;
        void arc.getBoundingClientRect();
        arc.style.strokeDashoffset = target;
      }
      if (label) {
        animateCounter(label, 0, value, 1000);
      }
    }
  }

  /* ── Animated counter (ease-out cubic) ─────────────────────────────── */

  function animateCounter(el, from, to, duration) {
    const t0 = performance.now();
    (function step(now) {
      const p    = Math.min((now - t0) / duration, 1);
      const ease = 1 - Math.pow(1 - p, 3);            // ease-out cubic
      el.textContent = Math.round(from + (to - from) * ease);
      if (p < 1) requestAnimationFrame(step);
    })(t0);
  }

  /* ── Reasons list ──────────────────────────────────────────────────── */

  function renderReasons(reasons) {
    dom.reasonsList.innerHTML = '';

    reasons.forEach((r, i) => {
      const li = document.createElement('li');
      li.className = 'details-card__item';
      li.style.animationDelay = `${0.06 + i * 0.06}s`;
      li.innerHTML = `
        <span class="details-card__dot details-card__dot--${r.severity}"></span>
        <span class="details-card__text">${escapeHtml(r.text)}</span>
      `;
      dom.reasonsList.appendChild(li);
    });
  }

  /* ====================================================================
   *  HELPERS
   * ==================================================================== */

  /** Toggle between loading / results / error views */
  function showState(s) {
    dom.loading.classList.toggle('hidden', s !== 'loading');
    dom.results.classList.toggle('hidden', s !== 'results');
    dom.error.classList.toggle('hidden',   s !== 'error');
  }

  /** Show error state with message */
  function showError(msg) {
    dom.errorText.textContent = msg;
    showState('error');
  }

  /** Collapse the explain section and reset toggle text */
  function resetExplainSection() {
    explainOpen = false;
    dom.explainSection.classList.remove('explain-section--open');
    dom.explainToggle.classList.remove('explain-toggle--open');
    const textEl = dom.explainToggle.querySelector('.explain-toggle__text');
    if (textEl) textEl.textContent = 'Why this score?';
  }

  /** Escape HTML to prevent XSS in reason text */
  function escapeHtml(str) {
    const d = document.createElement('div');
    d.appendChild(document.createTextNode(str));
    return d.innerHTML;
  }

})();
