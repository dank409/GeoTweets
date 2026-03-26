// GeoTweets — Content Script
// Detects tweets on X, resolves account regions via page script,
// and hides/shows based on user's filter settings.

'use strict';

(() => {
  const {
    applyBlockedState,
    clearBlockedState,
    getBadgeHost,
    revealBlockedState
  } = globalThis.GeoTweetsShared;

  // ── Constants ──────────────────────────────────────────────────────────

  const CACHE_KEY = 'geotweets_cache';
  const CACHE_EXPIRY_DAYS = 30;
  const CACHE_EXPIRY_NO_LOC = 14;
  const MAX_CACHE_SIZE = 5000;
  const TARGET_SELECTORS = 'article[data-testid="tweet"], [data-testid="UserCell"], [data-testid="User-Name"]';

  // ── State ──────────────────────────────────────────────────────────────

  let locationCache = new Map();     // screenName → { location, expiry }
  let extensionEnabled = true;
  let blockedCountries = [];
  let filterMode = 'block';          // 'block' or 'allow'
  let hideUnknown = false;
  let rateLimitResetTime = 0;
  let filteredCount = 0;

  const twitterQueue = [];
  const queuedUsernames = new Set();
  const processingUsernames = new Set();
  let isProcessingTwitter = false;
  let hasUnsavedChanges = false;
  let saveCacheTimer = null;
  let observer = null;

  // ── Storage helpers ────────────────────────────────────────────────────

  function isContextInvalid() {
    return !chrome.runtime?.id;
  }

  const storage = {
    get: (keys) => new Promise(resolve => {
      if (isContextInvalid()) return resolve({});
      chrome.storage.local.get(keys, resolve);
    }),
    set: (data) => new Promise(resolve => {
      if (isContextInvalid()) return resolve();
      chrome.storage.local.set(data, resolve);
    })
  };

  // ── Settings ───────────────────────────────────────────────────────────

  async function loadSettings() {
    try {
      const res = await storage.get([
        'extension_enabled', 'blocked_countries', 'filter_mode', 'hide_unknown'
      ]);
      extensionEnabled = res.extension_enabled ?? true;
      filterMode = res.filter_mode || 'block';
      hideUnknown = res.hide_unknown ?? false;
      if (res.blocked_countries) {
        blockedCountries = Array.isArray(res.blocked_countries)
          ? res.blocked_countries.map(s => s.toLowerCase())
          : [];
      }
    } catch (e) {}
  }

  // ── Cache ──────────────────────────────────────────────────────────────

  async function loadCache() {
    try {
      const res = await storage.get(CACHE_KEY);
      if (!res[CACHE_KEY]) return;
      const now = Date.now();
      for (const [user, entry] of Object.entries(res[CACHE_KEY])) {
        const data = typeof entry === 'object' ? entry : { location: entry, expiry: now + (CACHE_EXPIRY_DAYS * 86400000) };
        if (data.expiry > now) {
          locationCache.set(user, data);
        }
      }
      if (locationCache.size > MAX_CACHE_SIZE) cleanCache();
    } catch (e) {}
  }

  function saveCacheEntry(username, location) {
    if (isContextInvalid()) return;
    const days = location === null ? CACHE_EXPIRY_NO_LOC : CACHE_EXPIRY_DAYS;
    locationCache.set(username, {
      location,
      expiry: Date.now() + (days * 86400000)
    });
    hasUnsavedChanges = true;
    if (locationCache.size > MAX_CACHE_SIZE + 100) cleanCache();
    if (saveCacheTimer) clearTimeout(saveCacheTimer);
    saveCacheTimer = setTimeout(flushCacheToDisk, 2000);
  }

  async function flushCacheToDisk() {
    if (!hasUnsavedChanges || isContextInvalid()) return;
    const exportObj = {};
    const now = Date.now();
    for (const [k, v] of locationCache) {
      if (v.expiry > now) exportObj[k] = v;
    }
    await storage.set({ [CACHE_KEY]: exportObj });
    hasUnsavedChanges = false;
  }

  function cleanCache() {
    const now = Date.now();
    for (const [k, v] of locationCache) {
      if (v.expiry <= now) locationCache.delete(k);
    }
    if (locationCache.size > MAX_CACHE_SIZE) {
      const toRemove = locationCache.size - MAX_CACHE_SIZE;
      const iter = locationCache.keys();
      for (let i = 0; i < toRemove; i++) locationCache.delete(iter.next().value);
    }
    hasUnsavedChanges = true;
  }

  // ── Twitter API queue ──────────────────────────────────────────────────

  async function processTwitterQueue() {
    if (isProcessingTwitter || twitterQueue.length === 0 || isContextInvalid()) return;

    const now = Math.floor(Date.now() / 1000);
    if (rateLimitResetTime > now) {
      setTimeout(processTwitterQueue, Math.min((rateLimitResetTime - now) * 1000, 30000));
      return;
    }

    isProcessingTwitter = true;
    const req = twitterQueue.shift();
    if (!req) { isProcessingTwitter = false; return; }

    try {
      const location = await new Promise((resolve) => {
        const id = Date.now() + Math.random();

        const handler = (e) => {
          if (e.source !== window || e.data?.target !== 'geotweets_content') return;
          if (e.data.type !== 'locationResponse' || e.data.requestId !== id) return;

          window.removeEventListener('message', handler);

          if (!e.data.isRateLimited) {
            saveCacheEntry(req.screenName, e.data.location);
          }
          resolve(e.data.location);
        };

        window.addEventListener('message', handler);

        window.postMessage({
          type: 'fetchLocation',
          screenName: req.screenName,
          requestId: id,
          target: 'geotweets_page'
        }, '*');

        // Timeout after 10 seconds
        setTimeout(() => {
          window.removeEventListener('message', handler);
          resolve(null);
        }, 10000);
      });

      req.resolve(location);
      queuedUsernames.delete(req.screenName);

      // Rate-limit: wait 1.5s between requests
      setTimeout(() => {
        isProcessingTwitter = false;
        processTwitterQueue();
      }, 1500);
    } catch (e) {
      req.resolve(null);
      isProcessingTwitter = false;
      processTwitterQueue();
    }
  }

  async function getLocation(screenName) {
    if (locationCache.has(screenName)) {
      const data = locationCache.get(screenName);
      if (Date.now() < data.expiry) return data.location;
      locationCache.delete(screenName);
    }

    if (queuedUsernames.has(screenName)) return null;

    return new Promise((resolve) => {
      queuedUsernames.add(screenName);
      twitterQueue.push({ screenName, resolve });
      if (!isProcessingTwitter) setTimeout(processTwitterQueue, 100);
    });
  }

  // ── DOM: Extract username from tweet ───────────────────────────────────

  function extractUsername(el) {
    const userNode = el.querySelector('[data-testid="User-Name"]');
    if (!userNode) return null;
    for (const link of userNode.querySelectorAll('a[href^="/"]')) {
      const m = link.getAttribute('href').match(/^\/([^\/\?]+)$/);
      if (m && !['home', 'explore', 'notifications', 'messages', 'search', 'settings', 'i', 'compose', 'lists', 'bookmarks', 'communities', 'premium'].includes(m[1])) {
        return m[1];
      }
    }
    return null;
  }

  // ── Filtering logic ────────────────────────────────────────────────────

  function shouldHide(location) {
    if (!blockedCountries.length) return false;

    if (!location) {
      return hideUnknown;
    }

    const locLower = location.toLowerCase();
    const matches = blockedCountries.some(c => locLower.includes(c));

    if (filterMode === 'block') {
      return matches;
    } else {
      // Allow mode: hide if NOT matching
      return !matches;
    }
  }

  function getBlockTarget(article) {
    return article.closest('[data-testid="cellInnerDiv"]') || article;
  }

  function ensureBlockedOverlay(target) {
    let overlay = target.querySelector('.gt-overlay');
    if (overlay) return overlay;

    overlay = document.createElement('button');
    overlay.type = 'button';
    overlay.className = 'gt-overlay';
    overlay.setAttribute('aria-label', 'Reveal blocked tweet');

    const banner = document.createElement('span');
    banner.className = 'gt-overlay-banner';

    const label = document.createElement('span');
    label.className = 'gt-overlay-text';
    label.textContent = 'Blocked Region';

    const hint = document.createElement('span');
    hint.className = 'gt-overlay-hint';
    hint.textContent = 'Click to reveal';

    banner.append(label, hint);
    overlay.appendChild(banner);

    overlay.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      revealBlockedState(target);
    });

    target.appendChild(overlay);
    return overlay;
  }

  function applyBlockedPresentation(article) {
    const target = getBlockTarget(article);
    applyBlockedState(target);
    ensureBlockedOverlay(target);
    article.dataset.gtHidden = 'true';
  }

  function clearBlockedPresentation(target) {
    clearBlockedState(target);
    target.querySelectorAll('.gt-overlay').forEach((overlay) => overlay.remove());
  }

  function clearAllBlockedPresentation() {
    document.querySelectorAll('.geotweets-blocked, .geotweets-revealed, .geotweets-hidden').forEach((el) => {
      clearBlockedPresentation(el);
    });
    document.querySelectorAll('article[data-gt-hidden]').forEach((article) => {
      delete article.dataset.gtHidden;
    });
  }

  // ── DOM: Process a tweet element ───────────────────────────────────────

  async function processTweet(container, screenName) {
    if (container.dataset.gtProcessed === 'true' || processingUsernames.has(screenName)) return;
    processingUsernames.add(screenName);
    container.dataset.gtProcessed = 'processing';

    try {
      const location = await getLocation(screenName);

      // Apply filtering
      if (blockedCountries.length > 0) {
        const hide = shouldHide(location);

        if (hide) {
          const article = container.closest('article[data-testid="tweet"]');
          if (article) {
            applyBlockedPresentation(article);
            container.dataset.gtProcessed = 'true';
            updateFilteredCount();
            return;
          }
        }
      }

      // Add flag/badge if we have location
      if (location) {
        addLocationBadge(container, screenName, location);
      }

      container.dataset.gtProcessed = 'true';
    } catch (e) {
      container.dataset.gtProcessed = 'failed';
    } finally {
      processingUsernames.delete(screenName);
    }
  }

  // ── DOM: Add location badge ────────────────────────────────────────────

  function addLocationBadge(container, screenName, location) {
    const nameNode = container.querySelector('[data-testid="User-Name"]');
    if (!nameNode || nameNode.querySelector('.gt-badge')) return;

    const badge = document.createElement('span');
    badge.className = 'gt-badge';
    badge.title = `Account based in ${location}`;
    badge.textContent = location;

    const target = getBadgeHost(nameNode);
    if (!target) return;
    target.appendChild(badge);
  }

  // ── Filtered count ─────────────────────────────────────────────────────

  function updateFilteredCount() {
    const hidden = document.querySelectorAll('article[data-gt-hidden="true"]');
    filteredCount = hidden.length;
    if (!isContextInvalid()) {
      chrome.runtime.sendMessage({
        type: 'updateFilteredCount',
        count: filteredCount
      }).catch(() => {});
    }
  }

  // ── IntersectionObserver: process tweets as they enter viewport ─────────

  const viewportObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        viewportObserver.unobserve(entry.target);
        const user = extractUsername(entry.target);
        if (user) processTweet(entry.target, user);
      }
    });
  }, { rootMargin: '1000px' });

  function scan() {
    if (!extensionEnabled || isContextInvalid()) return;
    document.querySelectorAll(`${TARGET_SELECTORS}:not([data-gt-observing])`).forEach(el => {
      el.dataset.gtObserving = 'true';
      viewportObserver.observe(el);
    });
  }

  // ── Profile page indicator ─────────────────────────────────────────────

  async function checkProfilePage() {
    const match = location.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/?$/);
    if (!match) return;
    const handle = match[1];
    const reserved = ['home', 'explore', 'search', 'notifications', 'messages',
      'settings', 'i', 'compose', 'lists', 'bookmarks', 'communities', 'premium'];
    if (reserved.includes(handle.toLowerCase())) return;
    if (document.querySelector('.gt-profile-indicator')) return;

    const location_ = await getLocation(handle);
    if (!location_) return;
    if (document.querySelector('.gt-profile-indicator')) return;

    const bioEl = document.querySelector('[data-testid="UserDescription"]');
    const target = bioEl || document.querySelector('[data-testid="UserName"]');
    if (!target) return;

    const indicator = document.createElement('div');
    indicator.className = 'gt-profile-indicator';
    const escapedLoc = document.createElement('strong');
    escapedLoc.textContent = location_;
    indicator.append('🌍 Account based in ', escapedLoc);
    target.parentNode.insertBefore(indicator, target.nextSibling);
  }

  // ── Re-filter (when settings change) ───────────────────────────────────

  function refilter() {
    // Un-hide everything first
    clearAllBlockedPresentation();

    if (!extensionEnabled || blockedCountries.length === 0) {
      updateFilteredCount();
      return;
    }

    // Re-apply filtering based on cache
    document.querySelectorAll('article[data-testid="tweet"]').forEach(article => {
      const userNode = article.querySelector('[data-testid="User-Name"]');
      if (!userNode) return;
      const user = extractUsername(article);
      if (!user) return;

      if (locationCache.has(user)) {
        const location = locationCache.get(user).location;
        if (shouldHide(location)) {
          applyBlockedPresentation(article);
        }
      }
    });

    updateFilteredCount();
  }

  // ── Message listener (from popup / background) ─────────────────────────

  function setupMessageListeners() {
    // From page script (rate limit info)
    window.addEventListener('message', (e) => {
      if (e.source === window && e.data?.target === 'geotweets_content' && e.data.type === 'rateLimitInfo') {
        rateLimitResetTime = e.data.resetTime;
      }
    });

    // From popup/background
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
      if (request.type === 'extensionToggle') {
        extensionEnabled = request.enabled;
        if (extensionEnabled) {
          scan();
        } else {
          // Un-hide everything
          clearAllBlockedPresentation();
          document.querySelectorAll('.gt-badge').forEach(el => el.remove());
          viewportObserver.disconnect();
          updateFilteredCount();
        }
      } else if (request.type === 'settingsUpdate') {
        if (request.blocked_countries !== undefined) {
          blockedCountries = (request.blocked_countries || []).map(s => s.toLowerCase());
        }
        if (request.filter_mode !== undefined) {
          filterMode = request.filter_mode;
        }
        if (request.hide_unknown !== undefined) {
          hideUnknown = request.hide_unknown;
        }
        refilter();
      } else if (request.type === 'getStatus') {
        const now = Math.floor(Date.now() / 1000);
        sendResponse({
          rateLimited: rateLimitResetTime > now,
          resetTime: rateLimitResetTime,
          queueLength: twitterQueue.length,
          cacheSize: locationCache.size,
          filteredCount
        });
      }
    });
  }

  // ── Init ───────────────────────────────────────────────────────────────

  async function init() {
    await loadSettings();
    await loadCache();
    if (!extensionEnabled) return;

    // Inject page script
    const script = document.createElement('script');
    script.src = chrome.runtime.getURL('pageScript.js');
    script.onload = () => script.remove();
    (document.head || document.documentElement).appendChild(script);

    // Inject styles
    if (!document.getElementById('gt-style')) {
      const s = document.createElement('style');
      s.id = 'gt-style';
      s.textContent = `
        .gt-badge {
          display: inline-flex; align-items: center;
          margin: 0 0 0 6px; padding: 0 6px;
          font-size: 11px; font-weight: 500; line-height: 16px;
          color: rgb(29, 155, 240);
          background: rgba(29, 155, 240, 0.1);
          border: 1px solid rgba(29, 155, 240, 0.2);
          border-radius: 9999px; white-space: nowrap;
          vertical-align: middle;
          transform: translateY(-1px);
          flex-shrink: 0;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        }
        .gt-profile-indicator {
          display: flex; align-items: center; gap: 4px;
          margin: 8px 0; padding: 8px 12px;
          font-size: 13px; color: rgb(231, 233, 234);
          background: rgba(29, 155, 240, 0.08);
          border: 1px solid rgba(29, 155, 240, 0.15);
          border-radius: 12px;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        }
        .gt-profile-indicator strong { color: rgb(29, 155, 240); }
      `;
      (document.head || document.documentElement).appendChild(s);
    }

    setupMessageListeners();

    // MutationObserver for new tweets
    observer = new MutationObserver(scan);
    observer.observe(document.body, { childList: true, subtree: true });

    // Initial scan
    scan();

    // Check profile page
    setTimeout(checkProfilePage, 1500);

    // Monitor SPA navigation
    let lastPath = location.pathname;
    setInterval(() => {
      if (location.pathname !== lastPath) {
        lastPath = location.pathname;
        document.querySelectorAll('.gt-profile-indicator').forEach(el => el.remove());
        setTimeout(checkProfilePage, 1000);
        setTimeout(scan, 500);
      }
    }, 500);
  }

  // ── Start ──────────────────────────────────────────────────────────────

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // Flush on page hide
  window.addEventListener('pagehide', () => {
    if (saveCacheTimer) clearTimeout(saveCacheTimer);
    flushCacheToDisk();
  });
})();
