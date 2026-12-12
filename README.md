# `@vyg/pixel`

Official zero-dependency, GPC-aware first-party browser and TypeScript/JavaScript pixel SDK (dual ESM + CommonJS + standalone `<script>` IIFE `browser.js`) for capturing clean attribution, AI assistant referrals, consent-gated ad click IDs, and Meta CAPI deduplicated conversion events into **VYG Profiles** (`$0/mo` ClickHouse customer data warehouse), **6-model multi-touch attribution**, **Email** (`$25/mo` with dedicated IP + `$5/10,000` prepaid sends), **SMS** (`$200/mo` + `$0.009/SMS`, `$0.021/MMS`), **durable n8n-powered Workflows**, and **trained human-agent Conversations**.

- **Zero runtime dependencies:** Works natively in browsers, Next.js Client Components, Vite, Webflow, Framer, Shopify storefronts, Cloudflare Workers, and Node.js 18+ with zero Node polyfills.
- **Global Privacy Control (GPC) and consent gating built in:** Detects `navigator.globalPrivacyControl === true` and strictly strips ad click identifiers (`fbclid`, `gclid`, `wbraid`, `gbraid`, `ttclid`, `msclkid`, `_fbp`, `_fbc`) when GPC is active or cookie consent is declined, while keeping privacy-safe UTM and page attribution intact.
- **AI referral classification (even with stripped `Referer`):** Detects `ChatGPT`, `Claude`, `Perplexity`, `Gemini`, `Copilot`, and `Grok` visits from either `document.referrer` or `utm_source` (such as `?utm_source=chatgpt.com` when browsers strip `Referer`).
- **First-touch and last-touch state persistence:** Preserves initial first-touch attribution across internal clicks, updates last-touch only on new external attribution signals, and purges stored ad IDs immediately if consent is later revoked via `setConsent`.
- **Meta CAPI shared `event_id` pairing:** Generates URL-safe `<prefix>_<24-hex>` event IDs matching [`@vyg/events`](https://github.com/voyagemobile/vyg-events) so browser `fbq` events and server Conversions API payloads deduplicate cleanly across Meta's 48-hour window.
- **Resilient browser transport:** Uses `navigator.sendBeacon` when available with automatic `fetch(..., { keepalive: true })` fallback and never throws in the browser runtime.

---

## Install

Install directly from GitHub today (live now, zero build step):

```bash
npm install github:voyagemobile/vyg-pixel
```

Install from the npm registry:

```bash
npm install @vyg/pixel
```

Supports ESM (`import { createVygPixel } from "@vyg/pixel"`), CommonJS (`const { createVygPixel } = require("@vyg/pixel")`), standalone browser IIFE (`@vyg/pixel/browser` / `browser.js`), and bundled TypeScript declarations (`index.d.ts`).

---

## 1. Quickstart: Next.js App Router (`"use client"`)

Track SPA route changes in Next.js App Router while forwarding browser events to your first-party route handler (which signs and relays events server-side with [`@vyg/events`](https://github.com/voyagemobile/vyg-events)):

```tsx
"use client";

import { useEffect, useMemo } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { createVygPixel } from "@vyg/pixel";

export function VygPixelTracker() {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const pixel = useMemo(
    () =>
      createVygPixel({
        endpoint: "/api/vyg-events",
        brandId: process.env.NEXT_PUBLIC_VYG_BRAND_ID,
        respectGpc: true,
      }),
    []
  );

  useEffect(() => {
    const query = searchParams?.toString();
    const url = `${window.location.origin}${pathname}${query ? `?${query}` : ""}`;
    pixel.pageView({ url, title: document.title, referrer: document.referrer });
  }, [pixel, pathname, searchParams]);

  return null;
}
```

---

## 2. Drop-In `<script>` for Webflow, Framer, and Shopify (`browser.js`)

Host `browser.js` on your own domain or CDN and load it in Webflow (`Site Settings -> Custom Code -> Head Code`) or Framer (`End of <head> tag`). The standalone IIFE attaches `window.VygPixel` with zero build tools required:

```html
<script src="/assets/vyg-pixel-browser.js" defer></script>
<script>
  window.addEventListener("DOMContentLoaded", function () {
    var pixel = window.VygPixel.createVygPixel({
      endpoint: "/api/vyg-events",
      brandId: "your-brand-id",
      respectGpc: true,
    });

    pixel.pageView();

    document.addEventListener("submit", function (event) {
      var form = event.target;
      if (!form || form.tagName !== "FORM") return;
      var emailInput = form.querySelector('input[type="email"], input[name="email"]');
      if (emailInput && emailInput.value) {
        pixel.identify({ email: emailInput.value });
      }
      pixel.track("lead_submitted", {
        form_name: form.getAttribute("name") || form.id || "website_form",
      });
    });
  });
</script>
```

Or use declarative attributes on `browser.js` to auto-initialize `window.vygPixel` and send an automatic `pageView()`:

```html
<script
  src="/assets/vyg-pixel-browser.js"
  data-endpoint="/api/vyg-events"
  data-brand-id="your-brand-id"
  data-auto-pageview="true"
  defer
></script>
```

---

## 3. GPC Enforcement & Cookie Consent Gating

`@vyg/pixel` respects Global Privacy Control (`navigator.globalPrivacyControl === true`) by default (`respectGpc: true`). When GPC is signaled or cookie consent is declined, `gateAdIdentifiers` strictly strips paid ad identifiers (`fbclid`, `gclid`, `wbraid`, `gbraid`, `ttclid`, `msclkid`, `_fbp`, `_fbc`, `fbp`, `fbc`) from stored attribution and outgoing events while retaining privacy-safe UTM parameters, AI referral classification, and page context:

```ts
import { createVygPixel, gateAdIdentifiers, isGpcSignaled } from "@vyg/pixel";

const pixel = createVygPixel({
  endpoint: "/api/vyg-events",
  respectGpc: true,
  cookieConsent: false, // Decline ad IDs until visitor accepts consent banner
});

if (pixel.isGpcEnabled() || isGpcSignaled()) {
  console.log("GPC active: ad click identifiers are automatically stripped.");
}

// Update consent live when your CMP banner fires:
pixel.setConsent({ ads: true, analytics: true, cookieConsent: true });

// Revoking consent immediately scrubs any previously stored ad IDs from storage:
pixel.setConsent(false);

// Standalone helper:
const safeParams = gateAdIdentifiers(
  {
    utm_source: "meta",
    utm_campaign: "spring_launch",
    fbclid: "IwAR0example",
    gclid: "Cj0KCQexample",
    _fbp: "fb.1.1700000000.1234567890",
  },
  { gpc: true, cookieConsent: true }
);
// -> { utm_source: "meta", utm_campaign: "spring_launch" }
```

---

## 4. Meta CAPI Shared `event_id` Pairing with `@vyg/events`

Generate a shared URL-safe `event_id` in the browser with `newMetaEventId("purchase")`, pass it to both Meta's browser pixel (`fbq`) and `@vyg/pixel`, and forward the exact same `event_id` to your server route running [`@vyg/events`](https://github.com/voyagemobile/vyg-events) so Meta deduplicates conversions cleanly within its 48-hour window:

```ts
// Browser checkout handler
import { createVygPixel, newMetaEventId } from "@vyg/pixel";

const pixel = createVygPixel({ endpoint: "/api/vyg-events" });

export async function recordCheckoutConversion(order: { id: string; value: number; currency: string }) {
  const sharedEventId = newMetaEventId("purchase");
  // Format: "purchase_<24-hex>" (URL-safe, matches @vyg/events)

  if (typeof window !== "undefined" && typeof (window as any).fbq === "function") {
    (window as any).fbq(
      "track",
      "Purchase",
      { value: order.value, currency: order.currency },
      { eventID: sharedEventId }
    );
  }

  await pixel.track(
    "purchase",
    { order_id: order.id, value: order.value, currency: order.currency },
    { eventId: sharedEventId }
  );

  // Also pass `sharedEventId` to your checkout API so server-side @vyg/events uses:
  // vyg.sendEvent({ type: "purchase", eventId: sharedEventId, eventKey: sharedEventId, data: ... })
  return sharedEventId;
}
```

---

## 5. AI Assistant Referral Detection (`ChatGPT`, `Claude`, `Perplexity`, `Gemini`, `Copilot`, `Grok`)

Modern browsers and privacy policies frequently strip the HTTP `Referer` header when shoppers click links inside AI assistants. `@vyg/pixel` classifies visits from both `document.referrer` and `utm_source` automatically:

```ts
import { detectAiReferral, parseAttributionParams } from "@vyg/pixel";

// Works even when Referer is completely stripped:
const fromUtm = detectAiReferral({
  referrer: "",
  utmSource: "chatgpt.com",
});
// -> { assistant: "chatgpt", provider: "openai", label: "ChatGPT", matchedBy: "utm_source", matchedValue: "chatgpt.com" }

// Works from standard referrer headers too:
const fromRef = detectAiReferral({
  referrer: "https://www.perplexity.ai/search/best-attribution-stack",
});
// -> { assistant: "perplexity", provider: "perplexity", label: "Perplexity", matchedBy: "referrer", matchedValue: "perplexity.ai" }

// Automatically attached during URL parsing:
const params = parseAttributionParams("https://example.com/pricing?utm_source=claude.ai&utm_medium=referral");
// -> { utm_source: "claude.ai", utm_medium: "referral", ai_referral: { assistant: "claude", ... }, ai_assistant: "claude" }
```

---

## 6. Connect to VYG MCP (`https://api.vyg.app/mcp`)

Once first-party pixel events flow into VYG's `$0/mo` ClickHouse customer data warehouse, connect Claude, ChatGPT, Claude Code, Cursor, Codex, or Grok over **VYG MCP** (`https://api.vyg.app/mcp`, OAuth 2.1 + PKCE + DCR + CIMD across 34 live scopes) to compare 6-model multi-touch attribution, inspect AI referral traffic, audit Meta CAPI readiness, and draft paused Email, SMS, or Workflow automations:

```bash
# Claude Code
claude mcp add --transport http vyg https://api.vyg.app/mcp

# Codex
codex mcp add vyg --url https://api.vyg.app/mcp && codex mcp login vyg
```

Or install the validated 5-skill Claude Plugin from [`voyagemobile/vyg-mcp`](https://github.com/voyagemobile/vyg-mcp):

```bash
/plugin install vyg --marketplace voyagemobile/vyg-mcp
```

---

## API Reference

- `createVygPixel(config)` returns `{ pageView, track, identify, getAttribution, setConsent, isGpcEnabled, buildEvent, newMetaEventId }`
  - `config`: `{ endpoint?, brandId?, siteKey?, storage?, storageKey?, anonymousIdKey?, respectGpc?, consentState?, cookieConsent?, navigatorObj?, locationObj?, documentObj?, sendBeaconImpl?, fetchImpl?, nowImpl? }`
- `parseAttributionParams(urlOrSearch, options?)` extracts `utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`, `fbclid`, `gclid`, `wbraid`, `gbraid`, `ttclid`, `msclkid`, plus `ai_referral` and `ai_assistant`
- `detectAiReferral({ referrer, utmSource })` classifies `chatgpt`, `claude`, `perplexity`, `gemini`, `copilot`, and `grok` visits from referrer or `utm_source`
- `isGpcSignaled(navigatorObj?)` checks `navigator.globalPrivacyControl` safely across browser and SSR runtimes
- `gateAdIdentifiers(params, { gpc, cookieConsent, consentState })` strips paid ad click IDs and Meta browser cookies when GPC is active or cookie consent is declined
- `newMetaEventId(prefix?)` creates a URL-safe `<prefix>_<24-hex>` shared Meta CAPI `event_id`
- `classifyFirstTouchLastTouch(existing, incoming, options?)` maintains clean first-touch and last-touch attribution state without overwriting first-touch or clobbering last-touch on internal clicks

---

## VYG Platform Notes

- **Customer Data Warehouse (`$0/mo`):** VYG Profiles stores website visitors, buyers, B2B accounts, and server events in ClickHouse free (`$0/mo`) with no contact-tier or MTU fees.
- **Email (`$25/mo` + `$5/10,000`):** LIVE dedicated-IP Email (`$25/mo` with dedicated IP + `$5` per 10,000 prepaid sends).
- **SMS (`$200/mo` + `$0.009/SMS`, `$0.021/MMS`):** LIVE compliant SMS and MMS.
- **Workflows:** LIVE durable n8n-powered event-driven Workflows.
- **Conversations:** VYG Conversations is operated strictly by trained human agents (real people, never AI, bots, or chatbots).

---

## Guides & Free Marketer Tools

- **Ecommerce & Attribution Guides:** [SMS for Ecommerce](https://www.vyg.ai/sms-for-ecommerce) | [Email Marketing for Ecommerce](https://www.vyg.ai/email-marketing-for-ecommerce) | [Abandoned Cart Recovery](https://www.vyg.ai/abandoned-cart-recovery) | [6-Model Multi-Touch Attribution](https://www.vyg.ai/attribution)
- **Free Tools, Templates & Open Pricing Index:** [Email & SMS ROI Calculator](https://www.vyg.ai/tools/email-and-sms-roi-calculator) | [SMS Marketing Templates](https://www.vyg.ai/templates/sms-marketing) | [Email Marketing Templates](https://www.vyg.ai/templates/email-marketing) | [2026 Email & SMS Pricing Index](https://www.vyg.ai/research/2026-email-and-sms-pricing-index)

---

## Ecosystem Links & Support

- **Standalone `@vyg/events` Server SDK (MIT, Dual ESM + CJS):** [https://github.com/voyagemobile/vyg-events](https://github.com/voyagemobile/vyg-events)
- **VYG Starters (10 Runnable Node/TS Templates & 2026 Benchmarks):** [https://github.com/voyagemobile/vyg-starters](https://github.com/voyagemobile/vyg-starters)
- **VYG MCP Server & Claude Plugin (`ai.vyg/mcp`):** [https://github.com/voyagemobile/vyg-mcp](https://github.com/voyagemobile/vyg-mcp)
- **6-Model Multi-Touch Attribution Hub:** [https://www.vyg.ai/attribution](https://www.vyg.ai/attribution)
- **VYG MCP Hub & Playbooks:** [https://www.vyg.ai/mcp](https://www.vyg.ai/mcp)
- **Meta CAPI & Server-Side Tracking Platforms:** [https://www.vyg.ai/compare/best-meta-capi-and-server-side-tracking-platforms](https://www.vyg.ai/compare/best-meta-capi-and-server-side-tracking-platforms)
- **Triple Whale & Northbeam Alternatives:** [https://www.vyg.ai/compare/best-triple-whale-and-northbeam-alternatives](https://www.vyg.ai/compare/best-triple-whale-and-northbeam-alternatives)
- **15-Tool Stack Savings Calculator:** [https://www.vyg.ai/tools/stack-consolidation-calculator](https://www.vyg.ai/tools/stack-consolidation-calculator)
- **Contact & Support:** `service@vyg.ai`
