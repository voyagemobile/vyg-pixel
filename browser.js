(function (root) {
  "use strict";

  var MAX_PARAM_LENGTH = 512;
  var DEFAULT_STORAGE_NAME = "vyg_pixel_attr_v1";
  var DEFAULT_ANON_STORAGE_NAME = "vyg_pixel_aid_v1";

  var UTM_KEYS = [
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_term",
    "utm_content",
  ];

  var AD_CLICK_ID_KEYS = [
    "fbclid",
    "gclid",
    "wbraid",
    "gbraid",
    "ttclid",
    "msclkid",
  ];

  var TRACKED_QUERY_KEYS = new Set(UTM_KEYS.concat(AD_CLICK_ID_KEYS));

  var GATED_AD_IDENTIFIER_KEYS = new Set([
    "fbclid",
    "gclid",
    "wbraid",
    "gbraid",
    "ttclid",
    "msclkid",
    "_fbp",
    "_fbc",
    "fbp",
    "fbc",
  ]);

  var AI_REFERRAL_RULES = [
    {
      assistant: "chatgpt",
      provider: "openai",
      label: "ChatGPT",
      hosts: ["chatgpt.com", "chat.openai.com", "chatgpt.openai.com", "searchgpt.com"],
      utmSources: ["chatgpt", "chatgpt.com", "chat.openai.com", "chatgpt.openai.com", "searchgpt", "openai"],
    },
    {
      assistant: "claude",
      provider: "anthropic",
      label: "Claude",
      hosts: ["claude.ai", "claude.com"],
      utmSources: ["claude", "claude.ai", "claude.com", "anthropic"],
    },
    {
      assistant: "perplexity",
      provider: "perplexity",
      label: "Perplexity",
      hosts: ["perplexity.ai", "labs.perplexity.ai"],
      utmSources: ["perplexity", "perplexity.ai"],
    },
    {
      assistant: "gemini",
      provider: "google",
      label: "Gemini",
      hosts: ["gemini.google.com", "bard.google.com", "aistudio.google.com"],
      utmSources: ["gemini", "gemini.google.com", "bard", "bard.google.com", "google_gemini", "google-gemini"],
    },
    {
      assistant: "copilot",
      provider: "microsoft",
      label: "Copilot",
      hosts: ["copilot.microsoft.com", "copilot.cloud.microsoft", "edgeservices.bing.com"],
      utmSources: ["copilot", "copilot.microsoft.com", "microsoft_copilot", "microsoft-copilot", "bing_copilot", "bing-copilot"],
    },
    {
      assistant: "grok",
      provider: "xai",
      label: "Grok",
      hosts: ["grok.com", "grok.x.ai", "x.ai"],
      utmSources: ["grok", "grok.com", "grok.x.ai", "xai", "x.ai"],
    },
  ];

  function isPlainObject(value) {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
  }

  function cleanStringValue(value) {
    if (typeof value !== "string") {
      return "";
    }
    var trimmed = value.trim();
    if (trimmed.length === 0 || trimmed.length > MAX_PARAM_LENGTH) {
      return "";
    }
    return trimmed;
  }

  function extractHostname(rawUrl) {
    if (typeof rawUrl !== "string") {
      return "";
    }
    var trimmed = rawUrl.trim();
    if (!trimmed) {
      return "";
    }
    try {
      var candidate = /^https?:\/\//i.test(trimmed) ? trimmed : "https://" + trimmed;
      var parsed = new URL(candidate);
      return parsed.hostname.toLowerCase().replace(/^www\./, "");
    } catch (_err) {
      return "";
    }
  }

  function extractPathname(rawUrl) {
    if (typeof rawUrl !== "string") {
      return "";
    }
    var trimmed = rawUrl.trim();
    if (!trimmed) {
      return "";
    }
    try {
      if (/^https?:\/\//i.test(trimmed)) {
        return new URL(trimmed).pathname || "/";
      }
      var withoutHash = trimmed.split("#")[0];
      var pathPart = withoutHash.split("?")[0];
      return pathPart || "/";
    } catch (_err) {
      return "";
    }
  }

  function hostMatchesRule(hostname, ruleHost) {
    return hostname === ruleHost || hostname.endsWith("." + ruleHost);
  }

  function normalizeUtmSourceToken(rawSource) {
    if (typeof rawSource !== "string") {
      return "";
    }
    var lowered = rawSource.trim().toLowerCase();
    if (!lowered) {
      return "";
    }
    var stripped = lowered
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .split(/[/?#]/)[0];
    return stripped || lowered;
  }

  function randomHex24() {
    try {
      var webCrypto = root && root.crypto ? root.crypto : undefined;
      if (webCrypto && typeof webCrypto.randomUUID === "function") {
        return webCrypto.randomUUID().replace(/-/g, "").slice(0, 24).toLowerCase();
      }
      if (webCrypto && typeof webCrypto.getRandomValues === "function") {
        var bytes = new Uint8Array(12);
        webCrypto.getRandomValues(bytes);
        var hex = "";
        for (var i = 0; i < bytes.length; i += 1) {
          hex += bytes[i].toString(16).padStart(2, "0");
        }
        return hex;
      }
    } catch (_err) {
      // Fall back to pseudo-random hex generation if Web Crypto is unavailable.
    }

    var fallback = "";
    while (fallback.length < 24) {
      fallback += Math.floor(Math.random() * 0xffffffff)
        .toString(16)
        .padStart(8, "0");
    }
    return fallback.slice(0, 24);
  }

  function resolveIsoNow(nowImpl) {
    try {
      var raw = typeof nowImpl === "function" ? nowImpl() : Date.now();
      var date = raw instanceof Date ? raw : new Date(raw);
      if (!Number.isNaN(date.getTime())) {
        return date.toISOString();
      }
    } catch (_err) {
      // Fall through to current clock.
    }
    return new Date().toISOString();
  }

  function extractSearchParams(urlOrSearch) {
    if (!urlOrSearch) {
      return new URLSearchParams();
    }
    if (urlOrSearch instanceof URLSearchParams) {
      return urlOrSearch;
    }
    if (typeof URL !== "undefined" && urlOrSearch instanceof URL) {
      return urlOrSearch.searchParams;
    }
    if (typeof urlOrSearch !== "string") {
      return new URLSearchParams();
    }

    var trimmed = urlOrSearch.trim();
    if (!trimmed) {
      return new URLSearchParams();
    }

    if (/^https?:\/\//i.test(trimmed)) {
      try {
        return new URL(trimmed).searchParams;
      } catch (_err) {
        var qIdx = trimmed.indexOf("?");
        return qIdx >= 0
          ? new URLSearchParams(trimmed.slice(qIdx + 1).split("#")[0])
          : new URLSearchParams();
      }
    }

    var qIndex = trimmed.indexOf("?");
    if (qIndex >= 0) {
      return new URLSearchParams(trimmed.slice(qIndex + 1).split("#")[0]);
    }
    if (trimmed.indexOf("=") >= 0) {
      return new URLSearchParams(trimmed.split("#")[0]);
    }
    return new URLSearchParams();
  }

  function isConsentDeclined(cookieConsent, consentState) {
    if (cookieConsent === false) {
      return true;
    }
    if (typeof cookieConsent === "string") {
      var normalized = cookieConsent.trim().toLowerCase();
      if (
        normalized === "denied" ||
        normalized === "declined" ||
        normalized === "rejected" ||
        normalized === "false"
      ) {
        return true;
      }
    }

    if (typeof consentState === "string") {
      var normState = consentState.trim().toLowerCase();
      if (normState === "denied" || normState === "declined" || normState === "rejected") {
        return true;
      }
    }

    if (isPlainObject(consentState)) {
      if (
        consentState.ads === false ||
        consentState.marketing === false ||
        consentState.cookieConsent === false
      ) {
        return true;
      }
      var fields = ["ad_storage", "ads", "marketing", "cookieConsent"];
      for (var i = 0; i < fields.length; i += 1) {
        var field = fields[i];
        if (typeof consentState[field] === "string") {
          var val = consentState[field].trim().toLowerCase();
          if (val === "denied" || val === "declined" || val === "rejected" || val === "false") {
            return true;
          }
        }
      }
    }

    return false;
  }

  function readMetaCookies(cookiesInput) {
    var out = {};
    if (!cookiesInput) {
      return out;
    }

    if (isPlainObject(cookiesInput)) {
      var fbp = cleanStringValue(cookiesInput._fbp);
      var fbc = cleanStringValue(cookiesInput._fbc);
      if (fbp) {
        out._fbp = fbp;
      }
      if (fbc) {
        out._fbc = fbc;
      }
      return out;
    }

    if (typeof cookiesInput !== "string") {
      return out;
    }

    var pairs = cookiesInput.split(";");
    for (var i = 0; i < pairs.length; i += 1) {
      var pair = pairs[i];
      var eqIndex = pair.indexOf("=");
      if (eqIndex <= 0) {
        continue;
      }
      var name = pair.slice(0, eqIndex).trim();
      if (name !== "_fbp" && name !== "_fbc") {
        continue;
      }
      var rawVal = pair.slice(eqIndex + 1).trim();
      try {
        rawVal = decodeURIComponent(rawVal);
      } catch (_err) {
        // Keep raw cookie value if percent-decoding fails.
      }
      var cleaned = cleanStringValue(rawVal);
      if (cleaned) {
        out[name] = cleaned;
      }
    }
    return out;
  }

  function isExternalReferrer(referrer, pageUrl) {
    var refHost = extractHostname(referrer);
    if (!refHost) {
      return false;
    }
    var pageHost = extractHostname(pageUrl);
    if (pageHost && refHost === pageHost) {
      return false;
    }
    return true;
  }

  function normalizeTouchRecord(raw, timestampIso) {
    if (!isPlainObject(raw)) {
      return null;
    }

    var touch = {};
    var copyKeys = UTM_KEYS.concat(AD_CLICK_ID_KEYS, [
      "_fbp",
      "_fbc",
      "landing_page",
      "page_url",
      "referrer",
    ]);

    for (var i = 0; i < copyKeys.length; i += 1) {
      var key = copyKeys[i];
      var cleaned = cleanStringValue(raw[key]);
      if (cleaned) {
        touch[key] = cleaned;
      }
    }

    if (touch.page_url && !touch.landing_page) {
      touch.landing_page = touch.page_url;
    }

    var aiReferral = null;
    if (isPlainObject(raw.ai_referral) && typeof raw.ai_referral.assistant === "string") {
      aiReferral = Object.assign({}, raw.ai_referral);
    } else {
      aiReferral = detectAiReferral({
        referrer: typeof touch.referrer === "string" ? touch.referrer : "",
        utmSource: typeof touch.utm_source === "string" ? touch.utm_source : "",
      });
    }

    if (aiReferral) {
      touch.ai_referral = aiReferral;
      touch.ai_assistant = aiReferral.assistant;
    } else if (typeof raw.ai_assistant === "string" && raw.ai_assistant.trim().length > 0) {
      touch.ai_assistant = raw.ai_assistant.trim().toLowerCase();
    }

    if (Object.keys(touch).length === 0) {
      return null;
    }

    touch.captured_at = cleanStringValue(raw.captured_at) || timestampIso;
    return touch;
  }

  function hasAttributionSignal(touch) {
    if (!isPlainObject(touch)) {
      return false;
    }
    for (var i = 0; i < UTM_KEYS.length; i += 1) {
      if (typeof touch[UTM_KEYS[i]] === "string" && touch[UTM_KEYS[i]].length > 0) {
        return true;
      }
    }
    for (var j = 0; j < AD_CLICK_ID_KEYS.length; j += 1) {
      if (typeof touch[AD_CLICK_ID_KEYS[j]] === "string" && touch[AD_CLICK_ID_KEYS[j]].length > 0) {
        return true;
      }
    }
    if (touch.ai_referral || (typeof touch.ai_assistant === "string" && touch.ai_assistant.length > 0)) {
      return true;
    }
    if (
      typeof touch.referrer === "string" &&
      touch.referrer.length > 0 &&
      isExternalReferrer(touch.referrer, String(touch.landing_page || touch.page_url || ""))
    ) {
      return true;
    }
    return false;
  }

  function isGpcSignaled(navigatorObj) {
    var nav = navigatorObj;
    if (nav === undefined) {
      nav = root ? root.navigator : undefined;
    }
    if (!nav || typeof nav !== "object") {
      return false;
    }
    try {
      var val = nav.globalPrivacyControl;
      return val === true || val === "1" || val === 1;
    } catch (_err) {
      return false;
    }
  }

  function detectAiReferral(input) {
    var opts = input === undefined ? {} : input;
    if (!isPlainObject(opts)) {
      return null;
    }

    var referrerHost = extractHostname(opts.referrer || "");
    if (referrerHost) {
      for (var i = 0; i < AI_REFERRAL_RULES.length; i += 1) {
        var rule = AI_REFERRAL_RULES[i];
        if (rule.hosts.some(function (host) { return hostMatchesRule(referrerHost, host); })) {
          return {
            assistant: rule.assistant,
            provider: rule.provider,
            label: rule.label,
            matchedBy: "referrer",
            matchedValue: referrerHost,
          };
        }
      }
    }

    var rawUtmSource = opts.utmSource !== undefined ? opts.utmSource : opts.utm_source || "";
    var utmToken = normalizeUtmSourceToken(rawUtmSource);
    if (utmToken) {
      for (var j = 0; j < AI_REFERRAL_RULES.length; j += 1) {
        var utmRule = AI_REFERRAL_RULES[j];
        if (
          utmRule.utmSources.indexOf(utmToken) >= 0 ||
          utmRule.hosts.some(function (host) { return hostMatchesRule(utmToken, host); })
        ) {
          return {
            assistant: utmRule.assistant,
            provider: utmRule.provider,
            label: utmRule.label,
            matchedBy: "utm_source",
            matchedValue: utmToken,
          };
        }
      }
    }

    return null;
  }

  function parseAttributionParams(urlOrSearch, options) {
    var searchParams = extractSearchParams(urlOrSearch);
    var parsed = {};

    searchParams.forEach(function (rawValue, rawKey) {
      var key = String(rawKey).trim().toLowerCase();
      if (!TRACKED_QUERY_KEYS.has(key)) {
        return;
      }
      var cleaned = cleanStringValue(rawValue);
      if (cleaned) {
        parsed[key] = cleaned;
      }
    });

    var referrer = isPlainObject(options) ? options.referrer : undefined;
    var aiReferral = detectAiReferral({
      referrer: referrer,
      utmSource: typeof parsed.utm_source === "string" ? parsed.utm_source : undefined,
    });

    parsed.ai_referral = aiReferral;
    parsed.ai_assistant = aiReferral ? aiReferral.assistant : null;

    return parsed;
  }

  function gateAdIdentifiers(params, options) {
    if (!isPlainObject(params)) {
      return {};
    }

    var opts = isPlainObject(options) ? options : {};
    var stripAdIds =
      Boolean(opts.gpc) || isConsentDeclined(opts.cookieConsent, opts.consentState);

    var result = {};
    var entries = Object.entries(params);
    for (var i = 0; i < entries.length; i += 1) {
      var key = entries[i][0];
      var value = entries[i][1];
      if (stripAdIds && GATED_AD_IDENTIFIER_KEYS.has(key.toLowerCase())) {
        continue;
      }
      if (isPlainObject(value)) {
        result[key] = Object.assign({}, value);
      } else {
        result[key] = value;
      }
    }

    return result;
  }

  function newMetaEventId(prefix) {
    var base = prefix === undefined || prefix === null ? "vyg" : String(prefix);
    var cleanPrefix =
      base
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, "_")
        .replace(/^[_-]+|[_-]+$/g, "")
        .slice(0, 24) || "vyg";
    return cleanPrefix + "_" + randomHex24();
  }

  function classifyFirstTouchLastTouch(existing, incoming, options) {
    var nowIso = resolveIsoNow(isPlainObject(options) ? options.nowImpl : undefined);

    var prevFirst =
      isPlainObject(existing) && isPlainObject(existing.first_touch)
        ? Object.assign({}, existing.first_touch)
        : null;
    var prevLast =
      isPlainObject(existing) && isPlainObject(existing.last_touch)
        ? Object.assign({}, existing.last_touch)
        : null;
    var prevUpdatedAt =
      isPlainObject(existing) && typeof existing.updated_at === "string"
        ? existing.updated_at
        : null;

    var normalizedIncoming = normalizeTouchRecord(incoming, nowIso);
    if (!normalizedIncoming) {
      return {
        first_touch: prevFirst,
        last_touch: prevLast,
        updated_at: prevUpdatedAt,
      };
    }

    var incomingHasSignal = hasAttributionSignal(normalizedIncoming);
    var incomingHasPage = Boolean(normalizedIncoming.landing_page || normalizedIncoming.page_url);

    if (!prevFirst) {
      if (incomingHasSignal || incomingHasPage) {
        return {
          first_touch: Object.assign({}, normalizedIncoming),
          last_touch: Object.assign({}, normalizedIncoming),
          updated_at: nowIso,
        };
      }
      return {
        first_touch: null,
        last_touch: null,
        updated_at: prevUpdatedAt,
      };
    }

    if (incomingHasSignal) {
      return {
        first_touch: prevFirst,
        last_touch: Object.assign({}, normalizedIncoming),
        updated_at: nowIso,
      };
    }

    return {
      first_touch: prevFirst,
      last_touch: prevLast || Object.assign({}, prevFirst),
      updated_at: prevUpdatedAt || nowIso,
    };
  }

  function createVygPixel(config) {
    var cfg = isPlainObject(config) ? config : {};
    var endpoint = typeof cfg.endpoint === "string" ? cfg.endpoint.trim() : "";
    var brandId = typeof cfg.brandId === "string" ? cfg.brandId.trim() : "";
    var siteKey = typeof cfg.siteKey === "string" ? cfg.siteKey.trim() : "";
    var storageKey =
      typeof cfg.storageKey === "string" && cfg.storageKey.trim().length > 0
        ? cfg.storageKey.trim()
        : DEFAULT_STORAGE_NAME;
    var anonymousIdKey =
      typeof cfg.anonymousIdKey === "string" && cfg.anonymousIdKey.trim().length > 0
        ? cfg.anonymousIdKey.trim()
        : DEFAULT_ANON_STORAGE_NAME;
    var respectGpc = cfg.respectGpc !== false;
    var nowImpl = typeof cfg.nowImpl === "function" ? cfg.nowImpl : undefined;

    var cookieConsent = cfg.cookieConsent !== undefined ? cfg.cookieConsent : undefined;
    var consentState = cfg.consentState !== undefined ? cfg.consentState : undefined;

    var memoryStore = new Map();

    function getBackingStorage() {
      if (cfg.storage && typeof cfg.storage.getItem === "function" && typeof cfg.storage.setItem === "function") {
        return cfg.storage;
      }
      if (cfg.storage === null) {
        return null;
      }
      try {
        if (root && root.localStorage) {
          return root.localStorage;
        }
      } catch (_err) {
        return null;
      }
      return null;
    }

    function safeStorageGet(key) {
      var store = getBackingStorage();
      if (store) {
        try {
          var val = store.getItem(key);
          if (typeof val === "string") {
            return val;
          }
        } catch (_err) {
          // Fall back to in-memory store.
        }
      }
      return memoryStore.has(key) ? memoryStore.get(key) : null;
    }

    function safeStorageSet(key, value) {
      memoryStore.set(key, value);
      var store = getBackingStorage();
      if (store) {
        try {
          store.setItem(key, value);
        } catch (_err) {
          // Ignore storage quota or private browsing errors.
        }
      }
    }

    function getNavigator() {
      if (cfg.navigatorObj !== undefined) {
        return cfg.navigatorObj;
      }
      return root ? root.navigator : undefined;
    }

    function getLocation() {
      if (cfg.locationObj !== undefined) {
        return cfg.locationObj;
      }
      return root ? root.location : undefined;
    }

    function getDocument() {
      if (cfg.documentObj !== undefined) {
        return cfg.documentObj;
      }
      return root ? root.document : undefined;
    }

    function isGpcEnabled() {
      if (!respectGpc) {
        return false;
      }
      return isGpcSignaled(getNavigator());
    }

    function getPrivacyFlags() {
      var gpc = isGpcEnabled();
      var declined = isConsentDeclined(cookieConsent, consentState);
      return {
        gpc: gpc,
        cookieConsent: cookieConsent,
        consentState: consentState,
        adIdentifiersAllowed: !gpc && !declined,
      };
    }

    function getAnonymousId() {
      var privacy = getPrivacyFlags();
      var existing = safeStorageGet(anonymousIdKey);
      if (existing) {
        return existing;
      }
      var generated = "vyg_aid_" + randomHex24();
      if (privacy.adIdentifiersAllowed) {
        safeStorageSet(anonymousIdKey, generated);
      } else {
        memoryStore.set(anonymousIdKey, generated);
      }
      return generated;
    }

    function gateTouch(touch, privacy) {
      if (!isPlainObject(touch)) {
        return null;
      }
      return gateAdIdentifiers(touch, {
        gpc: privacy.gpc,
        cookieConsent: privacy.cookieConsent,
        consentState: privacy.consentState,
      });
    }

    function readRawAttribution() {
      var raw = safeStorageGet(storageKey);
      if (!raw) {
        return { first_touch: null, last_touch: null, updated_at: null };
      }
      try {
        var parsed = JSON.parse(raw);
        if (isPlainObject(parsed)) {
          return {
            first_touch: isPlainObject(parsed.first_touch) ? parsed.first_touch : null,
            last_touch: isPlainObject(parsed.last_touch) ? parsed.last_touch : null,
            updated_at: typeof parsed.updated_at === "string" ? parsed.updated_at : null,
          };
        }
      } catch (_err) {
        // Ignore corrupt storage values.
      }
      return { first_touch: null, last_touch: null, updated_at: null };
    }

    function writeGatedAttribution(state) {
      var privacy = getPrivacyFlags();
      var gated = {
        first_touch: gateTouch(state.first_touch, privacy),
        last_touch: gateTouch(state.last_touch, privacy),
        updated_at: state.updated_at || null,
      };
      try {
        safeStorageSet(storageKey, JSON.stringify(gated));
      } catch (_err) {
        // Never throw on serialization/storage failure.
      }
      return gated;
    }

    function getAttribution() {
      var privacy = getPrivacyFlags();
      var raw = readRawAttribution();
      return {
        first_touch: gateTouch(raw.first_touch, privacy),
        last_touch: gateTouch(raw.last_touch, privacy),
        updated_at: raw.updated_at,
      };
    }

    function setConsent(next) {
      if (typeof next === "boolean" || typeof next === "string") {
        cookieConsent = next;
      } else if (isPlainObject(next)) {
        if (Object.prototype.hasOwnProperty.call(next, "cookieConsent")) {
          cookieConsent = next.cookieConsent;
        }
        if (Object.prototype.hasOwnProperty.call(next, "consentState")) {
          consentState = next.consentState;
        } else {
          var nextState = isPlainObject(consentState) ? Object.assign({}, consentState) : {};
          var keys = Object.keys(next);
          for (var i = 0; i < keys.length; i += 1) {
            if (keys[i] !== "cookieConsent") {
              nextState[keys[i]] = next[keys[i]];
            }
          }
          if (Object.keys(nextState).length > 0) {
            consentState = nextState;
          }
        }
      }

      var raw = readRawAttribution();
      if (raw.first_touch || raw.last_touch) {
        writeGatedAttribution(raw);
      }

      return getPrivacyFlags();
    }

    function buildEvent(type, properties, options) {
      var eventType = typeof type === "string" ? type.trim() : "";
      var opts = isPlainObject(options) ? options : {};
      var rawProps = isPlainObject(properties) ? properties : {};
      var privacy = getPrivacyFlags();

      var explicitEventId =
        cleanStringValue(opts.eventId) || cleanStringValue(rawProps.event_id);
      var eventId = explicitEventId || newMetaEventId(eventType || "vyg");
      var eventKey = cleanStringValue(opts.eventKey) || eventId;
      var attribution = getAttribution();
      var gatedProps = gateAdIdentifiers(rawProps, {
        gpc: privacy.gpc,
        cookieConsent: privacy.cookieConsent,
        consentState: privacy.consentState,
      });

      var orderedData = {
        event_key: eventKey,
      };

      if (brandId) {
        orderedData.brand_id = brandId;
      }
      if (siteKey) {
        orderedData.site_key = siteKey;
      }

      orderedData.occurred_at = resolveIsoNow(nowImpl);
      orderedData.anonymous_id = getAnonymousId();
      orderedData.privacy = {
        gpc: privacy.gpc,
        ad_identifiers_allowed: privacy.adIdentifiersAllowed,
      };
      orderedData.attribution = {
        first_touch: attribution.first_touch,
        last_touch: attribution.last_touch,
      };

      var propEntries = Object.entries(gatedProps);
      for (var i = 0; i < propEntries.length; i += 1) {
        if (propEntries[i][0] === "event_key") {
          continue;
        }
        orderedData[propEntries[i][0]] = propEntries[i][1];
      }

      return {
        type: eventType,
        event_id: eventId,
        data: orderedData,
      };
    }

    async function dispatch(event) {
      if (!endpoint) {
        return {
          ok: false,
          skipped: true,
          reason: "endpoint_unset",
          transport: "none",
          status: null,
          eventId: event.event_id,
          event: event,
        };
      }

      var rawBody;
      try {
        rawBody = JSON.stringify(event);
      } catch (err) {
        return {
          ok: false,
          skipped: false,
          reason: "serialization_error",
          transport: "none",
          status: null,
          eventId: event.event_id,
          event: event,
          error: err instanceof Error ? err.message : String(err),
        };
      }

      var nav = getNavigator();
      var beaconFn =
        typeof cfg.sendBeaconImpl === "function"
          ? cfg.sendBeaconImpl
          : cfg.sendBeaconImpl === null
            ? null
            : nav && typeof nav.sendBeacon === "function"
              ? nav.sendBeacon.bind(nav)
              : null;

      if (beaconFn) {
        try {
          var payload =
            typeof Blob === "function"
              ? new Blob([rawBody], { type: "application/json" })
              : rawBody;
          var queued = Boolean(beaconFn(endpoint, payload));
          if (queued) {
            return {
              ok: true,
              skipped: false,
              transport: "sendBeacon",
              status: null,
              eventId: event.event_id,
              event: event,
            };
          }
        } catch (_err) {
          // Fall through to fetch keepalive fallback.
        }
      }

      var fetchFn =
        typeof cfg.fetchImpl === "function"
          ? cfg.fetchImpl
          : cfg.fetchImpl === null
            ? null
            : root && typeof root.fetch === "function"
              ? root.fetch.bind(root)
              : null;

      if (fetchFn) {
        try {
          var response = await fetchFn(endpoint, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: rawBody,
            keepalive: true,
          });
          return {
            ok: Boolean(response && response.ok),
            skipped: false,
            transport: "fetch",
            status: response && typeof response.status === "number" ? response.status : null,
            eventId: event.event_id,
            event: event,
          };
        } catch (err) {
          return {
            ok: false,
            skipped: false,
            transport: "fetch",
            status: null,
            eventId: event.event_id,
            event: event,
            error: err instanceof Error ? err.message : String(err),
          };
        }
      }

      return {
        ok: false,
        skipped: false,
        reason: "no_transport",
        transport: "none",
        status: null,
        eventId: event.event_id,
        event: event,
      };
    }

    async function pageView(overrides) {
      try {
        var input = isPlainObject(overrides) ? overrides : {};
        var loc = getLocation();
        var doc = getDocument();

        var fallbackUrl =
          (loc && typeof loc.href === "string" && loc.href) ||
          (loc && typeof loc.pathname === "string"
            ? loc.pathname + (typeof loc.search === "string" ? loc.search : "")
            : "");
        var url = typeof input.url === "string" ? input.url : fallbackUrl;
        var referrer =
          typeof input.referrer === "string"
            ? input.referrer
            : doc && typeof doc.referrer === "string"
              ? doc.referrer
              : "";
        var title =
          typeof input.title === "string"
            ? input.title
            : doc && typeof doc.title === "string"
              ? doc.title
              : "";
        var cookieSource =
          input.cookies !== undefined
            ? input.cookies
            : doc && typeof doc.cookie === "string"
              ? doc.cookie
              : "";

        var parsedParams = parseAttributionParams(url, { referrer: referrer });
        var metaCookies = readMetaCookies(cookieSource);
        var privacy = getPrivacyFlags();

        var rawTouch = Object.assign({}, parsedParams, metaCookies);
        if (url) {
          rawTouch.landing_page = url;
        }
        if (referrer) {
          rawTouch.referrer = referrer;
        }

        var gatedTouch = gateAdIdentifiers(rawTouch, {
          gpc: privacy.gpc,
          cookieConsent: privacy.cookieConsent,
          consentState: privacy.consentState,
        });

        var currentState = getAttribution();
        var nextState = classifyFirstTouchLastTouch(currentState, gatedTouch, { nowImpl: nowImpl });
        writeGatedAttribution(nextState);

        var extraProps = isPlainObject(input.properties) ? input.properties : {};
        var pagePath = extractPathname(url);

        var eventProps = Object.assign({}, extraProps, gatedTouch, {
          page_url: url,
          page_path: pagePath,
          page_title: title,
          referrer: referrer,
        });

        var event = buildEvent("page_viewed", eventProps, {
          eventId: input.eventId,
          eventKey: input.eventKey,
        });
        return await dispatch(event);
      } catch (err) {
        return {
          ok: false,
          skipped: false,
          transport: "none",
          status: null,
          eventId: "",
          event: null,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    async function track(eventName, properties, options) {
      try {
        var cleanedName = typeof eventName === "string" ? eventName.trim() : "";
        if (!cleanedName) {
          return {
            ok: false,
            skipped: true,
            reason: "invalid_event_name",
            transport: "none",
            status: null,
            eventId: "",
            event: null,
          };
        }
        var event = buildEvent(cleanedName, properties, options);
        return await dispatch(event);
      } catch (err) {
        return {
          ok: false,
          skipped: false,
          transport: "none",
          status: null,
          eventId: "",
          event: null,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    async function identify(traits, options) {
      try {
        var rawTraits = isPlainObject(traits) ? traits : {};
        var normalized = Object.assign({}, rawTraits);
        if (typeof rawTraits.email === "string") {
          var cleanedEmail = rawTraits.email.trim().toLowerCase();
          if (cleanedEmail) {
            normalized.email = cleanedEmail;
          }
        }
        if (typeof rawTraits.phone === "string") {
          var cleanedPhone = rawTraits.phone.trim();
          if (cleanedPhone) {
            normalized.phone = cleanedPhone;
          }
        }
        var event = buildEvent("identify", normalized, options);
        return await dispatch(event);
      } catch (err) {
        return {
          ok: false,
          skipped: false,
          transport: "none",
          status: null,
          eventId: "",
          event: null,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    return {
      pageView: pageView,
      track: track,
      identify: identify,
      getAttribution: getAttribution,
      setConsent: setConsent,
      isGpcEnabled: isGpcEnabled,
      buildEvent: buildEvent,
      newMetaEventId: newMetaEventId,
    };
  }

  var api = {
    createVygPixel: createVygPixel,
    parseAttributionParams: parseAttributionParams,
    detectAiReferral: detectAiReferral,
    isGpcSignaled: isGpcSignaled,
    gateAdIdentifiers: gateAdIdentifiers,
    newMetaEventId: newMetaEventId,
    classifyFirstTouchLastTouch: classifyFirstTouchLastTouch,
  };

  if (root && typeof root === "object") {
    root.VygPixel = api;

    try {
      var doc = root.document;
      var scriptEl = doc && doc.currentScript;
      if (scriptEl && typeof scriptEl.getAttribute === "function") {
        var dataEndpoint = scriptEl.getAttribute("data-endpoint");
        if (dataEndpoint && dataEndpoint.trim().length > 0) {
          var autoPixel = createVygPixel({
            endpoint: dataEndpoint.trim(),
            brandId: scriptEl.getAttribute("data-brand-id") || undefined,
            siteKey: scriptEl.getAttribute("data-site-key") || undefined,
            respectGpc: scriptEl.getAttribute("data-respect-gpc") !== "false",
          });
          root.vygPixel = autoPixel;
          if (scriptEl.getAttribute("data-auto-pageview") !== "false") {
            autoPixel.pageView();
          }
        }
      }
    } catch (_err) {
      // Never throw on declarative script auto-init.
    }
  }
})(typeof window !== "undefined" ? window : typeof globalThis !== "undefined" ? globalThis : this);
