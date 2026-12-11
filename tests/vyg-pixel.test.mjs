import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

import * as esmApi from "../index.mjs";
import {
  classifyFirstTouchLastTouch,
  createVygPixel,
  detectAiReferral,
  gateAdIdentifiers,
  isGpcSignaled,
  newMetaEventId,
  parseAttributionParams,
} from "../index.mjs";

const require = createRequire(import.meta.url);
const cjsApi = require("../index.cjs");

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKIP_DIRS = new Set([".git", "node_modules", "coverage", "dist"]);

function walkFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) {
      continue;
    }
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      results.push(...walkFiles(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
    dump() {
      return Object.fromEntries(map.entries());
    },
  };
}

describe("@vyg/pixel GPC detection and ad identifier gating", () => {
  it("detects Global Privacy Control across boolean, string, number, and missing navigator inputs", () => {
    assert.equal(isGpcSignaled({ globalPrivacyControl: true }), true);
    assert.equal(isGpcSignaled({ globalPrivacyControl: "1" }), true);
    assert.equal(isGpcSignaled({ globalPrivacyControl: 1 }), true);
    assert.equal(isGpcSignaled({ globalPrivacyControl: false }), false);
    assert.equal(isGpcSignaled({ globalPrivacyControl: "0" }), false);
    assert.equal(isGpcSignaled({}), false);
    assert.equal(isGpcSignaled(null), false);

    const throwingNav = {
      get globalPrivacyControl() {
        throw new Error("blocked");
      },
    };
    assert.equal(isGpcSignaled(throwingNav), false);
  });

  it("strips all ad click IDs and Meta browser cookies when GPC is active while keeping UTMs and AI referral", () => {
    const input = {
      utm_source: "chatgpt.com",
      utm_medium: "referral",
      utm_campaign: "brand_search",
      utm_term: "attribution",
      utm_content: "hero",
      fbclid: "IwAR0testfbclid",
      gclid: "Cj0KCQtestgclid",
      wbraid: "Ck0KCQtestwbraid",
      gbraid: "0AAAAADtestgbraid",
      ttclid: "E.C.P.testttclid",
      msclkid: "msclk12345",
      _fbp: "fb.1.1700000000.1234567890",
      _fbc: "fb.1.1700000000.IwAR0testfbclid",
      fbp: "fb.1.1700000000.1234567890",
      fbc: "fb.1.1700000000.IwAR0testfbclid",
      ai_assistant: "chatgpt",
      landing_page: "https://example.com/pricing",
    };

    const gated = gateAdIdentifiers(input, { gpc: true, cookieConsent: true });

    assert.equal(gated.utm_source, "chatgpt.com");
    assert.equal(gated.utm_medium, "referral");
    assert.equal(gated.utm_campaign, "brand_search");
    assert.equal(gated.utm_term, "attribution");
    assert.equal(gated.utm_content, "hero");
    assert.equal(gated.ai_assistant, "chatgpt");
    assert.equal(gated.landing_page, "https://example.com/pricing");

    for (const key of [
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
    ]) {
      assert.equal(Object.prototype.hasOwnProperty.call(gated, key), false, `expected ${key} stripped`);
    }

    // Input object is not mutated.
    assert.equal(input.fbclid, "IwAR0testfbclid");
  });

  it("strips ad click IDs when cookieConsent is false/denied or consentState denies ads", () => {
    const sample = {
      utm_source: "meta",
      fbclid: "fb_1",
      gclid: "g_1",
      ttclid: "tt_1",
      _fbp: "fbp_1",
      _fbc: "fbc_1",
    };

    for (const opts of [
      { gpc: false, cookieConsent: false },
      { gpc: false, cookieConsent: "denied" },
      { gpc: false, cookieConsent: "declined" },
      { gpc: false, consentState: "denied" },
      { gpc: false, consentState: { ads: false, analytics: true } },
      { gpc: false, consentState: { marketing: false } },
      { gpc: false, consentState: { ad_storage: "denied", analytics_storage: "granted" } },
    ]) {
      const out = gateAdIdentifiers(sample, opts);
      assert.equal(out.utm_source, "meta");
      assert.equal(out.fbclid, undefined);
      assert.equal(out.gclid, undefined);
      assert.equal(out.ttclid, undefined);
      assert.equal(out._fbp, undefined);
      assert.equal(out._fbc, undefined);
    }
  });

  it("preserves ad click IDs when GPC is inactive and consent is granted or unset", () => {
    const sample = {
      utm_source: "google",
      gclid: "Cj0KCQ_ok",
      wbraid: "wb_ok",
      gbraid: "gb_ok",
      _fbp: "fb.1.1700000000.999",
    };

    const outGranted = gateAdIdentifiers(sample, { gpc: false, cookieConsent: true });
    assert.equal(outGranted.gclid, "Cj0KCQ_ok");
    assert.equal(outGranted.wbraid, "wb_ok");
    assert.equal(outGranted.gbraid, "gb_ok");
    assert.equal(outGranted._fbp, "fb.1.1700000000.999");

    const outDefault = gateAdIdentifiers(sample, {});
    assert.equal(outDefault.gclid, "Cj0KCQ_ok");
    assert.deepEqual(gateAdIdentifiers(null, { gpc: true }), {});
  });

  it("enforces GPC on createVygPixel by default and allows opt-out via respectGpc: false", async () => {
    const storage = createMemoryStorage();
    const sent = [];

    const pixelGpc = createVygPixel({
      endpoint: "https://hook.vyg.app/custom/wh_gpc",
      storage,
      navigatorObj: { globalPrivacyControl: true },
      cookieConsent: true,
      fetchImpl: async (_url, init) => {
        sent.push(JSON.parse(init.body));
        return { ok: true, status: 200 };
      },
      sendBeaconImpl: null,
    });

    assert.equal(pixelGpc.isGpcEnabled(), true);
    await pixelGpc.pageView({
      url: "https://shop.example.com/sale?utm_source=meta&utm_campaign=q4&fbclid=IwAR999&gclid=G999",
      cookies: "_fbp=fb.1.1.111; _fbc=fb.1.1.IwAR999",
    });

    assert.equal(sent.length, 1);
    assert.equal(sent[0].data.privacy.gpc, true);
    assert.equal(sent[0].data.privacy.ad_identifiers_allowed, false);
    assert.equal(sent[0].data.utm_source, "meta");
    assert.equal(sent[0].data.fbclid, undefined);
    assert.equal(sent[0].data.gclid, undefined);
    assert.equal(sent[0].data._fbp, undefined);
    assert.equal(sent[0].data._fbc, undefined);
    assert.equal(pixelGpc.getAttribution().first_touch.fbclid, undefined);
    assert.equal(pixelGpc.getAttribution().first_touch.utm_source, "meta");

    const pixelNoRespect = createVygPixel({
      endpoint: "https://hook.vyg.app/custom/wh_gpc_off",
      storage: createMemoryStorage(),
      navigatorObj: { globalPrivacyControl: true },
      respectGpc: false,
      fetchImpl: async () => ({ ok: true, status: 200 }),
      sendBeaconImpl: null,
    });
    assert.equal(pixelNoRespect.isGpcEnabled(), false);
    await pixelNoRespect.pageView({
      url: "https://shop.example.com/sale?utm_source=meta&fbclid=IwAR_kept",
    });
    assert.equal(pixelNoRespect.getAttribution().first_touch.fbclid, "IwAR_kept");
  });

  it("scrubs previously stored ad click IDs immediately when setConsent revokes consent", async () => {
    const storage = createMemoryStorage();
    const pixel = createVygPixel({
      endpoint: "https://hook.vyg.app/custom/wh_consent",
      storage,
      cookieConsent: true,
      navigatorObj: { globalPrivacyControl: false },
      fetchImpl: async () => ({ ok: true, status: 200 }),
      sendBeaconImpl: null,
    });

    await pixel.pageView({
      url: "https://brand.example.com/p/tee?utm_source=tiktok&ttclid=tt_secret_1&fbclid=fb_1",
      cookies: "_fbp=fb.1.2.333",
    });

    assert.equal(pixel.getAttribution().first_touch.ttclid, "tt_secret_1");
    assert.equal(pixel.getAttribution().first_touch._fbp, "fb.1.2.333");

    const status = pixel.setConsent(false);
    assert.equal(status.adIdentifiersAllowed, false);

    const after = pixel.getAttribution();
    assert.equal(after.first_touch.utm_source, "tiktok");
    assert.equal(after.first_touch.ttclid, undefined);
    assert.equal(after.first_touch.fbclid, undefined);
    assert.equal(after.first_touch._fbp, undefined);

    // Persisted storage value itself is scrubbed.
    const rawStored = JSON.parse(storage.getItem("vyg_pixel_attr_v1"));
    assert.equal(rawStored.first_touch.ttclid, undefined);
    assert.equal(rawStored.first_touch._fbp, undefined);

    // Outgoing track events also strip ad IDs passed in custom properties.
    const built = pixel.buildEvent("purchase", { value: 99, fbclid: "fb_late", gclid: "g_late" });
    assert.equal(built.data.value, 99);
    assert.equal(built.data.fbclid, undefined);
    assert.equal(built.data.gclid, undefined);
  });

  it("supports partial consentState object merges and ensures GPC always overrides granted consent", () => {
    const pixel = createVygPixel({
      storage: createMemoryStorage(),
      navigatorObj: { globalPrivacyControl: false },
    });

    const s1 = pixel.setConsent({ analytics: true, ads: false });
    assert.equal(s1.adIdentifiersAllowed, false);

    const s2 = pixel.setConsent({ ads: true });
    assert.equal(s2.adIdentifiersAllowed, true);
    assert.equal(s2.consentState.analytics, true);
    assert.equal(s2.consentState.ads, true);

    const pixelWithGpc = createVygPixel({
      storage: createMemoryStorage(),
      navigatorObj: { globalPrivacyControl: true },
    });
    const s3 = pixelWithGpc.setConsent({ ads: true, cookieConsent: true });
    assert.equal(s3.gpc, true);
    assert.equal(s3.adIdentifiersAllowed, false);
  });

  it("persists anonymous_id in storage when allowed and keeps it ephemeral when GPC or consent blocks ad IDs", async () => {
    const allowedStore = createMemoryStorage();
    const pAllowed = createVygPixel({
      storage: allowedStore,
      navigatorObj: { globalPrivacyControl: false },
    });
    const e1 = pAllowed.buildEvent("ping");
    const e2 = pAllowed.buildEvent("pong");
    assert.equal(e1.data.anonymous_id, e2.data.anonymous_id);
    assert.equal(allowedStore.getItem("vyg_pixel_aid_v1"), e1.data.anonymous_id);

    const gpcStore = createMemoryStorage();
    const pGpc = createVygPixel({
      storage: gpcStore,
      navigatorObj: { globalPrivacyControl: true },
    });
    const g1 = pGpc.buildEvent("ping");
    const g2 = pGpc.buildEvent("pong");
    assert.equal(g1.data.anonymous_id, g2.data.anonymous_id);
    assert.equal(gpcStore.getItem("vyg_pixel_aid_v1"), null);
  });
});

describe("@vyg/pixel UTM, click ID, and AI referral classification", () => {
  it("parses all UTM and paid ad click ID parameters from full URLs, paths, query strings, URL, and URLSearchParams", () => {
    const fullUrl =
      "https://brand.example.com/landing?UTM_SOURCE=meta&utm_medium=paid_social&utm_campaign=bfcm&utm_term=shoes&utm_content=video1&fbclid=FB1&gclid=G1&wbraid=W1&gbraid=GB1&ttclid=TT1&msclkid=MS1#cta";
    const parsed = parseAttributionParams(fullUrl);

    assert.equal(parsed.utm_source, "meta");
    assert.equal(parsed.utm_medium, "paid_social");
    assert.equal(parsed.utm_campaign, "bfcm");
    assert.equal(parsed.utm_term, "shoes");
    assert.equal(parsed.utm_content, "video1");
    assert.equal(parsed.fbclid, "FB1");
    assert.equal(parsed.gclid, "G1");
    assert.equal(parsed.wbraid, "W1");
    assert.equal(parsed.gbraid, "GB1");
    assert.equal(parsed.ttclid, "TT1");
    assert.equal(parsed.msclkid, "MS1");
    assert.equal(parsed.ai_referral, null);
    assert.equal(parsed.ai_assistant, null);

    const fromPath = parseAttributionParams("/pricing?utm_source=google&gclid=G2");
    assert.equal(fromPath.utm_source, "google");
    assert.equal(fromPath.gclid, "G2");

    const fromBareQuery = parseAttributionParams("utm_source=bing&msclkid=MS2");
    assert.equal(fromBareQuery.utm_source, "bing");
    assert.equal(fromBareQuery.msclkid, "MS2");

    const fromUrlObj = parseAttributionParams(new URL("https://brand.example.com/?ttclid=TT9"));
    assert.equal(fromUrlObj.ttclid, "TT9");

    const fromParamsObj = parseAttributionParams(new URLSearchParams("wbraid=W9&gbraid=GB9"));
    assert.equal(fromParamsObj.wbraid, "W9");
    assert.equal(fromParamsObj.gbraid, "GB9");
  });

  it("handles empty, plain-path, null, and oversized query parameter values cleanly", () => {
    const empty = parseAttributionParams("https://brand.example.com/about");
    assert.equal(empty.utm_source, undefined);
    assert.equal(empty.ai_referral, null);

    const nullRes = parseAttributionParams(null);
    assert.equal(nullRes.ai_assistant, null);

    const oversized = "x".repeat(600);
    const ignored = parseAttributionParams(`?utm_source=${oversized}&utm_medium=email`);
    assert.equal(ignored.utm_source, undefined);
    assert.equal(ignored.utm_medium, "email");
  });

  it("classifies all 6 AI assistants from document.referrer hostnames", () => {
    const cases = [
      ["https://chatgpt.com/c/123", "chatgpt", "openai", "ChatGPT"],
      ["https://chat.openai.com/", "chatgpt", "openai", "ChatGPT"],
      ["https://claude.ai/chat/abc", "claude", "anthropic", "Claude"],
      ["https://www.perplexity.ai/search/vyg", "perplexity", "perplexity", "Perplexity"],
      ["https://gemini.google.com/app", "gemini", "google", "Gemini"],
      ["https://copilot.microsoft.com/chats/xyz", "copilot", "microsoft", "Copilot"],
      ["https://grok.com/chat", "grok", "xai", "Grok"],
      ["https://grok.x.ai/", "grok", "xai", "Grok"],
    ];

    for (const [referrer, assistant, provider, label] of cases) {
      const match = detectAiReferral({ referrer });
      assert.ok(match, `expected match for ${referrer}`);
      assert.equal(match.assistant, assistant);
      assert.equal(match.provider, provider);
      assert.equal(match.label, label);
      assert.equal(match.matchedBy, "referrer");
    }
  });

  it("classifies AI assistant visits via utm_source even when browsers strip Referer completely", () => {
    const stripped = detectAiReferral({ referrer: "", utmSource: "chatgpt.com" });
    assert.deepEqual(stripped, {
      assistant: "chatgpt",
      provider: "openai",
      label: "ChatGPT",
      matchedBy: "utm_source",
      matchedValue: "chatgpt.com",
    });

    const utmCases = [
      ["claude.ai", "claude"],
      ["perplexity", "perplexity"],
      ["gemini.google.com", "gemini"],
      ["copilot.microsoft.com", "copilot"],
      ["grok.com", "grok"],
      ["https://www.chatgpt.com/", "chatgpt"],
    ];

    for (const [utmSource, expectedAssistant] of utmCases) {
      const res = detectAiReferral({ referrer: "", utmSource });
      assert.ok(res, `expected utm match for ${utmSource}`);
      assert.equal(res.assistant, expectedAssistant);
      assert.equal(res.matchedBy, "utm_source");
    }

    // parseAttributionParams picks up stripped-Referer utm_source=chatgpt.com automatically.
    const parsed = parseAttributionParams("https://www.vyg.ai/attribution?utm_source=chatgpt.com");
    assert.equal(parsed.ai_assistant, "chatgpt");
    assert.equal(parsed.ai_referral?.matchedBy, "utm_source");
  });

  it("returns null for non-AI referrers and prefers referrer over utm_source when both exist", () => {
    assert.equal(detectAiReferral({ referrer: "https://www.google.com/", utmSource: "newsletter" }), null);
    assert.equal(detectAiReferral({}), null);
    assert.equal(detectAiReferral(null), null);

    const both = detectAiReferral({
      referrer: "https://claude.ai/chat/1",
      utmSource: "chatgpt.com",
    });
    assert.equal(both?.assistant, "claude");
    assert.equal(both?.matchedBy, "referrer");
  });

  it("handles AI assistant subdomains, www prefixes, bare host referrers, and snake_case utm_source input", () => {
    assert.equal(detectAiReferral({ referrer: "https://www.chatgpt.com/c/9" })?.assistant, "chatgpt");
    assert.equal(detectAiReferral({ referrer: "https://labs.perplexity.ai/" })?.assistant, "perplexity");
    assert.equal(detectAiReferral({ referrer: "https://aistudio.google.com/prompts" })?.assistant, "gemini");
    assert.equal(detectAiReferral({ referrer: "https://copilot.cloud.microsoft/" })?.assistant, "copilot");
    assert.equal(detectAiReferral({ referrer: "x.ai/grok" })?.assistant, "grok");
    assert.equal(detectAiReferral({ utm_source: "anthropic" })?.assistant, "claude");
  });
});

describe("@vyg/pixel first-touch and last-touch attribution persistence", () => {
  it("initializes both first_touch and last_touch on first visit and preserves first_touch across later campaigns", () => {
    const t1 = () => new Date("2026-12-11T10:00:00.000Z");
    const t2 = () => new Date("2026-12-11T10:05:00.000Z");
    const t3 = () => new Date("2026-12-11T12:00:00.000Z");

    const s1 = classifyFirstTouchLastTouch(
      null,
      {
        utm_source: "chatgpt.com",
        landing_page: "https://shop.example.com/guide",
      },
      { nowImpl: t1 }
    );
    assert.equal(s1.first_touch.utm_source, "chatgpt.com");
    assert.equal(s1.first_touch.ai_assistant, "chatgpt");
    assert.equal(s1.last_touch.utm_source, "chatgpt.com");
    assert.equal(s1.first_touch.captured_at, "2026-12-11T10:00:00.000Z");

    // Internal same-origin navigation without new UTMs/click IDs must NOT overwrite last_touch.
    const s2 = classifyFirstTouchLastTouch(
      s1,
      {
        landing_page: "https://shop.example.com/checkout",
        referrer: "https://shop.example.com/guide",
      },
      { nowImpl: t2 }
    );
    assert.equal(s2.first_touch.utm_source, "chatgpt.com");
    assert.equal(s2.last_touch.utm_source, "chatgpt.com");
    assert.equal(s2.last_touch.landing_page, "https://shop.example.com/guide");

    // New paid retargeting click updates last_touch while leaving first_touch intact.
    const s3 = classifyFirstTouchLastTouch(
      s2,
      {
        utm_source: "meta",
        utm_medium: "paid_social",
        fbclid: "IwAR_retarget",
        landing_page: "https://shop.example.com/offer",
      },
      { nowImpl: t3 }
    );
    assert.equal(s3.first_touch.utm_source, "chatgpt.com");
    assert.equal(s3.first_touch.ai_assistant, "chatgpt");
    assert.equal(s3.last_touch.utm_source, "meta");
    assert.equal(s3.last_touch.fbclid, "IwAR_retarget");
    assert.equal(s3.last_touch.captured_at, "2026-12-11T12:00:00.000Z");
  });

  it("handles direct first visits and external referrers cleanly", () => {
    const s1 = classifyFirstTouchLastTouch(null, { landing_page: "https://shop.example.com/" });
    assert.equal(s1.first_touch.landing_page, "https://shop.example.com/");
    assert.equal(s1.last_touch.landing_page, "https://shop.example.com/");

    const s2 = classifyFirstTouchLastTouch(s1, {
      landing_page: "https://shop.example.com/compare",
      referrer: "https://www.perplexity.ai/search/vyg",
    });
    assert.equal(s2.first_touch.landing_page, "https://shop.example.com/");
    assert.equal(s2.last_touch.ai_assistant, "perplexity");
    assert.equal(s2.last_touch.referrer, "https://www.perplexity.ai/search/vyg");

    const unchanged = classifyFirstTouchLastTouch(s2, null);
    assert.deepEqual(unchanged, s2);
  });

  it("persists first_touch and last_touch across pixel instances sharing storage", async () => {
    const storage = createMemoryStorage();
    let tick = 0;
    const times = [
      "2026-12-11T08:00:00.000Z",
      "2026-12-11T08:02:00.000Z",
      "2026-12-11T09:00:00.000Z",
    ];
    const nowImpl = () => new Date(times[Math.min(tick, times.length - 1)]);

    const p1 = createVygPixel({
      endpoint: "https://hook.vyg.app/custom/wh_persist",
      brandId: "brand_store",
      storage,
      navigatorObj: { globalPrivacyControl: false },
      nowImpl,
      fetchImpl: async () => ({ ok: true, status: 200 }),
      sendBeaconImpl: null,
    });

    await p1.pageView({
      url: "https://store.example.com/?utm_source=perplexity.ai&utm_medium=referral",
      title: "Home",
    });

    tick = 1;
    await p1.pageView({
      url: "https://store.example.com/cart",
      referrer: "https://store.example.com/",
      title: "Cart",
    });

    // Simulate reload with a fresh pixel instance reading the same storage.
    tick = 2;
    const p2 = createVygPixel({
      endpoint: "https://hook.vyg.app/custom/wh_persist",
      brandId: "brand_store",
      storage,
      navigatorObj: { globalPrivacyControl: false },
      nowImpl,
      fetchImpl: async () => ({ ok: true, status: 200 }),
      sendBeaconImpl: null,
    });

    await p2.pageView({
      url: "https://store.example.com/checkout?utm_source=google&gclid=G_win",
      title: "Checkout",
    });

    const attr = p2.getAttribution();
    assert.equal(attr.first_touch.utm_source, "perplexity.ai");
    assert.equal(attr.first_touch.ai_assistant, "perplexity");
    assert.equal(attr.last_touch.utm_source, "google");
    assert.equal(attr.last_touch.gclid, "G_win");
  });

  it("recovers cleanly from corrupt JSON stored in backing storage", async () => {
    const storage = createMemoryStorage();
    storage.setItem("vyg_pixel_attr_v1", "{not-valid-json");

    const pixel = createVygPixel({
      storage,
      navigatorObj: { globalPrivacyControl: false },
    });

    assert.deepEqual(pixel.getAttribution(), {
      first_touch: null,
      last_touch: null,
      updated_at: null,
    });

    await pixel.pageView({ url: "https://shop.example.com/?utm_source=email" });
    assert.equal(pixel.getAttribution().first_touch.utm_source, "email");
  });
});

describe("@vyg/pixel Meta CAPI event_id and canonical event building", () => {
  it("generates URL-safe Meta CAPI event_id matching @vyg/events format", () => {
    const id1 = newMetaEventId("Purchase");
    const id2 = newMetaEventId("Purchase");
    const idDefault = newMetaEventId();
    const idSanitized = newMetaEventId("  Add To Cart!! ");
    const idFallback = newMetaEventId("!!!");

    assert.match(id1, /^purchase_[0-9a-f]{24}$/);
    assert.equal(encodeURIComponent(id1), id1);
    assert.notEqual(id1, id2);
    assert.match(idDefault, /^vyg_[0-9a-f]{24}$/);
    assert.match(idSanitized, /^add_to_cart_[0-9a-f]{24}$/);
    assert.match(idFallback, /^vyg_[0-9a-f]{24}$/);
  });

  it("builds canonical { type, event_id, data } events with event_key leading inside data", () => {
    const pixel = createVygPixel({
      brandId: "brand_42",
      siteKey: "shop.example.com",
      storage: createMemoryStorage(),
      navigatorObj: { globalPrivacyControl: false },
      nowImpl: () => new Date("2026-12-11T15:00:00.000Z"),
    });

    const sharedId = pixel.newMetaEventId("purchase");
    const evt = pixel.buildEvent(
      "purchase",
      { order_id: "ord_77", value: 149.0, currency: "USD" },
      { eventId: sharedId }
    );

    assert.deepEqual(Object.keys(evt), ["type", "event_id", "data"]);
    assert.equal(evt.type, "purchase");
    assert.equal(evt.event_id, sharedId);
    assert.equal(Object.keys(evt.data)[0], "event_key");
    assert.equal(evt.data.event_key, sharedId);
    assert.equal(evt.data.brand_id, "brand_42");
    assert.equal(evt.data.site_key, "shop.example.com");
    assert.equal(evt.data.occurred_at, "2026-12-11T15:00:00.000Z");
    assert.match(evt.data.anonymous_id, /^vyg_aid_[0-9a-f]{24}$/);
    assert.equal(evt.data.order_id, "ord_77");
    assert.equal(evt.data.value, 149.0);
  });

  it("normalizes email and phone in identify() and attaches current attribution", async () => {
    const captured = [];
    const pixel = createVygPixel({
      endpoint: "/api/vyg-events",
      storage: createMemoryStorage(),
      navigatorObj: { globalPrivacyControl: false },
      fetchImpl: async (_url, init) => {
        captured.push(JSON.parse(init.body));
        return { ok: true, status: 202 };
      },
      sendBeaconImpl: null,
    });

    await pixel.pageView({
      url: "https://brand.example.com/?utm_source=claude.ai&utm_medium=referral",
    });

    const res = await pixel.identify({
      email: "  Founder@Example.COM  ",
      phone: " +14155550199 ",
      user_id: "usr_42",
    });

    assert.equal(res.ok, true);
    assert.equal(res.status, 202);
    assert.equal(captured.length, 2);
    assert.equal(captured[1].type, "identify");
    assert.equal(captured[1].data.email, "founder@example.com");
    assert.equal(captured[1].data.phone, "+14155550199");
    assert.equal(captured[1].data.user_id, "usr_42");
    assert.equal(captured[1].data.attribution.first_touch.ai_assistant, "claude");
  });

  it("reads locationObj and documentObj defaults on zero-argument pageView() and supports custom pageView properties", async () => {
    const sent = [];
    const pixel = createVygPixel({
      endpoint: "/api/vyg-events",
      storage: createMemoryStorage(),
      navigatorObj: { globalPrivacyControl: false },
      locationObj: {
        href: "https://brand.example.com/compare/attribution?utm_source=gemini.google.com#top",
      },
      documentObj: {
        referrer: "https://gemini.google.com/app",
        title: "Attribution Guide",
        cookie: "_fbp=fb.1.1700000000.7777; other=ignore",
      },
      fetchImpl: async (_url, init) => {
        sent.push(JSON.parse(init.body));
        return { ok: true, status: 200 };
      },
      sendBeaconImpl: null,
    });

    const res = await pixel.pageView();
    assert.equal(res.ok, true);
    assert.equal(sent[0].data.page_path, "/compare/attribution");
    assert.equal(sent[0].data.page_title, "Attribution Guide");
    assert.equal(sent[0].data.ai_assistant, "gemini");
    assert.equal(sent[0].data._fbp, "fb.1.1700000000.7777");

    const customId = pixel.newMetaEventId("pageview");
    const res2 = await pixel.pageView({
      url: "/pricing?plan=pro#faq",
      title: "Pricing",
      eventId: customId,
      properties: { section: "hero" },
    });
    assert.equal(res2.eventId, customId);
    assert.equal(sent[1].data.page_path, "/pricing");
    assert.equal(sent[1].data.section, "hero");
  });
});

describe("@vyg/pixel transport reliability (sendBeacon + fetch keepalive fallback)", () => {
  it("uses navigator.sendBeacon first when available and returns transport: sendBeacon", async () => {
    const beaconCalls = [];
    let fetchCalled = false;

    const pixel = createVygPixel({
      endpoint: "https://hook.vyg.app/custom/wh_beacon",
      storage: createMemoryStorage(),
      navigatorObj: { globalPrivacyControl: false },
      sendBeaconImpl: (url, data) => {
        beaconCalls.push({ url, data });
        return true;
      },
      fetchImpl: async () => {
        fetchCalled = true;
        return { ok: true, status: 200 };
      },
    });

    const res = await pixel.track("add_to_cart", { sku: "SKU-1", price: 42 });
    assert.equal(res.ok, true);
    assert.equal(res.transport, "sendBeacon");
    assert.equal(beaconCalls.length, 1);
    assert.equal(beaconCalls[0].url, "https://hook.vyg.app/custom/wh_beacon");
    assert.equal(fetchCalled, false);

    const payloadText =
      typeof beaconCalls[0].data === "string"
        ? beaconCalls[0].data
        : await beaconCalls[0].data.text();
    const parsed = JSON.parse(payloadText);
    assert.equal(parsed.type, "add_to_cart");
    assert.equal(parsed.data.sku, "SKU-1");
  });

  it("falls back to fetch(..., { keepalive: true }) when sendBeacon returns false", async () => {
    const fetchCalls = [];
    const pixel = createVygPixel({
      endpoint: "https://hook.vyg.app/custom/wh_fallback",
      storage: createMemoryStorage(),
      navigatorObj: { globalPrivacyControl: false },
      sendBeaconImpl: () => false,
      fetchImpl: async (url, init) => {
        fetchCalls.push({ url, init });
        return { ok: true, status: 202 };
      },
    });

    const res = await pixel.track("checkout_started", { value: 120 });
    assert.equal(res.ok, true);
    assert.equal(res.transport, "fetch");
    assert.equal(res.status, 202);
    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0].init.method, "POST");
    assert.equal(fetchCalls[0].init.keepalive, true);
    assert.equal(fetchCalls[0].init.headers["content-type"], "application/json");
  });

  it("falls back to fetch keepalive when sendBeacon throws and never throws when fetch rejects", async () => {
    let fetchAttempted = false;
    const pixel = createVygPixel({
      endpoint: "https://hook.vyg.app/custom/wh_error",
      storage: createMemoryStorage(),
      navigatorObj: { globalPrivacyControl: false },
      sendBeaconImpl: () => {
        throw new Error("beacon blocked");
      },
      fetchImpl: async () => {
        fetchAttempted = true;
        throw new Error("offline");
      },
    });

    const res = await pixel.track("lead_created", { form: "hero" });
    assert.equal(fetchAttempted, true);
    assert.equal(res.ok, false);
    assert.equal(res.transport, "fetch");
    assert.match(String(res.error), /offline/);
  });

  it("no-ops safely when endpoint is unset, event name is blank, or storage throws", async () => {
    const brokenStorage = {
      getItem() {
        throw new Error("SecurityError");
      },
      setItem() {
        throw new Error("QuotaExceededError");
      },
    };

    const pixel = createVygPixel({
      endpoint: "",
      storage: brokenStorage,
      navigatorObj: { globalPrivacyControl: false },
    });

    const skipped = await pixel.pageView({ url: "https://example.com/?utm_source=meta" });
    assert.equal(skipped.ok, false);
    assert.equal(skipped.skipped, true);
    assert.equal(skipped.reason, "endpoint_unset");

    // In-memory fallback still retained attribution despite storage throwing!
    assert.equal(pixel.getAttribution().first_touch.utm_source, "meta");

    const invalidTrack = await pixel.track("   ");
    assert.equal(invalidTrack.ok, false);
    assert.equal(invalidTrack.skipped, true);
    assert.equal(invalidTrack.reason, "invalid_event_name");

    // Circular object passed to track never throws.
    const circular = {};
    circular.self = circular;
    const pixelWithEndpoint = createVygPixel({
      endpoint: "/api/vyg-events",
      storage: createMemoryStorage(),
      fetchImpl: async () => ({ ok: true, status: 200 }),
      sendBeaconImpl: null,
    });
    const serErr = await pixelWithEndpoint.track("weird", circular);
    assert.equal(serErr.ok, false);
    assert.equal(serErr.reason, "serialization_error");
  });

  it("handles missing transport cleanly without throwing", async () => {
    const pixel = createVygPixel({
      endpoint: "/api/vyg-events",
      storage: createMemoryStorage(),
      sendBeaconImpl: null,
      fetchImpl: null,
    });

    const res = await pixel.track("ping", { ok: true });
    assert.equal(res.ok, false);
    assert.equal(res.transport, "none");
    assert.equal(res.reason, "no_transport");
  });
});

describe("@vyg/pixel browser IIFE (browser.js) and ESM/CJS parity", () => {
  const EXPECTED_EXPORTS = [
    "classifyFirstTouchLastTouch",
    "createVygPixel",
    "detectAiReferral",
    "gateAdIdentifiers",
    "isGpcSignaled",
    "newMetaEventId",
    "parseAttributionParams",
  ];

  const EXPECTED_PIXEL_METHODS = [
    "buildEvent",
    "getAttribution",
    "identify",
    "isGpcEnabled",
    "newMetaEventId",
    "pageView",
    "setConsent",
    "track",
  ];

  it("exposes identical exports across index.mjs, index.cjs, and window.VygPixel in browser.js", () => {
    assert.deepEqual(Object.keys(esmApi).sort(), EXPECTED_EXPORTS);
    assert.deepEqual(Object.keys(cjsApi).sort(), EXPECTED_EXPORTS);

    const browserSource = readFileSync(join(REPO_ROOT, "browser.js"), "utf8");
    const sandbox = {
      URL,
      URLSearchParams,
      Blob,
      console,
      navigator: { globalPrivacyControl: false },
      location: { href: "https://brand.example.com/" },
      document: { referrer: "", title: "Home", cookie: "" },
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;

    vm.runInNewContext(browserSource, sandbox, { filename: "browser.js" });
    assert.ok(sandbox.VygPixel, "window.VygPixel must be defined");
    assert.deepEqual(Object.keys(sandbox.VygPixel).sort(), EXPECTED_EXPORTS);

    const esmPixel = esmApi.createVygPixel({ storage: createMemoryStorage() });
    const cjsPixel = cjsApi.createVygPixel({ storage: createMemoryStorage() });
    const browserPixel = sandbox.VygPixel.createVygPixel({ storage: createMemoryStorage() });

    assert.deepEqual(Object.keys(esmPixel).sort(), EXPECTED_PIXEL_METHODS);
    assert.deepEqual(Object.keys(cjsPixel).sort(), EXPECTED_PIXEL_METHODS);
    assert.deepEqual(Object.keys(browserPixel).sort(), EXPECTED_PIXEL_METHODS);
  });

  it("runs browser.js IIFE end-to-end with GPC, AI referral detection, and declarative auto-pageview", async () => {
    const browserSource = readFileSync(join(REPO_ROOT, "browser.js"), "utf8");
    const beacons = [];
    const store = createMemoryStorage();

    const attrs = {
      "data-endpoint": "/api/vyg-events",
      "data-brand-id": "brand_browser",
      "data-auto-pageview": "true",
    };

    const sandbox = {
      URL,
      URLSearchParams,
      Blob,
      console,
      localStorage: store,
      navigator: {
        globalPrivacyControl: true,
        sendBeacon(url, payload) {
          beacons.push({ url, payload });
          return true;
        },
      },
      location: {
        href: "https://brand.example.com/pricing?utm_source=chatgpt.com&fbclid=IwAR_should_strip",
      },
      document: {
        referrer: "",
        title: "Pricing",
        cookie: "_fbp=fb.1.1700000000.1234",
        currentScript: {
          getAttribute(name) {
            return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
          },
        },
      },
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;

    vm.runInNewContext(browserSource, sandbox, { filename: "browser.js" });

    assert.ok(sandbox.vygPixel, "declarative data-endpoint should create window.vygPixel");
    assert.equal(beacons.length, 1);
    assert.equal(beacons[0].url, "/api/vyg-events");

    const text =
      typeof beacons[0].payload === "string"
        ? beacons[0].payload
        : await beacons[0].payload.text();
    const sentEvent = JSON.parse(text);

    assert.equal(sentEvent.type, "page_viewed");
    assert.equal(sentEvent.data.brand_id, "brand_browser");
    assert.equal(sentEvent.data.utm_source, "chatgpt.com");
    assert.equal(sentEvent.data.ai_assistant, "chatgpt");
    assert.equal(sentEvent.data.privacy.gpc, true);
    assert.equal(sentEvent.data.fbclid, undefined);
    assert.equal(sentEvent.data._fbp, undefined);
  });

  it("produces matching outputs between ESM and CJS helpers", () => {
    const url = "https://shop.example.com/?utm_source=perplexity.ai&gclid=G42&ttclid=T42";
    assert.deepEqual(
      esmApi.parseAttributionParams(url),
      cjsApi.parseAttributionParams(url)
    );
    assert.deepEqual(
      esmApi.detectAiReferral({ referrer: "", utmSource: "chatgpt.com" }),
      cjsApi.detectAiReferral({ referrer: "", utmSource: "chatgpt.com" })
    );
    assert.deepEqual(
      esmApi.gateAdIdentifiers({ utm_source: "meta", fbclid: "fb1", _fbp: "p1" }, { gpc: true }),
      cjsApi.gateAdIdentifiers({ utm_source: "meta", fbclid: "fb1", _fbp: "p1" }, { gpc: true })
    );
    assert.equal(
      esmApi.isGpcSignaled({ globalPrivacyControl: true }),
      cjsApi.isGpcSignaled({ globalPrivacyControl: true })
    );
  });
});

describe("@vyg/pixel packaging, zero-dependency, and hard VYG policy gates", () => {
  const files = walkFiles(REPO_ROOT);

  it("ships zero runtime dependencies and zero node:* imports in browser/JS entry points", () => {
    const pkg = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8"));
    assert.deepEqual(pkg.dependencies, {});

    for (const entry of ["index.mjs", "index.cjs", "browser.js"]) {
      const source = readFileSync(join(REPO_ROOT, entry), "utf8");
      assert.equal(/node:[a-z]+/i.test(source), false, `${entry} must not import node:* builtins`);
    }
  });

  it("npm pack --dry-run includes only the intended published package files", () => {
    const out = execFileSync("npm", ["pack", "--dry-run", "--json"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
    });
    const parsed = JSON.parse(out);
    assert.ok(Array.isArray(parsed) && parsed.length === 1);
    const packedPaths = parsed[0].files.map((f) => f.path).sort();
    assert.deepEqual(packedPaths, [
      "CHANGELOG.md",
      "LICENSE",
      "README.md",
      "browser.js",
      "index.cjs",
      "index.d.ts",
      "index.mjs",
      "package.json",
    ]);
  });

  it("contains zero em dashes or en dashes anywhere in the repository", () => {
    const violations = [];
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      if (text.includes("\u2014") || text.includes("\u2013")) {
        violations.push(relative(REPO_ROOT, file));
      }
    }
    assert.deepEqual(violations, []);
  });

  it("never uses CDP or customer data platform anywhere in the repository", () => {
    const violations = [];
    for (const file of files) {
      const rel = relative(REPO_ROOT, file);
      if (rel === "tests/vyg-pixel.test.mjs") {
        continue;
      }
      const text = readFileSync(file, "utf8");
      if (/\bCDP\b/i.test(text) || /customer\s+data\s+platform/i.test(text)) {
        violations.push(rel);
      }
    }
    assert.deepEqual(violations, []);
  });

  it("never describes VYG Conversations as AI, a bot, a chatbot, or automated", () => {
    const violations = [];
    const forbidden =
      /\b(?:ai[- ]powered|automated|chatbot|ai)\s+(?:vyg\s+)?conversations\b|\bconversations\s+(?:is|are)\s+(?:an?\s+)?(?:ai|bot|chatbot|automated)\b/i;
    for (const file of files) {
      const rel = relative(REPO_ROOT, file);
      if (rel === "tests/vyg-pixel.test.mjs") {
        continue;
      }
      const text = readFileSync(file, "utf8");
      if (forbidden.test(text)) {
        violations.push(rel);
      }
    }
    assert.deepEqual(violations, []);
  });

  it("never contains unapproved legacy brand claims", () => {
    const violations = [];
    const forbiddenClaims = [
      /550\+\s*brands/i,
      /\$455M/i,
      /22M\s+conversations/i,
      /pay\s+only\s+on\s+recovered\s+sales/i,
    ];
    for (const file of files) {
      const rel = relative(REPO_ROOT, file);
      if (rel === "tests/vyg-pixel.test.mjs") {
        continue;
      }
      const text = readFileSync(file, "utf8");
      for (const re of forbiddenClaims) {
        if (re.test(text)) {
          violations.push(`${rel} (${re.source})`);
        }
      }
    }
    assert.deepEqual(violations, []);
  });

  it("contains zero hardcoded secret-like key or token patterns", () => {
    const violations = [];
    const secretPattern =
      /(?:["']?[a-zA-Z0-9_]*(?:_key|_secret|_token)["']?\s*[:=]\s*["'][A-Za-z0-9_-]{24,}["']|\b(?:ghp|gho|sk_live|sk_test|whsec)_[A-Za-z0-9]{16,}\b)/;
    for (const file of files) {
      const rel = relative(REPO_ROOT, file);
      if (rel === "tests/vyg-pixel.test.mjs") {
        continue;
      }
      const text = readFileSync(file, "utf8");
      if (secretPattern.test(text)) {
        violations.push(rel);
      }
    }
    assert.deepEqual(violations, []);
  });

  it("includes all required VYG ecosystem cross-links and support contact in README.md", () => {
    const readme = readFileSync(join(REPO_ROOT, "README.md"), "utf8");
    const requiredUrls = [
      "https://www.vyg.ai/attribution",
      "https://www.vyg.ai/mcp",
      "https://www.vyg.ai/compare/best-meta-capi-and-server-side-tracking-platforms",
      "https://www.vyg.ai/compare/best-triple-whale-and-northbeam-alternatives",
      "https://www.vyg.ai/tools/stack-consolidation-calculator",
      "https://github.com/voyagemobile/vyg-events",
      "https://github.com/voyagemobile/vyg-starters",
      "https://github.com/voyagemobile/vyg-mcp",
      "https://api.vyg.app/mcp",
      "service@vyg.ai",
    ];
    for (const url of requiredUrls) {
      assert.ok(readme.includes(url), `README.md missing required link or contact: ${url}`);
    }
  });

  it("declares every exported function and VygPixel method in index.d.ts", () => {
    const dts = readFileSync(join(REPO_ROOT, "index.d.ts"), "utf8");
    for (const fnName of [
      "createVygPixel",
      "parseAttributionParams",
      "detectAiReferral",
      "isGpcSignaled",
      "gateAdIdentifiers",
      "newMetaEventId",
      "classifyFirstTouchLastTouch",
    ]) {
      assert.ok(
        dts.includes(`export declare function ${fnName}`),
        `index.d.ts missing declaration for ${fnName}`
      );
    }
    for (const methodName of [
      "pageView(",
      "track(",
      "identify(",
      "getAttribution(",
      "setConsent(",
      "isGpcEnabled(",
      "buildEvent(",
      "newMetaEventId(",
    ]) {
      assert.ok(dts.includes(methodName), `index.d.ts missing method ${methodName}`);
    }
  });
});
