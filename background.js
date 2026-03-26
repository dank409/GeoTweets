// GeoTweets — Background Service Worker

'use strict';

chrome.runtime.onInstalled.addListener(() => {
  chrome.action.setBadgeBackgroundColor({ color: '#1d9bf0' });
  chrome.action.setBadgeText({ text: '' });
});

chrome.action.setBadgeBackgroundColor({ color: '#1d9bf0' });

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'updateFilteredCount') {
    const text = message.count > 0 ? String(message.count) : '';
    if (sender.tab) {
      chrome.action.setBadgeText({ text, tabId: sender.tab.id });
    }
  }
});
