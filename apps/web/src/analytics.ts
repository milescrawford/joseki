import type { AppConfig } from "./config";

/** Google Analytics, loaded only on the production site. Same events as the old app. */
const MEASUREMENT_ID = "G-DTQMKL3MKF";
declare global {
  interface Window { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void }
}

export function initAnalytics(config: AppConfig) {
  if (config.stage !== "prod" || window.gtag) return;
  window.dataLayer = window.dataLayer || [];
  window.gtag = function gtag() {
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer!.push(arguments);
  };
  window.gtag("js", new Date());
  window.gtag("config", MEASUREMENT_ID);
  const s = document.createElement("script");
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtag/js?id=${MEASUREMENT_ID}`;
  document.head.appendChild(s);
}

export type AnalyticsEvent =
  | { name: "edit"; value: number }
  | { name: "move" }
  | { name: "practice"; label: "success" | "fail" }
  | { name: "logged_in" };

export function track(e: AnalyticsEvent) {
  if (!window.gtag) return;
  const params: Record<string, unknown> = { event_category: "joseki" };
  if ("value" in e) params.value = e.value;
  if ("label" in e) params.event_label = e.label;
  window.gtag("event", e.name, params);
}
