import { AnalyticsBrowser } from "@segment/analytics-next";

// Check if we're in the browser environment
const isClient = typeof window !== "undefined";

// Disable analytics in development
const isProduction = process.env.NODE_ENV === "production";

// Create or get the analytics instance
// NOTE: NEXT_PUBLIC_SEGMENT_WRITE_KEY is acceptable for browser-side analytics.
// Segment write keys are designed for client-side usage. However, ensure you have
// Segment workspace security configured to prevent unauthorized data submission.
export const analytics =
  isClient && isProduction
    ? AnalyticsBrowser.load({
        writeKey: process.env.NEXT_PUBLIC_SEGMENT_WRITE_KEY || "",
      })
    : null;

// Helper function to track page views
export const trackPageView = (url: string) => {
  if (analytics) {
    analytics.page(url);
  }
};

// Helper function to identify users
/**
 * @deprecated Use PostHog identification in AnalyticsProvider for new work.
 * This Segment identify helper is kept for backward compatibility.
 */
export const identifyUser = (
  email: string,
  traits?: Record<string, unknown>
) => {
  if (analytics) {
    analytics.identify(email, traits);
  }
};

// Helper function to track custom events
export const trackEvent = (
  event: string,
  properties?: Record<string, unknown>
) => {
  if (analytics) {
    analytics.track(event, properties);
  }
};
