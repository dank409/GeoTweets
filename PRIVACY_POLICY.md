# GeoTweets Privacy Policy

**Last updated:** March 26, 2026

## Data Collection

GeoTweets does **not** collect, store, transmit, or sell any personal data to external servers or third parties.

## What the Extension Stores Locally

All data is stored on your device using `chrome.storage.local`:

- **User preferences:** Your selected countries, filter mode, and enabled/disabled state.
- **Location cache:** A mapping of X/Twitter usernames to their platform-assigned country labels, cached locally to reduce redundant lookups.

This data never leaves your browser.

## Network Requests

The extension makes requests **only** to X's own API (`x.com/i/api/graphql`) using your existing authenticated session to look up the "Account based in" label for each account. These requests go directly from your browser to X — no intermediary servers are involved.

No data is sent to any external server, analytics service, or third party.

## Permissions

- **activeTab / host_permissions:** Used to read and modify the X/Twitter timeline DOM to display country badges and apply filters.
- **storage:** Used to save your preferences and location cache locally.
- **tabs:** Used to notify open X/Twitter tabs when you change settings in the popup.

## Third-Party Services

GeoTweets uses **no** third-party services, analytics, tracking, or advertising.

## Changes to This Policy

Any changes will be reflected in this document with an updated date.

## Contact

If you have questions about this privacy policy, open an issue at the extension's GitHub repository.
