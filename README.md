# GeoTweets — Chrome Extension

Filter tweets on X (x.com) by the geographic region of the posting account.

## How It Works

GeoTweets uses X's **AboutAccountQuery** GraphQL endpoint — the same API that powers the "Account based in [Country]" label on profile pages. This is the platform-assigned region based on signup/login IP patterns, **not** the user-editable bio location.

### Detection Flow

1. **Auth capture**: A page-context script intercepts X's outgoing fetch/XHR headers to grab auth tokens. Falls back to reading the `ct0` cookie + a known public Bearer token.
2. **Query ID sniffing**: Watches for `AboutAccountQuery` URLs to learn the current GraphQL query ID (X rotates these).
3. **Region lookup**: For each user entering the viewport, a rate-limited (1.5s apart) `AboutAccountQuery` request is made.
4. **Caching**: Results cached 30 days (14 days for no-region results) in `chrome.storage.local`.
5. **Filtering**: Matching tweets are blurred behind a "Blocked Region" overlay with click-to-reveal.

## Features

- **Block mode**: Blur tweets from selected countries behind an overlay
- **Allow mode**: Show only tweets from selected countries
- **Click-to-reveal**: Blocked tweets aren't removed — click the overlay to temporarily reveal them
- **Continent grouping**: Select entire continents or individual countries with one click
- **Select All / Deselect All**: Bulk select without expanding every continent
- **Search tab**: Find any country quickly from the full list
- **Unknown handling**: Optionally hide accounts with no detected region
- **Region badges**: Inline country label next to usernames on the timeline
- **Profile indicator**: Shows detected region on profile pages
- **Badge count**: Extension icon shows filtered tweet count per tab
- **Rate limit awareness**: Pauses lookups when rate limited, resumes automatically
- **Status indicator**: Popup shows API status, cache size, and queue length
- **Dark theme UI**: Matches X's aesthetic

## Limitations

- **Rate limiting**: X allows ~180 AboutAccountQuery calls per 15-minute window. Fresh installs take time to build the cache; subsequent visits are instant from cache.
- **Query ID rotation**: X periodically changes GraphQL query IDs. The extension sniffs the current ID from live requests, with a known fallback.
- **Not all accounts have region data**: Some accounts don't have a platform-assigned region — these can optionally be hidden via the "Hide unknown" toggle.
- **X can break this anytime**: Internal API changes could break detection without warning.

## Installation (Developer Mode)

1. Clone or download this repository
2. Open Chrome → `chrome://extensions/` → enable **Developer mode**
3. Click **Load unpacked** → select the `geoblocker` folder
4. Navigate to x.com — the extension activates automatically

## Usage

1. Click the GeoTweets icon in the toolbar
2. Toggle on/off with the main switch
3. Pick **Block Selected** or **Allow Only Selected**
4. Expand continent groups and check countries, or use the Search tab
5. Use **Select All / Deselect All** for bulk selection
6. Blocked tweets appear blurred with a "Blocked Region" overlay — click to reveal
7. Badge count on the icon shows filtered tweets on the current tab

## Privacy

GeoTweets does not collect, transmit, or sell any user data. All data stays local. See [Privacy Policy](PRIVACY_POLICY.md).
