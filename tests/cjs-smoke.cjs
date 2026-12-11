"use strict";

const assert = require("node:assert/strict");
const cjs = require("../index.cjs");

async function main() {
  const esm = await import("../index.mjs");

  const expectedExports = [
    "classifyFirstTouchLastTouch",
    "createVygPixel",
    "detectAiReferral",
    "gateAdIdentifiers",
    "isGpcSignaled",
    "newMetaEventId",
    "parseAttributionParams",
  ];

  assert.deepEqual(Object.keys(cjs).sort(), expectedExports);
  assert.deepEqual(Object.keys(esm).sort(), expectedExports);

  assert.equal(cjs.isGpcSignaled({ globalPrivacyControl: true }), true);
  assert.equal(cjs.isGpcSignaled({ globalPrivacyControl: false }), false);

  const ai = cjs.detectAiReferral({ referrer: "", utmSource: "chatgpt.com" });
  assert.equal(ai.assistant, "chatgpt");
  assert.equal(ai.matchedBy, "utm_source");

  const parsed = cjs.parseAttributionParams(
    "https://shop.example.com/?utm_source=meta&fbclid=fb_1&gclid=g_1&ttclid=tt_1"
  );
  assert.equal(parsed.utm_source, "meta");
  assert.equal(parsed.fbclid, "fb_1");

  const gated = cjs.gateAdIdentifiers(parsed, { gpc: true });
  assert.equal(gated.utm_source, "meta");
  assert.equal(gated.fbclid, undefined);
  assert.equal(gated.gclid, undefined);
  assert.equal(gated.ttclid, undefined);

  const metaId = cjs.newMetaEventId("purchase");
  assert.match(metaId, /^purchase_[0-9a-f]{24}$/);

  const store = new Map();
  const storage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, v),
  };

  let fetchedBody = null;
  const pixel = cjs.createVygPixel({
    endpoint: "/api/vyg-events",
    brandId: "brand_cjs",
    storage,
    navigatorObj: { globalPrivacyControl: false },
    sendBeaconImpl: () => false,
    fetchImpl: async (_url, init) => {
      fetchedBody = JSON.parse(init.body);
      return { ok: true, status: 200 };
    },
  });

  assert.deepEqual(
    Object.keys(pixel).sort(),
    [
      "buildEvent",
      "getAttribution",
      "identify",
      "isGpcEnabled",
      "newMetaEventId",
      "pageView",
      "setConsent",
      "track",
    ]
  );

  const res = await pixel.pageView({
    url: "https://shop.example.com/landing?utm_source=perplexity.ai&gclid=G_cjs",
  });
  assert.equal(res.ok, true);
  assert.equal(res.transport, "fetch");
  assert.equal(fetchedBody.type, "page_viewed");
  assert.equal(fetchedBody.data.ai_assistant, "perplexity");
  assert.equal(fetchedBody.data.gclid, "G_cjs");

  console.log("cjs-smoke: PASS (" + expectedExports.join(",") + ")");
}

main().catch((err) => {
  console.error("cjs-smoke: FAIL", err);
  process.exit(1);
});
