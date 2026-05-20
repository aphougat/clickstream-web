'use strict';

Object.defineProperty(exports, '__esModule', { value: true });

/**
 * SurveyAnalytica Clickstream Web SDK
 * Captures behavioral events and sends them to the SA workflow engine.
 * @version 1.0.0
 */

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

function generateUUID() {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  // Fallback for environments without crypto.randomUUID
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function now() {
  return new Date().toISOString();
}

function getDeviceInfo() {
  if (typeof navigator === "undefined") {
    return { platform: "web", browser: "unknown", os: "unknown" };
  }
  const ua = navigator.userAgent || "";
  let browser = "unknown";
  if (ua.indexOf("Firefox") !== -1) browser = "Firefox";
  else if (ua.indexOf("Edg") !== -1) browser = "Edge";
  else if (ua.indexOf("Chrome") !== -1) browser = "Chrome";
  else if (ua.indexOf("Safari") !== -1) browser = "Safari";
  else if (ua.indexOf("MSIE") !== -1 || ua.indexOf("Trident") !== -1)
    browser = "IE";

  const platform =
    typeof navigator.platform !== "undefined" ? navigator.platform : "web";

  return {
    platform: "web",
    browser,
    os: platform,
  };
}

// ---------------------------------------------------------------------------
// Storage helpers (localStorage + cookie)
// ---------------------------------------------------------------------------

const STORAGE_KEY = "sa_id";

function parseCookies() {
  if (typeof document === "undefined") return {};
  const cookies = {};
  const raw = document.cookie || "";
  raw.split(";").forEach(function (part) {
    const idx = part.indexOf("=");
    if (idx === -1) return;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    cookies[key] = decodeURIComponent(val);
  });
  return cookies;
}

function setCookie(name, value, maxAgeSecs, domain) {
  if (typeof document === "undefined") return;
  let cookie =
    encodeURIComponent(name) +
    "=" +
    encodeURIComponent(value) +
    "; max-age=" +
    maxAgeSecs +
    "; path=/; SameSite=Lax";
  if (domain) {
    cookie += "; domain=" + domain;
  }
  document.cookie = cookie;
}

function getCookieValue(name) {
  return parseCookies()[name] || null;
}

function storeId(id, rootDomain) {
  // localStorage
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY, id);
    }
  } catch (_) {
    // Ignore storage errors (private browsing, quota exceeded)
  }
  // Cookie — 1 year = 365 * 24 * 60 * 60
  const domain = rootDomain ? "." + rootDomain : undefined;
  setCookie(STORAGE_KEY, id, 365 * 24 * 60 * 60, domain);
}

function getStoredId() {
  // Check localStorage first
  try {
    if (typeof localStorage !== "undefined") {
      const val = localStorage.getItem(STORAGE_KEY);
      if (val) return val;
    }
  } catch (_) {
    // fall through to cookie
  }
  // Fall back to cookie
  return getCookieValue(STORAGE_KEY) || null;
}

// ---------------------------------------------------------------------------
// Core SDK implementation
// ---------------------------------------------------------------------------

const MAX_BATCH_SIZE = 20;
const FLUSH_DEBOUNCE_MS = 500;
const MAX_RETRY_ATTEMPTS = 3;

function createClient() {
  // --- State ---
  let _workflowId = null;
  let _apiKey = null;
  let _saEndpoint = null;
  let _rootDomain = null;
  let _contactId = null;
  let _sessionId = null;
  let _consentGiven = true;
  let _queue = [];
  let _flushTimer = null;
  let _initialized = false;
  let _device = null;

  // --- URL helpers ---
  function _getEndpointUrl() {
    const base = _saEndpoint.replace(/\/+$/, "");
    return base + "/api/v1/clickstream/" + _workflowId;
  }

  // --- Identity ---
  function _resolveContactId() {
    return getStoredId() || generateUUID();
  }

  // --- Retry fetch ---
  function _fetchWithRetry(url, body, attempt, keepalive) {
    attempt = attempt || 1;
    const options = {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        code: _apiKey,
      },
      body: JSON.stringify(body),
    };
    if (keepalive) {
      options.keepalive = true;
    }
    return fetch(url, options)
      .then(function (res) {
        if (!res.ok) {
          throw new Error("HTTP " + res.status);
        }
        return res;
      })
      .catch(function (err) {
        if (attempt >= MAX_RETRY_ATTEMPTS) {
          // Silently drop after max retries
          return null;
        }
        const delay = Math.pow(2, attempt - 1) * 1000; // 1s, 2s, 4s
        return new Promise(function (resolve) {
          setTimeout(function () {
            resolve(_fetchWithRetry(url, body, attempt + 1, keepalive));
          }, delay);
        });
      });
  }

  // --- Flush ---
  function _flush(keepalive) {
    if (_flushTimer) {
      clearTimeout(_flushTimer);
      _flushTimer = null;
    }
    if (_queue.length === 0) return;

    const batch = _queue.slice();
    _queue = [];

    _fetchWithRetry(_getEndpointUrl(), { batch: batch }, 1, keepalive === true);
  }

  function _scheduleFlush() {
    if (_flushTimer) clearTimeout(_flushTimer);
    _flushTimer = setTimeout(function () {
      _flush(false);
    }, FLUSH_DEBOUNCE_MS);
  }

  // --- Enqueue ---
  function _enqueue(event) {
    if (!_initialized || !_consentGiven) return;
    _queue.push(event);
    if (_queue.length >= MAX_BATCH_SIZE) {
      _flush(false);
    } else {
      _scheduleFlush();
    }
  }

  // --- Build event ---
  function _buildEvent(eventName, properties) {
    return {
      type: "event",
      contactId: _contactId,
      sessionId: _sessionId,
      event: eventName,
      properties: properties || {},
      device: _device,
      ts: now(),
    };
  }

  // --- uid_transition (direct POST, not batched) ---
  function _emitUidTransition(oldId, newId) {
    const payload = {
      type: "uid_transition",
      oldId: oldId,
      newId: newId,
      sessionId: _sessionId,
      ts: now(),
    };
    // Direct POST — not batched, no retry needed here (best-effort)
    _fetchWithRetry(_getEndpointUrl(), { batch: [payload] }, 1, false);
  }

  // --- Auto page tracking ---
  function _setupAutoPage() {
    if (typeof window === "undefined" || typeof history === "undefined") return;

    // Patch pushState
    const originalPushState = history.pushState;
    history.pushState = function () {
      originalPushState.apply(history, arguments);
      page();
    };

    // Listen to popstate
    window.addEventListener("popstate", function () {
      page();
    });
  }

  // --- Page properties helper ---
  function _currentPageProperties() {
    if (typeof window === "undefined" || typeof document === "undefined") {
      return {};
    }
    return {
      page: window.location.pathname,
      url: window.location.href,
      referrer: document.referrer || "",
      title: document.title || "",
    };
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  function init(workflowId, apiKey, options) {
    if (!workflowId || !apiKey) {
      console.error("[SAClickstream] workflowId and apiKey are required.");
      return;
    }
    if (!options || !options.saEndpoint) {
      console.error("[SAClickstream] options.saEndpoint is required.");
      return;
    }

    _workflowId = workflowId;
    _apiKey = apiKey;
    _saEndpoint = options.saEndpoint;
    _rootDomain = options.rootDomain || null;
    _sessionId = generateUUID();
    _device = getDeviceInfo();

    // --- Handle ?sa_cid= uid_transition ---
    let cid = null;
    if (
      typeof window !== "undefined" &&
      window.location &&
      window.location.search
    ) {
      const params = new URLSearchParams(window.location.search);
      cid = params.get("sa_cid") || null;
    }

    const storedId = _resolveContactId();

    if (cid && cid !== storedId) {
      // Emit uid_transition immediately (direct POST)
      _initialized = true; // temporarily enable so _fetchWithRetry has endpoint info
      _emitUidTransition(storedId, cid);
      _contactId = cid;
    } else {
      _contactId = storedId;
    }

    storeId(_contactId, _rootDomain);
    _initialized = true;

    // Auto page view
    if (options.autoPage !== false) {
      _setupAutoPage();
      page();
    }
  }

  function track(eventName, properties) {
    if (!_initialized) {
      console.warn("[SAClickstream] Call init() before track().");
      return;
    }
    if (!_consentGiven) return;
    _enqueue(_buildEvent(eventName, properties || {}));
  }

  function page(properties) {
    if (!_initialized) {
      console.warn("[SAClickstream] Call init() before page().");
      return;
    }
    if (!_consentGiven) return;
    const pageProps = Object.assign(_currentPageProperties(), properties || {});
    _enqueue(_buildEvent("page_view", pageProps));
  }

  function identify(contactId) {
    if (!_initialized) {
      console.warn("[SAClickstream] Call init() before identify().");
      return;
    }
    if (!_consentGiven) return;
    if (!contactId) {
      console.warn("[SAClickstream] identify() requires a contactId.");
      return;
    }

    const oldId = _contactId;
    _contactId = contactId;
    storeId(_contactId, _rootDomain);

    // Emit uid_transition
    if (oldId !== contactId) {
      _emitUidTransition(oldId, contactId);
    }

    // Flush any queued events with old id
    _flush(false);
  }

  function setConsent(given) {
    if (given === false) {
      // Emit consent_rejected event
      const evt = {
        type: "event",
        contactId: _contactId,
        sessionId: _sessionId,
        event: "consent_rejected",
        properties: {},
        device: _device,
        ts: now(),
      };
      if (_initialized) {
        _queue.push(evt);
        _flush(true); // keepalive since user may be navigating away
      }
      _consentGiven = false;
    } else {
      _consentGiven = true;
    }
  }

  return {
    init,
    track,
    page,
    identify,
    setConsent,
  };
}

// ---------------------------------------------------------------------------
// Singleton export
// ---------------------------------------------------------------------------

const SAClickstream = createClient();

exports.SAClickstream = SAClickstream;
exports.default = SAClickstream;
//# sourceMappingURL=index.cjs.js.map
