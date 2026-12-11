import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

import * as esm from "../index.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const browserSource = readFileSync(join(REPO_ROOT, "browser.js"), "utf8");

async function main() {
  const storeMap = new Map();
  const beaconPayloads = [];
  const fetchPayloads = [];

  const sandbox = {
    URL,
    URLSearchParams,
    Blob,
    console,
    localStorage: {
      getItem: (k) => (storeMap.has(k) ? storeMap.get(k) : null),
      setItem: (k, v) => storeMap.set(k, String(v)),
      removeItem: (k) => storeMap.delete(k),
    },
    navigator: {
      globalPrivacyControl: false,
      sendBeacon: (url, payload) => {
        beaconPayloads.push({ url, payload });
        return true;
      },
    },
    location: {
      href: "https://shop.example.com/start?utm_source=chatgpt.com&fbclid=IwAR_browser",
    },
    document: {
      referrer: "",
      title: "Start",
      cookie: "_fbp=fb.1.1700000000.4242; _fbc=fb.1.1700000000.IwAR_browser",
    },
    fetch: async (url, init) => {
      fetchPayloads.push({ url, init });
      return { ok: true, status: 200 };
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;

  vm.runInNewContext(browserSource, sandbox, { filename: "browser.js" });

  assert.ok(sandbox.VygPixel, "window.VygPixel must be attached by browser.js");
  assert.deepEqual(
    Object.keys(sandbox.VygPixel).sort(),
    Object.keys(esm).sort()
  );

  const pixel = sandbox.VygPixel.createVygPixel({
    endpoint: "/api/vyg-events",
    brandId: "brand_vm",
  });

  const pv = await pixel.pageView();
  assert.equal(pv.ok, true);
  assert.equal(pv.transport, "sendBeacon");
  assert.equal(beaconPayloads.length, 1);

  const attr = pixel.getAttribution();
  assert.equal(attr.first_touch.ai_assistant, "chatgpt");
  assert.equal(attr.first_touch.fbclid, "IwAR_browser");
  assert.equal(attr.first_touch._fbp, "fb.1.1700000000.4242");

  // Revoke consent and verify ad IDs are scrubbed immediately.
  pixel.setConsent(false);
  const gatedAttr = pixel.getAttribution();
  assert.equal(gatedAttr.first_touch.utm_source, "chatgpt.com");
  assert.equal(gatedAttr.first_touch.fbclid, undefined);
  assert.equal(gatedAttr.first_touch._fbp, undefined);

  // Exercise fetch keepalive fallback when sendBeacon returns false.
  sandbox.navigator.sendBeacon = () => false;
  const eventId = pixel.newMetaEventId("purchase");
  assert.match(eventId, /^purchase_[0-9a-f]{24}$/);

  const trk = await pixel.track("purchase", { value: 79, currency: "USD" }, { eventId });
  assert.equal(trk.ok, true);
  assert.equal(trk.transport, "fetch");
  assert.equal(fetchPayloads.length, 1);
  assert.equal(fetchPayloads[0].init.keepalive, true);
  assert.equal(JSON.parse(fetchPayloads[0].init.body).event_id, eventId);

  console.log("browser-smoke: PASS (window.VygPixel + sendBeacon + fetch fallback + consent scrub)");
}

main().catch((err) => {
  console.error("browser-smoke: FAIL", err);
  process.exit(1);
});
