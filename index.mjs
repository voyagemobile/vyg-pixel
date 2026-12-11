const MAX_PARAM_LENGTH = 512;
const DEFAULT_STORAGE_NAME = "vyg_pixel_attr_v1";
const DEFAULT_ANON_STORAGE_NAME = "vyg_pixel_aid_v1";

const UTM_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
];

const AD_CLICK_ID_KEYS = [
  "fbclid",
  "gclid",
  "wbraid",
  "gbraid",
  "ttclid",
  "msclkid",
];

const TRACKED_QUERY_KEYS = new Set([...UTM_KEYS, ...AD_CLICK_ID_KEYS]);

const GATED_AD_IDENTIFIER_KEYS = new Set([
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

const AI_REFERRAL_RULES = [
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
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_PARAM_LENGTH) {
    return "";
  }
  return trimmed;
}

function extractHostname(rawUrl) {
  if (typeof rawUrl !== "string") {
    return "";
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return "";
  }
  try {
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(candidate);
    return parsed.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

function extractPathname(rawUrl) {
  if (typeof rawUrl !== "string") {
    return "";
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return "";
  }
  try {
    if (/^https?:\/\//i.test(trimmed)) {
      return new URL(trimmed).pathname || "/";
    }
    const withoutHash = trimmed.split("#")[0];
    const pathPart = withoutHash.split("?")[0];
    return pathPart || "/";
  } catch {
    return "";
  }
}

function hostMatchesRule(hostname, ruleHost) {
  return hostname === ruleHost || hostname.endsWith(`.${ruleHost}`);
}

function normalizeUtmSourceToken(rawSource) {
  if (typeof rawSource !== "string") {
    return "";
  }
  const lowered = rawSource.trim().toLowerCase();
  if (!lowered) {
    return "";
  }
  const stripped = lowered
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split(/[/?#]/)[0];
  return stripped || lowered;
}

function randomHex24() {
  try {
    const webCrypto = typeof globalThis !== "undefined" ? globalThis.crypto : undefined;
    if (webCrypto && typeof webCrypto.randomUUID === "function") {
      return webCrypto.randomUUID().replace(/-/g, "").slice(0, 24).toLowerCase();
    }
    if (webCrypto && typeof webCrypto.getRandomValues === "function") {
      const bytes = new Uint8Array(12);
      webCrypto.getRandomValues(bytes);
      let hex = "";
      for (let i = 0; i < bytes.length; i += 1) {
        hex += bytes[i].toString(16).padStart(2, "0");
      }
      return hex;
    }
  } catch {
    // Fall back to pseudo-random hex generation if Web Crypto is unavailable.
  }

  let fallback = "";
  while (fallback.length < 24) {
    fallback += Math.floor(Math.random() * 0xffffffff)
      .toString(16)
      .padStart(8, "0");
  }
  return fallback.slice(0, 24);
}

function resolveIsoNow(nowImpl) {
  try {
    const raw = typeof nowImpl === "function" ? nowImpl() : Date.now();
    const date = raw instanceof Date ? raw : new Date(raw);
    if (!Number.isNaN(date.getTime())) {
      return date.toISOString();
    }
  } catch {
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

  const trimmed = urlOrSearch.trim();
  if (!trimmed) {
    return new URLSearchParams();
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      return new URL(trimmed).searchParams;
    } catch {
      const qIndex = trimmed.indexOf("?");
      return qIndex >= 0
        ? new URLSearchParams(trimmed.slice(qIndex + 1).split("#")[0])
        : new URLSearchParams();
    }
  }

  const qIndex = trimmed.indexOf("?");
  if (qIndex >= 0) {
    return new URLSearchParams(trimmed.slice(qIndex + 1).split("#")[0]);
  }
  if (trimmed.includes("=")) {
    return new URLSearchParams(trimmed.split("#")[0]);
  }
  return new URLSearchParams();
}

function isConsentDeclined(cookieConsent, consentState) {
  if (cookieConsent === false) {
    return true;
  }
  if (typeof cookieConsent === "string") {
    const normalized = cookieConsent.trim().toLowerCase();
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
    const normalized = consentState.trim().toLowerCase();
    if (normalized === "denied" || normalized === "declined" || normalized === "rejected") {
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
    for (const field of ["ad_storage", "ads", "marketing", "cookieConsent"]) {
      if (typeof consentState[field] === "string") {
        const val = consentState[field].trim().toLowerCase();
        if (val === "denied" || val === "declined" || val === "rejected" || val === "false") {
          return true;
        }
      }
    }
  }

  return false;
}

function readMetaCookies(cookiesInput) {
  const out = {};
  if (!cookiesInput) {
    return out;
  }

  if (isPlainObject(cookiesInput)) {
    const fbp = cleanStringValue(cookiesInput._fbp);
    const fbc = cleanStringValue(cookiesInput._fbc);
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

  const pairs = cookiesInput.split(";");
  for (const pair of pairs) {
    const eqIndex = pair.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }
    const name = pair.slice(0, eqIndex).trim();
    if (name !== "_fbp" && name !== "_fbc") {
      continue;
    }
    let rawVal = pair.slice(eqIndex + 1).trim();
    try {
      rawVal = decodeURIComponent(rawVal);
    } catch {
      // Keep raw cookie value if percent-decoding fails.
    }
    const cleaned = cleanStringValue(rawVal);
    if (cleaned) {
      out[name] = cleaned;
    }
  }
  return out;
}

function isExternalReferrer(referrer, pageUrl) {
  const refHost = extractHostname(referrer);
  if (!refHost) {
    return false;
  }
  const pageHost = extractHostname(pageUrl);
  if (pageHost && refHost === pageHost) {
    return false;
  }
  return true;
}

function normalizeTouchRecord(raw, timestampIso) {
  if (!isPlainObject(raw)) {
    return null;
  }

  /** @type {Record<string, unknown>} */
  const touch = {};
  const copyKeys = [
    ...UTM_KEYS,
    ...AD_CLICK_ID_KEYS,
    "_fbp",
    "_fbc",
    "landing_page",
    "page_url",
    "referrer",
  ];

  for (const key of copyKeys) {
    const cleaned = cleanStringValue(raw[key]);
    if (cleaned) {
      touch[key] = cleaned;
    }
  }

  if (touch.page_url && !touch.landing_page) {
    touch.landing_page = touch.page_url;
  }

  let aiReferral = null;
  if (isPlainObject(raw.ai_referral) && typeof raw.ai_referral.assistant === "string") {
    aiReferral = { ...raw.ai_referral };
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
  for (const key of UTM_KEYS) {
    if (typeof touch[key] === "string" && touch[key].length > 0) {
      return true;
    }
  }
  for (const key of AD_CLICK_ID_KEYS) {
    if (typeof touch[key] === "string" && touch[key].length > 0) {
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

/**
 * Check whether Global Privacy Control (GPC) is enabled on a navigator object.
 *
 * @param {{ globalPrivacyControl?: unknown } | null} [navigatorObj]
 * @returns {boolean}
 */
export function isGpcSignaled(navigatorObj) {
  let nav = navigatorObj;
  if (nav === undefined) {
    nav = typeof globalThis !== "undefined" ? globalThis.navigator : undefined;
  }
  if (!nav || typeof nav !== "object") {
    return false;
  }
  try {
    const val = nav.globalPrivacyControl;
    return val === true || val === "1" || val === 1;
  } catch {
    return false;
  }
}

/**
 * Classify AI assistant visits (ChatGPT, Claude, Perplexity, Gemini, Copilot, Grok)
 * from either document.referrer or utm_source when browsers strip the Referer header.
 *
 * @param {{ referrer?: string | null, utmSource?: string | null, utm_source?: string | null }} [input]
 */
export function detectAiReferral(input = {}) {
  if (!isPlainObject(input)) {
    return null;
  }

  const referrerHost = extractHostname(input.referrer ?? "");
  if (referrerHost) {
    for (const rule of AI_REFERRAL_RULES) {
      if (rule.hosts.some((host) => hostMatchesRule(referrerHost, host))) {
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

  const rawUtmSource = input.utmSource ?? input.utm_source ?? "";
  const utmToken = normalizeUtmSourceToken(rawUtmSource);
  if (utmToken) {
    for (const rule of AI_REFERRAL_RULES) {
      if (
        rule.utmSources.includes(utmToken) ||
        rule.hosts.some((host) => hostMatchesRule(utmToken, host))
      ) {
        return {
          assistant: rule.assistant,
          provider: rule.provider,
          label: rule.label,
          matchedBy: "utm_source",
          matchedValue: utmToken,
        };
      }
    }
  }

  return null;
}

/**
 * Extract UTM parameters, paid ad click IDs (fbclid, gclid, wbraid, gbraid, ttclid, msclkid),
 * and AI assistant referral classification from a URL or query string.
 *
 * @param {string | URL | URLSearchParams | null | undefined} urlOrSearch
 * @param {{ referrer?: string | null }} [options]
 */
export function parseAttributionParams(urlOrSearch, options = {}) {
  const searchParams = extractSearchParams(urlOrSearch);
  /** @type {Record<string, unknown>} */
  const parsed = {};

  for (const [rawKey, rawValue] of searchParams.entries()) {
    const key = String(rawKey).trim().toLowerCase();
    if (!TRACKED_QUERY_KEYS.has(key)) {
      continue;
    }
    const cleaned = cleanStringValue(rawValue);
    if (cleaned) {
      parsed[key] = cleaned;
    }
  }

  const referrer = isPlainObject(options) ? options.referrer : undefined;
  const aiReferral = detectAiReferral({
    referrer,
    utmSource: typeof parsed.utm_source === "string" ? parsed.utm_source : undefined,
  });

  parsed.ai_referral = aiReferral;
  parsed.ai_assistant = aiReferral ? aiReferral.assistant : null;

  return parsed;
}

/**
 * Strictly strip ad click identifiers (fbclid, gclid, wbraid, gbraid, ttclid, msclkid,
 * _fbp, _fbc, fbp, fbc) when GPC is active or cookie consent is declined, while keeping
 * privacy-safe UTM, AI referral, and page attribution intact.
 *
 * @param {Record<string, unknown> | null | undefined} params
 * @param {{ gpc?: boolean, cookieConsent?: boolean | string | null, consentState?: unknown }} [options]
 */
export function gateAdIdentifiers(params, options = {}) {
  if (!isPlainObject(params)) {
    return {};
  }

  const opts = isPlainObject(options) ? options : {};
  const stripAdIds =
    Boolean(opts.gpc) || isConsentDeclined(opts.cookieConsent, opts.consentState);

  /** @type {Record<string, unknown>} */
  const result = {};
  for (const [key, value] of Object.entries(params)) {
    if (stripAdIds && GATED_AD_IDENTIFIER_KEYS.has(key.toLowerCase())) {
      continue;
    }
    if (isPlainObject(value)) {
      result[key] = { ...value };
    } else {
      result[key] = value;
    }
  }

  return result;
}

/**
 * Generate a URL-safe shared Meta CAPI event_id (<prefix>_<24-hex>) matching @vyg/events
 * for browser pixel and server-side Conversions API deduplication.
 *
 * @param {string} [prefix]
 * @returns {string}
 */
export function newMetaEventId(prefix = "vyg") {
  const cleanPrefix =
    String(prefix ?? "vyg")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "_")
      .replace(/^[_-]+|[_-]+$/g, "")
      .slice(0, 24) || "vyg";
  return `${cleanPrefix}_${randomHex24()}`;
}

/**
 * Maintain clean first-touch and last-touch attribution state across visits.
 * First-touch is preserved once captured; last-touch updates only when the incoming
 * visit carries a new attribution signal (UTM, click ID, AI referral, or external referrer).
 *
 * @param {{ first_touch?: Record<string, unknown> | null, last_touch?: Record<string, unknown> | null, updated_at?: string | null } | null | undefined} existing
 * @param {Record<string, unknown> | null | undefined} incoming
 * @param {{ nowImpl?: () => number | Date }} [options]
 */
export function classifyFirstTouchLastTouch(existing, incoming, options = {}) {
  const nowIso = resolveIsoNow(isPlainObject(options) ? options.nowImpl : undefined);

  const prevFirst =
    isPlainObject(existing) && isPlainObject(existing.first_touch)
      ? { ...existing.first_touch }
      : null;
  const prevLast =
    isPlainObject(existing) && isPlainObject(existing.last_touch)
      ? { ...existing.last_touch }
      : null;
  const prevUpdatedAt =
    isPlainObject(existing) && typeof existing.updated_at === "string"
      ? existing.updated_at
      : null;

  const normalizedIncoming = normalizeTouchRecord(incoming, nowIso);
  if (!normalizedIncoming) {
    return {
      first_touch: prevFirst,
      last_touch: prevLast,
      updated_at: prevUpdatedAt,
    };
  }

  const incomingHasSignal = hasAttributionSignal(normalizedIncoming);
  const incomingHasPage = Boolean(normalizedIncoming.landing_page || normalizedIncoming.page_url);

  if (!prevFirst) {
    if (incomingHasSignal || incomingHasPage) {
      return {
        first_touch: { ...normalizedIncoming },
        last_touch: { ...normalizedIncoming },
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
      last_touch: { ...normalizedIncoming },
      updated_at: nowIso,
    };
  }

  return {
    first_touch: prevFirst,
    last_touch: prevLast ?? { ...prevFirst },
    updated_at: prevUpdatedAt ?? nowIso,
  };
}

/**
 * Create a zero-dependency, GPC-aware first-party VYG browser pixel instance.
 *
 * @param {{
 *   endpoint?: string | null,
 *   brandId?: string | null,
 *   siteKey?: string | null,
 *   storage?: { getItem: (key: string) => string | null, setItem: (key: string, value: string) => void, removeItem?: (key: string) => void } | null,
 *   storageKey?: string,
 *   anonymousIdKey?: string,
 *   respectGpc?: boolean,
 *   consentState?: unknown,
 *   cookieConsent?: boolean | string | null,
 *   navigatorObj?: { globalPrivacyControl?: unknown, sendBeacon?: (url: string, data?: BodyInit | null) => boolean } | null,
 *   locationObj?: { href?: string, pathname?: string, search?: string } | null,
 *   documentObj?: { referrer?: string, title?: string, cookie?: string } | null,
 *   sendBeaconImpl?: ((url: string, data?: BodyInit | null) => boolean) | null,
 *   fetchImpl?: typeof fetch | null,
 *   nowImpl?: (() => number | Date) | null
 * }} [config]
 */
export function createVygPixel(config = {}) {
  const cfg = isPlainObject(config) ? config : {};
  const endpoint = typeof cfg.endpoint === "string" ? cfg.endpoint.trim() : "";
  const brandId = typeof cfg.brandId === "string" ? cfg.brandId.trim() : "";
  const siteKey = typeof cfg.siteKey === "string" ? cfg.siteKey.trim() : "";
  const storageKey =
    typeof cfg.storageKey === "string" && cfg.storageKey.trim().length > 0
      ? cfg.storageKey.trim()
      : DEFAULT_STORAGE_NAME;
  const anonymousIdKey =
    typeof cfg.anonymousIdKey === "string" && cfg.anonymousIdKey.trim().length > 0
      ? cfg.anonymousIdKey.trim()
      : DEFAULT_ANON_STORAGE_NAME;
  const respectGpc = cfg.respectGpc !== false;
  const nowImpl = typeof cfg.nowImpl === "function" ? cfg.nowImpl : undefined;

  let cookieConsent = cfg.cookieConsent !== undefined ? cfg.cookieConsent : undefined;
  let consentState = cfg.consentState !== undefined ? cfg.consentState : undefined;

  const memoryStore = new Map();

  function getBackingStorage() {
    if (cfg.storage && typeof cfg.storage.getItem === "function" && typeof cfg.storage.setItem === "function") {
      return cfg.storage;
    }
    if (cfg.storage === null) {
      return null;
    }
    try {
      if (typeof globalThis !== "undefined" && globalThis.localStorage) {
        return globalThis.localStorage;
      }
    } catch {
      return null;
    }
    return null;
  }

  function safeStorageGet(key) {
    const store = getBackingStorage();
    if (store) {
      try {
        const val = store.getItem(key);
        if (typeof val === "string") {
          return val;
        }
      } catch {
        // Fall back to in-memory store.
      }
    }
    return memoryStore.has(key) ? memoryStore.get(key) : null;
  }

  function safeStorageSet(key, value) {
    memoryStore.set(key, value);
    const store = getBackingStorage();
    if (store) {
      try {
        store.setItem(key, value);
      } catch {
        // Ignore storage quota or private browsing errors.
      }
    }
  }

  function getNavigator() {
    if (cfg.navigatorObj !== undefined) {
      return cfg.navigatorObj;
    }
    return typeof globalThis !== "undefined" ? globalThis.navigator : undefined;
  }

  function getLocation() {
    if (cfg.locationObj !== undefined) {
      return cfg.locationObj;
    }
    return typeof globalThis !== "undefined" ? globalThis.location : undefined;
  }

  function getDocument() {
    if (cfg.documentObj !== undefined) {
      return cfg.documentObj;
    }
    return typeof globalThis !== "undefined" ? globalThis.document : undefined;
  }

  function isGpcEnabled() {
    if (!respectGpc) {
      return false;
    }
    return isGpcSignaled(getNavigator());
  }

  function getPrivacyFlags() {
    const gpc = isGpcEnabled();
    const declined = isConsentDeclined(cookieConsent, consentState);
    return {
      gpc,
      cookieConsent,
      consentState,
      adIdentifiersAllowed: !gpc && !declined,
    };
  }

  function getAnonymousId() {
    const privacy = getPrivacyFlags();
    const existing = safeStorageGet(anonymousIdKey);
    if (existing) {
      return existing;
    }
    const generated = `vyg_aid_${randomHex24()}`;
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
    const raw = safeStorageGet(storageKey);
    if (!raw) {
      return { first_touch: null, last_touch: null, updated_at: null };
    }
    try {
      const parsed = JSON.parse(raw);
      if (isPlainObject(parsed)) {
        return {
          first_touch: isPlainObject(parsed.first_touch) ? parsed.first_touch : null,
          last_touch: isPlainObject(parsed.last_touch) ? parsed.last_touch : null,
          updated_at: typeof parsed.updated_at === "string" ? parsed.updated_at : null,
        };
      }
    } catch {
      // Ignore corrupt storage values.
    }
    return { first_touch: null, last_touch: null, updated_at: null };
  }

  function writeGatedAttribution(state) {
    const privacy = getPrivacyFlags();
    const gated = {
      first_touch: gateTouch(state.first_touch, privacy),
      last_touch: gateTouch(state.last_touch, privacy),
      updated_at: state.updated_at ?? null,
    };
    try {
      safeStorageSet(storageKey, JSON.stringify(gated));
    } catch {
      // Never throw on serialization/storage failure.
    }
    return gated;
  }

  function getAttribution() {
    const privacy = getPrivacyFlags();
    const raw = readRawAttribution();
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
        const nextState = isPlainObject(consentState) ? { ...consentState } : {};
        for (const [key, value] of Object.entries(next)) {
          if (key !== "cookieConsent") {
            nextState[key] = value;
          }
        }
        if (Object.keys(nextState).length > 0) {
          consentState = nextState;
        }
      }
    }

    const raw = readRawAttribution();
    if (raw.first_touch || raw.last_touch) {
      writeGatedAttribution(raw);
    }

    return getPrivacyFlags();
  }

  function buildEvent(type, properties = {}, options = {}) {
    const eventType = typeof type === "string" ? type.trim() : "";
    const opts = isPlainObject(options) ? options : {};
    const rawProps = isPlainObject(properties) ? properties : {};
    const privacy = getPrivacyFlags();

    const explicitEventId =
      cleanStringValue(opts.eventId) || cleanStringValue(rawProps.event_id);
    const eventId = explicitEventId || newMetaEventId(eventType || "vyg");
    const eventKey = cleanStringValue(opts.eventKey) || eventId;
    const attribution = getAttribution();
    const gatedProps = gateAdIdentifiers(rawProps, {
      gpc: privacy.gpc,
      cookieConsent: privacy.cookieConsent,
      consentState: privacy.consentState,
    });

    /** @type {Record<string, unknown>} */
    const orderedData = {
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

    for (const [key, value] of Object.entries(gatedProps)) {
      if (key === "event_key") {
        continue;
      }
      orderedData[key] = value;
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
        event,
      };
    }

    let rawBody;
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
        event,
        error: err instanceof Error ? err.message : String(err),
      };
    }

    const nav = getNavigator();
    const beaconFn =
      typeof cfg.sendBeaconImpl === "function"
        ? cfg.sendBeaconImpl
        : cfg.sendBeaconImpl === null
          ? null
          : nav && typeof nav.sendBeacon === "function"
            ? nav.sendBeacon.bind(nav)
            : null;

    if (beaconFn) {
      try {
        const payload =
          typeof Blob === "function"
            ? new Blob([rawBody], { type: "application/json" })
            : rawBody;
        const queued = Boolean(beaconFn(endpoint, payload));
        if (queued) {
          return {
            ok: true,
            skipped: false,
            transport: "sendBeacon",
            status: null,
            eventId: event.event_id,
            event,
          };
        }
      } catch {
        // Fall through to fetch keepalive fallback.
      }
    }

    const fetchFn =
      typeof cfg.fetchImpl === "function"
        ? cfg.fetchImpl
        : cfg.fetchImpl === null
          ? null
          : typeof globalThis !== "undefined" && typeof globalThis.fetch === "function"
            ? globalThis.fetch.bind(globalThis)
            : null;

    if (fetchFn) {
      try {
        const response = await fetchFn(endpoint, {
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
          event,
        };
      } catch (err) {
        return {
          ok: false,
          skipped: false,
          transport: "fetch",
          status: null,
          eventId: event.event_id,
          event,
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
      event,
    };
  }

  async function pageView(overrides = {}) {
    try {
      const input = isPlainObject(overrides) ? overrides : {};
      const loc = getLocation();
      const doc = getDocument();

      const fallbackUrl =
        (loc && typeof loc.href === "string" && loc.href) ||
        (loc && typeof loc.pathname === "string"
          ? `${loc.pathname}${typeof loc.search === "string" ? loc.search : ""}`
          : "");
      const url = typeof input.url === "string" ? input.url : fallbackUrl;
      const referrer =
        typeof input.referrer === "string"
          ? input.referrer
          : doc && typeof doc.referrer === "string"
            ? doc.referrer
            : "";
      const title =
        typeof input.title === "string"
          ? input.title
          : doc && typeof doc.title === "string"
            ? doc.title
            : "";
      const cookieSource =
        input.cookies !== undefined
          ? input.cookies
          : doc && typeof doc.cookie === "string"
            ? doc.cookie
            : "";

      const parsedParams = parseAttributionParams(url, { referrer });
      const metaCookies = readMetaCookies(cookieSource);
      const privacy = getPrivacyFlags();

      const rawTouch = {
        ...parsedParams,
        ...metaCookies,
      };
      if (url) {
        rawTouch.landing_page = url;
      }
      if (referrer) {
        rawTouch.referrer = referrer;
      }

      const gatedTouch = gateAdIdentifiers(rawTouch, {
        gpc: privacy.gpc,
        cookieConsent: privacy.cookieConsent,
        consentState: privacy.consentState,
      });

      const currentState = getAttribution();
      const nextState = classifyFirstTouchLastTouch(currentState, gatedTouch, { nowImpl });
      writeGatedAttribution(nextState);

      const extraProps = isPlainObject(input.properties) ? input.properties : {};
      const pagePath = extractPathname(url);

      const eventProps = {
        ...extraProps,
        ...gatedTouch,
        page_url: url,
        page_path: pagePath,
        page_title: title,
        referrer,
      };

      const event = buildEvent("page_viewed", eventProps, {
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

  async function track(eventName, properties = {}, options = {}) {
    try {
      const cleanedName = typeof eventName === "string" ? eventName.trim() : "";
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
      const event = buildEvent(cleanedName, properties, options);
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

  async function identify(traits = {}, options = {}) {
    try {
      const rawTraits = isPlainObject(traits) ? traits : {};
      /** @type {Record<string, unknown>} */
      const normalized = { ...rawTraits };
      if (typeof rawTraits.email === "string") {
        const cleanedEmail = rawTraits.email.trim().toLowerCase();
        if (cleanedEmail) {
          normalized.email = cleanedEmail;
        }
      }
      if (typeof rawTraits.phone === "string") {
        const cleanedPhone = rawTraits.phone.trim();
        if (cleanedPhone) {
          normalized.phone = cleanedPhone;
        }
      }
      const event = buildEvent("identify", normalized, options);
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
    pageView,
    track,
    identify,
    getAttribution,
    setConsent,
    isGpcEnabled,
    buildEvent,
    newMetaEventId,
  };
}
