export type AiAssistantName =
  | "chatgpt"
  | "claude"
  | "perplexity"
  | "gemini"
  | "copilot"
  | "grok";

export type AiReferralProvider =
  | "openai"
  | "anthropic"
  | "perplexity"
  | "google"
  | "microsoft"
  | "xai";

export interface AiReferralMatch {
  assistant: AiAssistantName;
  provider: AiReferralProvider;
  label: string;
  matchedBy: "referrer" | "utm_source";
  matchedValue: string;
}

export interface DetectAiReferralInput {
  referrer?: string | null;
  utmSource?: string | null;
  utm_source?: string | null;
}

export interface ParsedAttributionParams {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_term?: string;
  utm_content?: string;
  fbclid?: string;
  gclid?: string;
  wbraid?: string;
  gbraid?: string;
  ttclid?: string;
  msclkid?: string;
  ai_referral: AiReferralMatch | null;
  ai_assistant: AiAssistantName | null;
}

export interface ParseAttributionOptions {
  referrer?: string | null;
}

export type CookieConsentValue = boolean | "granted" | "denied" | "declined" | "rejected" | string | null;

export interface ConsentStateObject {
  ads?: boolean | "granted" | "denied";
  marketing?: boolean | "granted" | "denied";
  analytics?: boolean | "granted" | "denied";
  ad_storage?: "granted" | "denied";
  analytics_storage?: "granted" | "denied";
  cookieConsent?: CookieConsentValue;
  [key: string]: unknown;
}

export type ConsentStateValue = ConsentStateObject | "granted" | "denied" | "declined" | null;

export interface GateAdIdentifiersOptions {
  gpc?: boolean;
  cookieConsent?: CookieConsentValue;
  consentState?: ConsentStateValue;
}

export interface AttributionTouch {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_term?: string;
  utm_content?: string;
  fbclid?: string;
  gclid?: string;
  wbraid?: string;
  gbraid?: string;
  ttclid?: string;
  msclkid?: string;
  _fbp?: string;
  _fbc?: string;
  ai_referral?: AiReferralMatch | null;
  ai_assistant?: AiAssistantName | string | null;
  landing_page?: string;
  page_url?: string;
  referrer?: string;
  captured_at: string;
  [key: string]: unknown;
}

export interface AttributionState {
  first_touch: AttributionTouch | null;
  last_touch: AttributionTouch | null;
  updated_at: string | null;
}

export interface ClassifyAttributionOptions {
  nowImpl?: () => number | Date;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface NavigatorLike {
  globalPrivacyControl?: boolean | string | number;
  sendBeacon?: (url: string, data?: BodyInit | null) => boolean;
}

export interface LocationLike {
  href?: string;
  pathname?: string;
  search?: string;
}

export interface DocumentLike {
  referrer?: string;
  title?: string;
  cookie?: string;
}

export interface VygPixelConfig {
  endpoint?: string | null;
  brandId?: string | null;
  siteKey?: string | null;
  storage?: StorageLike | null;
  storageKey?: string;
  anonymousIdKey?: string;
  respectGpc?: boolean;
  consentState?: ConsentStateValue;
  cookieConsent?: CookieConsentValue;
  navigatorObj?: NavigatorLike | null;
  locationObj?: LocationLike | null;
  documentObj?: DocumentLike | null;
  sendBeaconImpl?: ((url: string, data?: BodyInit | null) => boolean) | null;
  fetchImpl?: typeof fetch | null;
  nowImpl?: (() => number | Date) | null;
}

export interface VygPixelPrivacyStatus {
  gpc: boolean;
  cookieConsent: CookieConsentValue | undefined;
  consentState: ConsentStateValue | undefined;
  adIdentifiersAllowed: boolean;
}

export interface VygPixelEventOptions {
  eventId?: string;
  eventKey?: string;
}

export interface VygPixelPageViewOverrides extends VygPixelEventOptions {
  url?: string;
  referrer?: string;
  title?: string;
  cookies?: string | Record<string, string>;
  properties?: Record<string, unknown>;
}

export interface VygPixelEventBody {
  type: string;
  event_id: string;
  data: {
    event_key: string;
    brand_id?: string;
    site_key?: string;
    occurred_at: string;
    anonymous_id: string;
    privacy: {
      gpc: boolean;
      ad_identifiers_allowed: boolean;
    };
    attribution: {
      first_touch: AttributionTouch | null;
      last_touch: AttributionTouch | null;
    };
    [key: string]: unknown;
  };
}

export interface VygPixelDispatchResult {
  ok: boolean;
  skipped: boolean;
  reason?: string;
  transport: "sendBeacon" | "fetch" | "none";
  status: number | null;
  eventId: string;
  event: VygPixelEventBody | null;
  error?: string;
}

export type SetConsentInput =
  | boolean
  | "granted"
  | "denied"
  | "declined"
  | (ConsentStateObject & { consentState?: ConsentStateValue });

export interface VygPixel {
  pageView(overrides?: VygPixelPageViewOverrides): Promise<VygPixelDispatchResult>;
  track(
    eventName: string,
    properties?: Record<string, unknown>,
    options?: VygPixelEventOptions
  ): Promise<VygPixelDispatchResult>;
  identify(
    traits?: Record<string, unknown>,
    options?: VygPixelEventOptions
  ): Promise<VygPixelDispatchResult>;
  getAttribution(): AttributionState;
  setConsent(next: SetConsentInput): VygPixelPrivacyStatus;
  isGpcEnabled(): boolean;
  buildEvent(
    type: string,
    properties?: Record<string, unknown>,
    options?: VygPixelEventOptions
  ): VygPixelEventBody;
  newMetaEventId(prefix?: string): string;
}

export declare function createVygPixel(config?: VygPixelConfig): VygPixel;
export declare function parseAttributionParams(
  urlOrSearch: string | URL | URLSearchParams | null | undefined,
  options?: ParseAttributionOptions
): ParsedAttributionParams;
export declare function detectAiReferral(input?: DetectAiReferralInput): AiReferralMatch | null;
export declare function isGpcSignaled(navigatorObj?: NavigatorLike | null): boolean;
export declare function gateAdIdentifiers<T extends Record<string, unknown>>(
  params: T | null | undefined,
  options?: GateAdIdentifiersOptions
): Partial<T>;
export declare function newMetaEventId(prefix?: string): string;
export declare function classifyFirstTouchLastTouch(
  existing: Partial<AttributionState> | null | undefined,
  incoming: Record<string, unknown> | null | undefined,
  options?: ClassifyAttributionOptions
): AttributionState;
