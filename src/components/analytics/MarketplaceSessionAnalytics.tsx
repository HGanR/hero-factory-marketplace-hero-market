"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { trackSiteEvent } from "@/lib/analytics/site-analytics-client";

// Anonymous views are collected only for the verified public marketing pages.
// Home retains its existing LandingSiteAnalytics instrumentation.
const publicMarketingPaths = new Set([
  "/smart-trust",
  "/digital-sovereignty",
  "/ai-agent-services",
  "/for-realtors",
  "/for-salon-professionals",
  "/for-insurance-brokers",
  "/for-transportation-services",
  "/for-tax-professionals",
  "/for-barbershops",
  "/for-mechanics"
]);

function hasMarketplaceSessionCookie(): boolean {
  if (typeof document === "undefined") return false;
  return document.cookie.includes("auth-token=") || document.cookie.includes("admin-token=");
}

/**
 * Tracks authenticated marketplace activity and anonymous public marketing page views.
 */
export function MarketplaceSessionAnalytics() {
  const pathname = usePathname();
  const lastPathRef = useRef<string | null>(null);

  useEffect(() => {
    if (!pathname || pathname === lastPathRef.current) return;
    const authenticated = hasMarketplaceSessionCookie();
    if (!authenticated && !publicMarketingPaths.has(pathname)) return;
    lastPathRef.current = pathname;
    void trackSiteEvent({
      path: pathname,
      eventType: "page_view",
      metadata: {
        eventName: authenticated ? "marketplace.session.page_view" : "public_marketing.page_view",
        source: authenticated ? "authenticated_session" : "public_marketing",
        route: pathname,
        label: authenticated ? "Authenticated page view" : "Public marketing page view",
      },
    });
  }, [pathname]);

  return null;
}
