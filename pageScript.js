// GeoTweets — Page Script (injected into page context)
// Captures auth headers from X's own requests, then makes AboutAccountQuery
// calls to resolve account regions. Modeled on the working pattern from
// twitter-account-location-in-username.

(function () {
  'use strict';

  let twitterHeaders = null;
  let headersReady = false;
  let activeQueryId = 'XRqGa7EeokUU5kppkh13EA'; // Known default

  // --- Sniff the live query ID from any AboutAccountQuery URL passing through ---

  function sniffQueryId(url) {
    if (typeof url !== 'string') return;
    const match = url.match(/\/graphql\/([a-zA-Z0-9_-]+)\/AboutAccountQuery/);
    if (match && match[1]) activeQueryId = match[1];
  }

  function captureHeaders(headers) {
    if (!headers) return;
    const headerObj = {};

    if (headers instanceof Headers) {
      headers.forEach((val, key) => headerObj[key] = val);
    } else if (typeof headers === 'object') {
      Object.assign(headerObj, headers);
    }

    twitterHeaders = headerObj;
    headersReady = true;
  }

  function sendToContent(type, payload) {
    window.postMessage({ target: 'geotweets_content', type, ...payload }, '*');
  }

  // --- Intercept fetch ---

  const originalFetch = window.fetch;
  window.fetch = function (...args) {
    const [url, options] = args;
    sniffQueryId(url);
    if (typeof url === 'string' && url.includes('/i/api/graphql') && options?.headers) {
      captureHeaders(options.headers);
    }
    return originalFetch.apply(this, args);
  };

  // --- Intercept XHR ---

  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  const origSetHeader = XMLHttpRequest.prototype.setRequestHeader;

  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this._gtUrl = url;
    sniffQueryId(url);
    return origOpen.apply(this, [method, url, ...rest]);
  };

  XMLHttpRequest.prototype.setRequestHeader = function (header, value) {
    if (!this._gtHeaders) this._gtHeaders = {};
    this._gtHeaders[header] = value;
    return origSetHeader.apply(this, [header, value]);
  };

  XMLHttpRequest.prototype.send = function (...args) {
    if (this._gtUrl?.includes('/i/api/graphql') && this._gtHeaders) {
      captureHeaders(this._gtHeaders);
    }
    return origSend.apply(this, args);
  };

  // --- Fallback: build headers from cookie + known bearer token ---

  setTimeout(() => {
    if (headersReady) return;

    const getCookie = (name) => {
      const match = document.cookie.match(new RegExp('(^| )' + name + '=([^;]+)'));
      return match ? match[2] : null;
    };

    const csrfToken = getCookie('ct0');
    if (csrfToken) {
      twitterHeaders = {
        'authorization': 'Bearer AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA',
        'x-csrf-token': csrfToken,
        'x-twitter-active-user': 'yes',
        'x-twitter-auth-type': 'OAuth2Session',
        'x-twitter-client-language': 'en',
        'Accept': 'application/json',
        'Content-Type': 'application/json'
      };
      headersReady = true;
    }
  }, 3000);

  // --- Handle lookup requests from content script ---

  window.addEventListener('message', async (event) => {
    if (event.source !== window || event.data?.target !== 'geotweets_page') return;

    if (event.data.type === 'fetchLocation') {
      const { screenName, requestId } = event.data;

      // Wait for headers to be ready
      let attempts = 0;
      while (!headersReady && attempts < 30) {
        await new Promise(r => setTimeout(r, 100));
        attempts++;
      }

      try {
        const variables = encodeURIComponent(JSON.stringify({ screenName }));
        const baseUrl = window.location.origin;
        const url = `${baseUrl}/i/api/graphql/${activeQueryId}/AboutAccountQuery?variables=${variables}`;

        const response = await originalFetch(url, {
          method: 'GET',
          credentials: 'include',
          headers: twitterHeaders || { 'Accept': 'application/json' },
          referrerPolicy: 'origin-when-cross-origin'
        });

        if (response.ok) {
          const data = await response.json();
          const location = data?.data?.user_result_by_screen_name?.result?.about_profile?.account_based_in || null;
          sendToContent('locationResponse', { screenName, location, requestId });
        } else {
          if (response.status === 429) {
            const reset = response.headers.get('x-rate-limit-reset');
            if (reset) {
              sendToContent('rateLimitInfo', {
                resetTime: parseInt(reset),
                waitTime: Math.max(0, (parseInt(reset) * 1000) - Date.now())
              });
            }
          }
          sendToContent('locationResponse', {
            screenName,
            location: null,
            requestId,
            isRateLimited: response.status === 429
          });
        }
      } catch (error) {
        sendToContent('locationResponse', { screenName, location: null, requestId });
      }
    }
  });
})();
