// GeoTweets — Popup Script
// Reads/writes settings directly to chrome.storage.local using the same keys
// as the content script. Notifies active X tabs when settings change.

'use strict';

const {
  deriveContinentState,
  setContinentExpanded,
  setCountriesSelected,
  setCountrySelected
} = globalThis.GeoTweetsShared;

// ── Data ─────────────────────────────────────────────────────────────────

const REGIONS = {
  'North America': [
    'United States', 'Canada', 'Mexico', 'Cuba', 'Dominican Republic',
    'Guatemala', 'Honduras', 'El Salvador', 'Nicaragua', 'Costa Rica',
    'Panama', 'Jamaica', 'Trinidad and Tobago', 'Haiti', 'Puerto Rico'
  ],
  'South America': [
    'Brazil', 'Argentina', 'Colombia', 'Chile', 'Peru', 'Venezuela',
    'Ecuador', 'Bolivia', 'Paraguay', 'Uruguay'
  ],
  'Europe': [
    'United Kingdom', 'France', 'Germany', 'Spain', 'Italy', 'Netherlands',
    'Belgium', 'Switzerland', 'Austria', 'Sweden', 'Norway', 'Denmark',
    'Finland', 'Poland', 'Portugal', 'Ireland', 'Greece', 'Czech Republic',
    'Romania', 'Hungary', 'Ukraine', 'Serbia', 'Croatia', 'Bulgaria',
    'Slovakia', 'Slovenia', 'Lithuania', 'Latvia', 'Estonia', 'Iceland',
    'Luxembourg', 'Malta', 'Cyprus', 'Albania', 'Montenegro',
    'North Macedonia', 'Bosnia and Herzegovina', 'Kosovo', 'Moldova', 'Georgia'
  ],
  'Middle East': [
    'Turkey', 'Saudi Arabia', 'United Arab Emirates', 'Israel', 'Iran',
    'Iraq', 'Qatar', 'Kuwait', 'Oman', 'Bahrain', 'Jordan', 'Lebanon',
    'Syria', 'Yemen', 'Palestinian Territory'
  ],
  'Asia': [
    'India', 'Japan', 'China', 'South Korea', 'Indonesia', 'Philippines',
    'Vietnam', 'Thailand', 'Malaysia', 'Singapore', 'Pakistan', 'Bangladesh',
    'Sri Lanka', 'Nepal', 'Taiwan', 'Hong Kong', 'Cambodia', 'Myanmar',
    'Kazakhstan', 'Uzbekistan', 'Afghanistan', 'Mongolia', 'North Korea',
    'Kyrgyzstan', 'Tajikistan', 'Turkmenistan', 'Azerbaijan', 'Armenia'
  ],
  'Africa': [
    'Nigeria', 'South Africa', 'Egypt', 'Kenya', 'Ghana', 'Ethiopia',
    'Morocco', 'Tanzania', 'Algeria', 'Uganda', 'Senegal', 'Cameroon',
    'Tunisia', 'Libya', 'Sudan', 'Rwanda', 'Mali', 'Mozambique', 'Niger',
    'Zambia', 'Zimbabwe', 'Somalia', 'Congo'
  ],
  'Oceania': [
    'Australia', 'New Zealand'
  ],
  'Russia & CIS': [
    'Russia', 'Belarus'
  ]
};

const ALL_COUNTRIES = Object.values(REGIONS).flat().sort();

let blockedCountries = [];
let filterMode = 'block';
let extensionEnabled = true;
let hideUnknown = false;
let expandedContinents = new Set();

// ── Init ─────────────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', async () => {
  await loadSettings();
  applyToUI();
  renderRegionsTab();
  bindEvents();
  checkStatus();
});

async function loadSettings() {
  const res = await chrome.storage.local.get([
    'extension_enabled', 'blocked_countries', 'filter_mode', 'hide_unknown'
  ]);
  extensionEnabled = res.extension_enabled ?? true;
  blockedCountries = Array.isArray(res.blocked_countries) ? res.blocked_countries : [];
  filterMode = res.filter_mode || 'block';
  hideUnknown = res.hide_unknown ?? false;
}

function applyToUI() {
  document.getElementById('enableToggle').checked = extensionEnabled;
  document.getElementById('hideUnknown').checked = hideUnknown;
  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.mode === filterMode);
  });
  updateSelectedCount();
}

// ── Save & notify ────────────────────────────────────────────────────────

async function save() {
  updateSelectedCount();
  await chrome.storage.local.set({
    extension_enabled: extensionEnabled,
    blocked_countries: blockedCountries,
    filter_mode: filterMode,
    hide_unknown: hideUnknown
  });
  notifyTabs();
}

function notifyTabs() {
  chrome.tabs.query({ url: ['https://x.com/*', 'https://twitter.com/*'] }, (tabs) => {
    for (const tab of tabs) {
      if (extensionEnabled) {
        chrome.tabs.sendMessage(tab.id, {
          type: 'settingsUpdate',
          blocked_countries: blockedCountries,
          filter_mode: filterMode,
          hide_unknown: hideUnknown
        }).catch(() => {});
      } else {
        chrome.tabs.sendMessage(tab.id, {
          type: 'extensionToggle',
          enabled: false
        }).catch(() => {});
      }
    }
  });
}

// ── Events ───────────────────────────────────────────────────────────────

function bindEvents() {
  // Enable toggle
  document.getElementById('enableToggle').addEventListener('change', e => {
    extensionEnabled = e.target.checked;
    // Also send toggle message
    chrome.tabs.query({ url: ['https://x.com/*', 'https://twitter.com/*'] }, (tabs) => {
      for (const tab of tabs) {
        chrome.tabs.sendMessage(tab.id, {
          type: 'extensionToggle',
          enabled: extensionEnabled
        }).catch(() => {});
      }
    });
    save();
  });

  // Mode buttons
  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      filterMode = btn.dataset.mode;
      save();
    });
  });

  // Hide unknown
  document.getElementById('hideUnknown').addEventListener('change', e => {
    hideUnknown = e.target.checked;
    save();
  });

  // Tabs
  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(tc => tc.classList.remove('active'));
      tab.classList.add('active');
      const id = tab.dataset.tab === 'regions' ? 'tabRegions' : 'tabSearch';
      document.getElementById(id).classList.add('active');
      if (tab.dataset.tab === 'search') {
        setTimeout(() => document.getElementById('searchInput').focus(), 50);
      }
    });
  });

  // Select all / deselect all
  document.getElementById('selectAll').addEventListener('click', () => {
    blockedCountries = [...ALL_COUNTRIES];
    save();
    renderRegionsTab();
  });
  document.getElementById('deselectAll').addEventListener('click', () => {
    blockedCountries = [];
    save();
    renderRegionsTab();
  });

  // Search
  document.getElementById('searchInput').addEventListener('input', e => {
    renderSearchResults(e.target.value.trim());
  });

  // Search bulk
  document.getElementById('selectAllSearch').addEventListener('click', () => {
    document.querySelectorAll('#searchResults .region-item input[type="checkbox"]').forEach(cb => {
      const r = cb.dataset.region;
      blockedCountries = setCountrySelected(blockedCountries, r, true);
    });
    save();
    renderSearchResults(document.getElementById('searchInput').value.trim());
    renderRegionsTab();
  });
  document.getElementById('deselectAllSearch').addEventListener('click', () => {
    document.querySelectorAll('#searchResults .region-item input[type="checkbox"]').forEach(cb => {
      const r = cb.dataset.region;
      blockedCountries = setCountrySelected(blockedCountries, r, false);
    });
    save();
    renderSearchResults(document.getElementById('searchInput').value.trim());
    renderRegionsTab();
  });

  // Clear cache
  document.getElementById('clearCacheBtn').addEventListener('click', async () => {
    await chrome.storage.local.remove('geotweets_cache');
    const statusEl = document.getElementById('apiStatus');
    statusEl.textContent = 'Cache cleared. Reload X to re-detect regions.';
    statusEl.className = 'api-status visible green';
    setTimeout(() => { statusEl.className = 'api-status'; }, 3000);
  });
}

// ── Render: Regions tab ──────────────────────────────────────────────────

function renderRegionsTab() {
  const container = document.getElementById('regionScroll');
  container.innerHTML = '';

  for (const [continent, countries] of Object.entries(REGIONS)) {
    const {
      selectedInGroup,
      allSelected,
      someSelected,
      expanded
    } = deriveContinentState({
      continent,
      countries,
      blockedCountries,
      expandedContinents
    });

    const group = document.createElement('div');
    group.className = 'continent-group';

    // Header
    const header = document.createElement('div');
    header.className = 'continent-header';

    const label = document.createElement('label');
    label.className = 'checkbox-row continent-label';

    const continentCb = document.createElement('input');
    continentCb.type = 'checkbox';
    continentCb.checked = allSelected;
    if (someSelected) continentCb.indeterminate = true;

    const cbSpan = document.createElement('span');
    cbSpan.className = 'cb' + (someSelected ? ' indeterminate' : '');

    const nameSpan = document.createElement('span');
    nameSpan.className = 'continent-name';
    nameSpan.textContent = continent;

    const countSpan = document.createElement('span');
    countSpan.className = 'continent-count';
    countSpan.textContent = `${selectedInGroup.length}/${countries.length}`;

    label.append(continentCb, cbSpan, nameSpan, countSpan);

    const expandBtn = document.createElement('button');
    expandBtn.className = 'expand-btn';
    expandBtn.textContent = expanded ? '▴' : '▾';

    header.append(label, expandBtn);
    group.appendChild(header);

    // Country list
    const list = document.createElement('div');
    list.className = 'country-list' + (expanded ? ' expanded' : '');

    for (const country of countries) {
      const checked = blockedCountries.includes(country);
      const item = document.createElement('label');
      item.className = 'region-item' + (checked ? ' selected' : '');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = checked;
      cb.dataset.region = country;
      const cbS = document.createElement('span');
      cbS.className = 'cb';
      const nameS = document.createElement('span');
      nameS.className = 'region-name';
      nameS.textContent = country;
      item.append(cb, cbS, nameS);
      list.appendChild(item);

      cb.addEventListener('change', () => {
        blockedCountries = setCountrySelected(blockedCountries, country, cb.checked);
        item.classList.toggle('selected', cb.checked);
        save();
        // Update continent state
        const sel = countries.filter(c => blockedCountries.includes(c));
        continentCb.checked = sel.length === countries.length;
        continentCb.indeterminate = sel.length > 0 && sel.length < countries.length;
        cbSpan.className = 'cb' + (continentCb.indeterminate ? ' indeterminate' : '');
        countSpan.textContent = `${sel.length}/${countries.length}`;
      });
    }

    group.appendChild(list);
    container.appendChild(group);

    // Continent checkbox handler
    continentCb.addEventListener('change', () => {
      blockedCountries = setCountriesSelected(blockedCountries, countries, continentCb.checked);
      save();
      renderRegionsTab();
    });

    // Expand/collapse
    expandBtn.addEventListener('click', () => {
      const nextExpanded = !list.classList.contains('expanded');
      expandedContinents = setContinentExpanded(expandedContinents, continent, nextExpanded);
      list.classList.toggle('expanded', nextExpanded);
      expandBtn.textContent = nextExpanded ? '▴' : '▾';
    });
  }

  updateSelectedCount();
}

// ── Render: Search ───────────────────────────────────────────────────────

function renderSearchResults(query) {
  const container = document.getElementById('searchResults');
  if (!query) {
    container.innerHTML = '<div class="empty-state">Type to search countries</div>';
    return;
  }
  const q = query.toLowerCase();
  const matches = ALL_COUNTRIES.filter(c => c.toLowerCase().includes(q));
  if (matches.length === 0) {
    container.innerHTML = '<div class="empty-state">No countries found</div>';
    return;
  }
  container.innerHTML = '';
  for (const country of matches) {
    const checked = blockedCountries.includes(country);
    const item = document.createElement('label');
    item.className = 'region-item' + (checked ? ' selected' : '');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = checked;
    cb.dataset.region = country;
    const cbS = document.createElement('span');
    cbS.className = 'cb';
    const nameS = document.createElement('span');
    nameS.className = 'region-name';
    nameS.textContent = country;
    item.append(cb, cbS, nameS);
    container.appendChild(item);

    cb.addEventListener('change', () => {
      blockedCountries = setCountrySelected(blockedCountries, country, cb.checked);
      item.classList.toggle('selected', cb.checked);
      save();
      renderRegionsTab();
    });
  }
}

// ── Status check ─────────────────────────────────────────────────────────

function checkStatus() {
  const statusEl = document.getElementById('apiStatus');
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs[0];
    if (!tab || (!tab.url?.includes('x.com') && !tab.url?.includes('twitter.com'))) {
      statusEl.textContent = 'Navigate to x.com to start detecting regions';
      statusEl.className = 'api-status visible';
      return;
    }
    chrome.tabs.sendMessage(tab.id, { type: 'getStatus' }, (response) => {
      if (chrome.runtime.lastError || !response) {
        statusEl.textContent = 'Reload x.com to activate';
        statusEl.className = 'api-status visible';
        return;
      }
      if (response.rateLimited) {
        const min = Math.max(0, Math.ceil((response.resetTime - (Date.now() / 1000)) / 60));
        statusEl.textContent = `Rate limited (${min}m remaining) • ${response.cacheSize} cached`;
        statusEl.className = 'api-status visible red';
      } else {
        statusEl.textContent = `${response.cacheSize} accounts cached • ${response.queueLength} in queue`;
        statusEl.className = 'api-status visible green';
      }
    });
  });
}

function updateSelectedCount() {
  document.getElementById('selectedCount').textContent = `${blockedCountries.length} selected`;
}
