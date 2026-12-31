// src/app/page.tsx - Register, Login, Welcome menu (Admin, Consultations, etc.)
"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { landingCtaMetadata, LANDING_HOME_SITE_EVENTS } from "@/lib/analytics/landing-site-event-metadata";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ChevronRight, Eye, EyeOff, ShieldCheck, Fingerprint, Monitor, TrendingUp, Bot, Landmark, Boxes, Globe, GraduationCap, Youtube, CalendarDays, FileText, Menu, X, Mic, Compass } from "lucide-react";
import { LandingParallaxDepth } from "@/components/landing/LandingParallaxDepth";
import { LandingAmbientChips } from "@/components/landing/LandingAmbientChips";
import { LandingRotatingTagline } from "@/components/landing/LandingRotatingTagline";
import { LandingHeroEnhancements } from "@/components/landing/LandingHeroEnhancements";
import { LandingHomeScrollSections } from "@/components/landing/LandingHomeScrollSections";
import { LandingRevenueMarketingSection } from "@/components/landing/LandingRevenueMarketingSection";
import { LandingCommunityVideo } from "@/components/landing/LandingCommunityVideo";
import { LandingSiteAnalytics } from "@/components/landing/LandingSiteAnalytics";
import { trackSiteEvent } from "@/lib/analytics/site-analytics-client";

const LandingParticleCloud = dynamic(
  () =>
    import("@/components/landing/LandingParticleCloud").then(
      (m) => m.LandingParticleCloud,
    ),
  { ssr: false },
);

const LandingParticleBackground = dynamic(
  () =>
    import("@/components/landing/LandingParticleBackground").then(
      (m) => m.LandingParticleBackground,
    ),
  { ssr: false },
);


import { getSpatialBuilding } from
  "@/components/landing/spatial-building-registry";
import { LandingConsultationPanel } from "@/components/landing/LandingConsultationPanel";
import { LANDING_SERVICE_DETAILS } from "@/components/landing/landing-service-details";
import { landingExplanationHref, landingTownHref } from "@/lib/troo-world/landing-destination";

const SpatialBuildingCanvas = dynamic(
  () => import("@/components/landing/SpatialBuildingCanvas")
    .then(m => m.SpatialBuildingCanvas),
  { ssr: false }
);

const SpatialBuildingView = dynamic(
  () => import("@/components/landing/SpatialBuildingCanvas")
    .then(m => m.SpatialBuildingView),
  { ssr: false }
);

const RealityChatBot = dynamic(
  () => import("@/components/landing/RealityChatBot"),
  { ssr: false },
);

const ELECTRIC_BLUE = "#00D1FF";
// Introduction supplied by TROOTHHURTZ; preserve native YouTube playback controls.
const LANDING_YOUTUBE_INTRO_ID = "9Er1WhXrQy4";
const LANDING_YOUTUBE_INTRO_URL = `https://youtube.com/shorts/${LANDING_YOUTUBE_INTRO_ID}?feature=share`;

/** Internal path only — used with `/?returnTo=` after AuthGate redirect. */
function sanitizeReturnTo(raw: string | null | undefined): string | null {
  if (raw == null || typeof raw !== "string") return null;
  let s = raw.trim();
  if (!s) return null;
  try {
    s = decodeURIComponent(s);
  } catch {
    return null;
  }
  s = s.trim();
  if (!s.startsWith("/") || s.startsWith("//")) return null;
  if (s.includes("://")) return null;
  const noHash = s.split("#")[0]?.trim();
  return noHash || null;
}

// Keep the query-driven auth handling in its own Suspense boundary so the
// public introduction and gateway content can render without client navigation.
function LandingAuthQuery({
  setRequestedAuth,
  setReturnToSafe,
}: {
  setRequestedAuth: (value: string | null) => void;
  setReturnToSafe: (value: string | null) => void;
}) {
  const searchParams = useSearchParams();
  const requestedAuth = searchParams.get("auth");
  const returnToSafe = sanitizeReturnTo(searchParams.get("returnTo"));
  useEffect(() => {
    setRequestedAuth(requestedAuth);
    setReturnToSafe(returnToSafe);
  }, [requestedAuth, returnToSafe, setRequestedAuth, setReturnToSafe]);
  return null;
}

function HomePageContent({verseAvailable=false,versePreviewLogin=false}:{verseAvailable?:boolean;versePreviewLogin?:boolean}) {
  const router = useRouter();
  const [requestedAuth, setRequestedAuth] = useState<string | null>(null);
  const [returnToSafe, setReturnToSafe] = useState<string | null>(null);
  const [showStartArrow, setShowStartArrow] = useState(true);
 const [authOpen,setAuthOpen]=useState(false);
 const [portal,setPortal]=useState(0);
 const [hoverPortal,setHoverPortal]=useState<number|null>(null);
 const displayedPortal=hoverPortal ?? portal;
 useEffect(() => {
   if (new URLSearchParams(window.location.search).get("service") === "consultations") {
     setPortal(12);
     setHoverPortal(null);
     const frame = requestAnimationFrame(() => document.getElementById("landing-explanation-card")?.scrollIntoView({ block: "center" }));
     return () => cancelAnimationFrame(frame);
   }
 }, []);
 const pointerPosition=useRef<{x:number;y:number}|null>(null);
 const [realityOpen,setRealityOpen]=useState(0);
  const [isRegistering, setIsRegistering] = useState(true);
  useEffect(() => {
    if (requestedAuth !== "register" && requestedAuth !== "login") return;
    setAuthOpen(true);
 setIsRegistering(requestedAuth === "register");
    const frame = requestAnimationFrame(() => document.getElementById("hero-auth")?.scrollIntoView({ block: "start" }));
    return () => cancelAnimationFrame(frame);
  }, [requestedAuth]);
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [phone, setPhone] = useState("");
  const [smsConsent, setSmsConsent] = useState(false);
  const [skipperEmailConsent, setSkipperEmailConsent] = useState(false);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [showNavigationMenu, setShowNavigationMenu] = useState(false);
  const navigationButton = useRef<HTMLButtonElement>(null);
  const [showWelcomeMenu, setShowWelcomeMenu] = useState(false);
  const [showDemosMenu, setShowDemosMenu] = useState(false);

  function closeNavigationMenu() {
    setShowNavigationMenu(false);
    setShowWelcomeMenu(false);
    setShowDemosMenu(false);
  }

  function trackLandingCta(
    eventName: string,
    source: string,
    label: string,
    targetHref?: string,
    eventType: "page_view" | "button_click" | "conversion_intent" | "outbound_paypal" | "agent_interaction" = "button_click",
    extra?: Record<string, unknown>,
  ) {
    void trackSiteEvent({
      path: "/",
      eventType,
      metadata: {
        ...landingCtaMetadata({
          eventName,
          source,
          route: "/",
          label,
          targetHref: targetHref ?? null,
        }),
        ...(extra ?? {}),
      },
    });
  }

  useEffect(() => {
    try {
      const hasUser = !!localStorage.getItem("user");
      const hasAdmin = localStorage.getItem("adminLoggedIn") === "true";
      setIsLoggedIn(hasUser || hasAdmin);
    } catch {
      setIsLoggedIn(false);
    }
  }, []);

  /** If AuthGate sent us here with `?returnTo=` but the user is already signed in (dashboard-style session), continue to the target. */
  useEffect(() => {
    if (!returnToSafe || (versePreviewLogin && requestedAuth === "login")) return;
    try {
      const hasUser = !!localStorage.getItem("user");
      const hasAdmin = localStorage.getItem("adminLoggedIn") === "true";
      if (hasUser || hasAdmin) {
        window.location.replace(returnToSafe);
      }
    } catch {
      /* ignore */
    }
  }, [returnToSafe, requestedAuth, versePreviewLogin]);

  useEffect(() => {
    if (!showNavigationMenu) return;
    function handleClickOutside(event: PointerEvent) {
      if (event.target instanceof Element &&
          !event.target.closest(".landing-navigation-menu")) {
        setShowNavigationMenu(false);
        setShowWelcomeMenu(false);
        setShowDemosMenu(false);
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setShowNavigationMenu(false);
      setShowWelcomeMenu(false);
      setShowDemosMenu(false);
      navigationButton.current?.focus();
    }
    document.addEventListener("pointerdown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("pointerdown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [showNavigationMenu]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/marketplace/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          email,
          username,
          phone: phone.trim() || undefined,
          smsConsent,
          skipperEmailConsent,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error);
      } else {
        setMessage(data.message);
        setEmail("");
        setUsername("");
        setPhone("");
        setSmsConsent(false);
        setSkipperEmailConsent(false);
      }
    } catch {
      setError("Registration failed");
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/marketplace/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ identifier, password }),
      });
      const text = await res.text();
      let data: { error?: string; user?: unknown };
      try {
        data = JSON.parse(text) as { error?: string; user?: unknown };
      } catch {
        setError(
          res.status >= 500
            ? `Login failed (server error ${res.status}).`
            : `Login failed (bad response, ${res.status}).`,
        );
        return;
      }
      if (!res.ok) {
        setError(data.error || `Login failed (${res.status})`);
      } else {
        localStorage.setItem("user", JSON.stringify(data.user));
        setIsLoggedIn(true);
        const next =
          returnToSafe ||
          sanitizeReturnTo(
            new URLSearchParams(typeof window !== "undefined" ? window.location.search : "").get(
              "returnTo",
            ),
          );
        // Hard navigation so Set-Cookie is applied before protected routes (matches AuthGate).
        window.location.href = next || "/dashboard";
      }
    } catch {
      setError("Login failed");
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    setLoading(true);
    setError("");
    setMessage("");
    try {
      await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
    } catch {}
    try {
      localStorage.removeItem("user");
      localStorage.removeItem("adminLoggedIn");
    } catch {}
    setIsLoggedIn(false);
    setLoading(false);
    router.push("/");
    router.refresh();
  };

  const portalIcons = [Youtube, Compass, Fingerprint, Monitor, TrendingUp, Bot, Landmark, Boxes, ShieldCheck, CalendarDays, Globe, GraduationCap, CalendarDays, FileText, Mic];
  const portals = [
  [
    "YouTube",
    "Watch our introductory video and discover the TROOTHHURTZ platform.",
    LANDING_YOUTUBE_INTRO_URL
  ],
  [
    "Where Do I Start?",
    "Turn your idea into a business with a clear path forward.",
    "/?auth=register"
  ],
  [
    "Sovereign ID",
    "Digital identity and verification",
    "/digital-sovereignty"
  ],
  [
    "Digital Trust & Smart Trust OS",
    "Establish, manage and administer your trust",
    "/smart-trust"
  ],
  [
    "Business Growth",
    "Marketing and revenue systems",
    "/revenue-os"
  ],
  [
    "AI Agent Studio",
    "Create agents, avatars and automation",
    "/ai-agent-services"
  ],
  [
    "Financial Readiness",
    "Organize financial records",
    "/financial-readiness"
  ],
  [
    "NFT Studio & Digital Assets",
    "Explore NFTs, Sovereign ID and Soulbound Tokens",
    "/dashboard/nft-studio"
  ],
  [
    "Seal Maker Studio",
    "Create distinctive seals and digital identity assets",
    "/seal-maker"
  ],
  [
    "Hosting & Virtual Events",
    "Host meetings, concerts and immersive events",
    "/troo-town/host-event"
  ],
  [
    "Digital Presence",
    "AI-powered websites",
    "/ai-agent-services"
  ],
  [
    "Education & Community",
    "Learn and connect",
    "/fiduciary-academy"
  ],
  [
    "Consultations",
    "Schedule a conversation about your goals",
    "/consultations"
  ],
  [
    "Mission Statement",
    "Discover the purpose behind our ecosystem",
    "/mission-statement"
  ],
  [
    "Recording Studio",
    "Explore Troo Town's recording studio and creative spaces",
    "/troo-town"
  ]
];
  const selectedService = portals[displayedPortal];
  const selectedDetail = LANDING_SERVICE_DETAILS[selectedService[0]];
  const selectedTownHref = landingTownHref(selectedService[0]);
  const selectedServiceHref = landingExplanationHref(selectedService[0], selectedService[2]);
  const selectedResource = selectedService[0] === "NFT Studio & Digital Assets"
    ? undefined
    : selectedDetail?.market ?? selectedDetail?.resource;
  const consultationSelected = selectedService[0] === "Consultations" && displayedPortal === portal;
  const selectedServiceLabel = selectedService[0] === "Where Do I Start?" ? "Begin Your Journey"
    : selectedService[0] === "YouTube" ? "Watch Video"
    : selectedService[0] === "Consultations" ? "All consultations"
    : selectedService[0] === "Mission Statement" ? "Explore our mission"
    : selectedService[0] === "NFT Studio & Digital Assets" ? "Open NFT Studio"
    : selectedService[0] === "Recording Studio" ? "Explore in Troo Town"
    : "Learn More";
 const LINK_PILL =
    "relative inline-flex items-center px-3 py-1 rounded-full border border-cyan-400 text-cyan-100 font-semibold " +
    "shadow-[0_0_10px_rgba(56,189,248,0.6)] hover:shadow-[0_0_16px_rgba(56,189,248,0.9)] " +
    "transition-all duration-200 hover:animate-pulse";

  return (
    <div className="landing-home-root min-h-screen relative overflow-x-hidden">
      <div className="absolute inset-0 z-0 bg-slate-950" aria-hidden="true" />
      <div
        className="absolute inset-0 z-0 bg-cover bg-center bg-no-repeat"
        style={{ backgroundImage: "radial-gradient(ellipse at 72% 35%, #18356a 0%, #17122f 32%, #050918 72%)" }}
        aria-hidden="true"
      />

      <div
        className="v6-city-horizon"
        aria-hidden="true"
      >
        <div className="v6-city-image" />
        <div className="v6-city-atmosphere" />
      </div>
      <LandingParallaxDepth />

      <Suspense fallback={null}>
        <LandingAuthQuery setRequestedAuth={setRequestedAuth} setReturnToSafe={setReturnToSafe} />
        <LandingSiteAnalytics />
      </Suspense>
      <div className="absolute inset-0 z-[2]">
        <LandingParticleBackground />
      </div>

      <div className="relative z-10">
        <nav className="spatial-nav relative z-50 flex items-center justify-between gap-3 px-4 sm:px-6 py-3 border-b border-white/10">
          <Link
            href="/troo-town"
            aria-label="TROOTHHURTZ™ — Explore Troo Town"
            className="flex items-center gap-2 text-white hover:text-cyan-400 transition-colors"
            onClick={() =>
              trackLandingCta(
                LANDING_HOME_SITE_EVENTS.HERO_BRAND,
                "landing_nav",
                "Hero Market logo",
                "/troo-town",
              )
            }
          >
            <span className="text-xl sm:text-2xl font-bold">TROOTHHURTZ™</span>
          </Link>
          <div className="relative landing-navigation-menu ml-auto shrink-0">
            <button
              type="button"
              ref={navigationButton}
              className={`${LINK_PILL} min-h-11 gap-2 px-4`}
              aria-label={showNavigationMenu ? "Close navigation menu" : "Open navigation menu"}
              aria-expanded={showNavigationMenu}
              aria-controls="landing-navigation-panel"
              onClick={() => {
                if (showNavigationMenu) closeNavigationMenu();
                else setShowNavigationMenu(true);
              }}
            >
              {showNavigationMenu ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
              <span>Menu</span>
            </button>
            <div
              id="landing-navigation-panel"
              hidden={!showNavigationMenu}
              className="absolute right-0 top-full mt-3 w-[min(22rem,calc(100vw-2rem))] max-h-[min(70vh,36rem)] overflow-y-auto overscroll-contain space-y-3 rounded-2xl border border-cyan-400/50 bg-slate-950/95 p-3 shadow-[0_0_28px_rgba(56,189,248,0.25)] backdrop-blur-xl"
            >
              <div className="grid grid-cols-2 gap-2">
                {[false, true].map(mode => (
                  <button
                    type="button"
                    key={String(mode)}
                    className={`${LINK_PILL} min-h-10 justify-center`}
                    onClick={() => {
                      setIsRegistering(mode);
                      setAuthOpen(true);
                      closeNavigationMenu();
                      requestAnimationFrame(() => document.getElementById("hero-auth")?.scrollIntoView({ block: "start" }));
                    }}
                  >
                    {mode ? "Register" : "Login"}
                  </button>
                ))}
              </div>
            {verseAvailable&&<nav aria-label="Choose your world" className="grid grid-cols-2 gap-2">
              <Link href="/troo-town" className={`${LINK_PILL} min-h-11 justify-center`} onClick={closeNavigationMenu}>TROO Town</Link>
              <Link href="/troo-verse" className={`${LINK_PILL} min-h-11 justify-center`} onClick={closeNavigationMenu}>TROO-VERSE</Link>
            </nav>}
            <div className="relative demos-menu">
              <button
                type="button"
                className={`${LINK_PILL} w-full min-h-10 justify-between cursor-pointer select-none`}
                onClick={() => {
                  setShowDemosMenu(!showDemosMenu);
                  setShowWelcomeMenu(false);
                  setShowStartArrow(false);
                }}
                aria-expanded={showDemosMenu}
                aria-controls="landing-demos-panel"
              >
                DEMOS <ChevronRight className={`h-4 w-4 transition-transform ${showDemosMenu ? "rotate-90" : ""}`} aria-hidden="true" />
              </button>
              {showDemosMenu && (
                <div
                  id="landing-demos-panel"
                  className="mt-2 flex flex-col gap-2 rounded-xl border border-white/10 p-3"
                >
                  <p className="px-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Choose industry
                  </p>
                  <Link
                    href="/for-realtors"
                    className={`${LINK_PILL} w-full justify-center`}
                    onClick={() => {
                      trackLandingCta(
                        LANDING_HOME_SITE_EVENTS.DEMOS_INDUSTRY_CTA,
                        "demos_menu",
                        "Realtors",
                        "/for-realtors",
                      );
                      closeNavigationMenu();
                    }}
                  >
                    Realtors
                  </Link>
                  <Link
                    href="/for-salon-professionals"
                    className={`${LINK_PILL} w-full justify-center`}
                    onClick={() => {
                      trackLandingCta(
                        LANDING_HOME_SITE_EVENTS.DEMOS_INDUSTRY_CTA,
                        "demos_menu",
                        "Salon professionals",
                        "/for-salon-professionals",
                      );
                      closeNavigationMenu();
                    }}
                  >
                    Salon Professionals
                  </Link>
                  <Link
                    href="/for-insurance-brokers"
                    className={`${LINK_PILL} w-full justify-center`}
                    onClick={() => {
                      trackLandingCta(
                        LANDING_HOME_SITE_EVENTS.DEMOS_INDUSTRY_CTA,
                        "demos_menu",
                        "Insurance",
                        "/for-insurance-brokers",
                      );
                      closeNavigationMenu();
                    }}
                  >
                    INSURANCE
                  </Link>
                  <Link
                    href="/for-transportation-services"
                    className={`${LINK_PILL} w-full justify-center`}
                    onClick={() => {
                      trackLandingCta(
                        LANDING_HOME_SITE_EVENTS.DEMOS_INDUSTRY_CTA,
                        "demos_menu",
                        "Transportation",
                        "/for-transportation-services",
                      );
                      closeNavigationMenu();
                    }}
                  >
                    TRANSPORTATION
                  </Link>
                  <Link
                    href="/for-tax-professionals"
                    className={`${LINK_PILL} w-full justify-center`}
                    onClick={() => {
                      trackLandingCta(
                        LANDING_HOME_SITE_EVENTS.DEMOS_INDUSTRY_CTA,
                        "demos_menu",
                        "Tax preparers",
                        "/for-tax-professionals",
                      );
                      closeNavigationMenu();
                    }}
                  >
                    TAX PREPARERS
                  </Link>
                  <Link
                    href="/for-barbershops"
                    className={`${LINK_PILL} w-full justify-center`}
                    onClick={() => {
                      trackLandingCta(
                        LANDING_HOME_SITE_EVENTS.DEMOS_INDUSTRY_CTA,
                        "demos_menu",
                        "Barbershops",
                        "/for-barbershops",
                      );
                      closeNavigationMenu();
                    }}
                  >
                    BARBERSHOPS
                  </Link>
                  <Link
                    href="/for-mechanics"
                    className={`${LINK_PILL} w-full justify-center`}
                    onClick={() => {
                      trackLandingCta(
                        LANDING_HOME_SITE_EVENTS.DEMOS_INDUSTRY_CTA,
                        "demos_menu",
                        "Auto specialist",
                        "/for-mechanics",
                      );
                      closeNavigationMenu();
                    }}
                  >
                    AUTO SPECIALIST
                  </Link>
                </div>
              )}
            </div>
            <div className="relative welcome-menu space-y-2">
              {showStartArrow && (
                <div
                  className="animate-neon-flicker animate-neon-pulse flex w-fit items-center gap-1 px-3 py-2 rounded-lg"
                  style={{
                    color: ELECTRIC_BLUE,
                    backgroundColor: "rgba(0, 209, 255, 0.12)",
                    border: `1px solid ${ELECTRIC_BLUE}`,
                    boxShadow: `0 0 12px rgba(0, 209, 255, 0.5)`,
                  }}
                  aria-hidden="true"
                >
                  <span className="text-sm font-bold uppercase tracking-wider">
                    Start here
                  </span>
                  <ChevronRight className="h-5 w-5" strokeWidth={2.5} />
                </div>
              )}
              <button
                type="button"
                className={`${LINK_PILL} w-full min-h-10 justify-between cursor-pointer select-none`}
                onClick={() => {
                  setShowWelcomeMenu(!showWelcomeMenu);
                  setShowDemosMenu(false);
                  setShowStartArrow(false);
                }}
                aria-expanded={showWelcomeMenu}
                aria-controls="landing-welcome-panel"
              >
                Welcome <ChevronRight className={`h-4 w-4 transition-transform ${showWelcomeMenu ? "rotate-90" : ""}`} aria-hidden="true" />
              </button>
              {showWelcomeMenu && (
                <div
                  id="landing-welcome-panel"
                  className="mt-2 flex flex-col gap-2 rounded-xl border border-white/10 p-3"
                >
                  <a
                    href="https://www.paypal.com/ncp/payment/F2TG6ELW8M2B4"
                    target="_blank"
                    rel="noreferrer"
                    className={`${LINK_PILL} w-full justify-center`}
                    onClick={() => {
                      trackLandingCta(
                        LANDING_HOME_SITE_EVENTS.WELCOME_JOIN_COMMUNITY_CLICK,
                        "welcome_menu",
                        "Join community",
                        "https://www.paypal.com/ncp/payment/F2TG6ELW8M2B4",
                      );
                      void trackSiteEvent({
                        path: "/",
                        eventType: "outbound_paypal",
                        metadata: {
                          ...landingCtaMetadata({
                            eventName: LANDING_HOME_SITE_EVENTS.WELCOME_PAYPAL_OUTBOUND,
                            source: "welcome_menu",
                            route: "/",
                            label: "Join community (PayPal)",
                            targetHref: "https://www.paypal.com/ncp/payment/F2TG6ELW8M2B4",
                          }),
                          destination: "paypal",
                          offerName: "community",
                          amountEstimate: "155",
                        },
                      });
                      closeNavigationMenu();
                      // Track that user clicked to join community
                      try {
                        localStorage.setItem("hasJoinedCommunity", "true");
                        localStorage.setItem(
                          "communityJoinedAt",
                          new Date().toISOString(),
                        );
                      } catch {}
                    }}
                  >
                    JOIN COMMUNITY
                  </a>
                  <a
                    href="https://opensea.io/item/polygon/0x7202cd71cb52ce0d71b9a13f2dacc4599b6cb13a/0"
                    target="_blank"
                    rel="noreferrer"
                    className={`${LINK_PILL} w-full justify-center`}
                    onClick={() => {
                      trackLandingCta(
                        LANDING_HOME_SITE_EVENTS.WELCOME_MENU_CTA,
                        "welcome_menu",
                        "Faster access (OpenSea)",
                        "https://opensea.io/item/polygon/0x7202cd71cb52ce0d71b9a13f2dacc4599b6cb13a/0",
                      );
                      closeNavigationMenu();
                    }}
                  >
                    Faster Access
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      trackLandingCta(
                        LANDING_HOME_SITE_EVENTS.WELCOME_MENU_CTA,
                        "welcome_menu",
                        "Consultations",
                        "/consultations",
                      );
                      closeNavigationMenu();
                      router.push("/consultations");
                    }}
                    className={`${LINK_PILL} w-full justify-center`}
                  >
                    Consultations
                  </button>
                  <Link
                    href="/digital-sovereignty"
                    className={`${LINK_PILL} w-full justify-center`}
                    onClick={() => {
                      trackLandingCta(
                        LANDING_HOME_SITE_EVENTS.WELCOME_MENU_CTA,
                        "welcome_menu",
                        "Digital Sovereignty",
                        "/digital-sovereignty",
                      );
                      closeNavigationMenu();
                    }}
                  >
                    Digital Sovereignty
                  </Link>
                  <Link
                    href="/meet/troothhurts-meets"
                    className={`${LINK_PILL} w-full justify-center`}
                    onClick={() => {
                      trackLandingCta(
                        LANDING_HOME_SITE_EVENTS.WELCOME_MENU_CTA,
                        "welcome_menu",
                        "Broadcasting",
                        "/meet/troothhurts-meets",
                      );
                      closeNavigationMenu();
                    }}
                  >
                    Broadcasting
                  </Link>
                  <Link
                    href="/ai-agent-services"
                    className={`${LINK_PILL} w-full justify-center`}
                    onClick={() => {
                      trackLandingCta(
                        LANDING_HOME_SITE_EVENTS.WELCOME_MENU_CTA,
                        "welcome_menu",
                        "AI Agency",
                        "/ai-agent-services",
                      );
                      closeNavigationMenu();
                    }}
                  >
                    AI Agency
                  </Link>
                  <Link
                    href="/grant-writing"
                    className={`${LINK_PILL} w-full justify-center`}
                    onClick={() => {
                      trackLandingCta(
                        LANDING_HOME_SITE_EVENTS.WELCOME_MENU_CTA,
                        "welcome_menu",
                        "Grant writing",
                        "/grant-writing",
                      );
                      closeNavigationMenu();
                    }}
                  >
                    Grant Writing
                  </Link>
                  <Link
                    href="/fiduciary-academy"
                    className={`${LINK_PILL} w-full justify-center`}
                    onClick={() => {
                      trackLandingCta(
                        LANDING_HOME_SITE_EVENTS.WELCOME_MENU_CTA,
                        "welcome_menu",
                        "Fiduciary Academy",
                        "/fiduciary-academy",
                      );
                      closeNavigationMenu();
                    }}
                  >
                    Fiduciary Academy
                  </Link>
                  <Link
                    href="/smart-trust"
                    className={`${LINK_PILL} w-full justify-center`}
                    onClick={() => {
                      trackLandingCta(
                        LANDING_HOME_SITE_EVENTS.WELCOME_MENU_CTA,
                        "welcome_menu",
                        "SMART TRUST™",
                        "/smart-trust",
                      );
                      closeNavigationMenu();
                    }}
                  >
                    SMART TRUST™
                  </Link>
                  <Link
                    href="/revenue-os"
                    className={`${LINK_PILL} w-full justify-center`}
                    data-track="welcome_menu_revenue_os"
                    onClick={() => {
                      trackLandingCta(
                        LANDING_HOME_SITE_EVENTS.WELCOME_MENU_CTA,
                        "welcome_menu",
                        "Revenue OS",
                        "/revenue-os",
                      );
                      closeNavigationMenu();
                      if (typeof window !== "undefined") {
                        try {
                          window.dispatchEvent(
                            new CustomEvent("heroMarket.analytics", {
                              detail: {
                                event: "welcome_menu_revenue_os_click",
                                path: "/revenue-os",
                              },
                            }),
                          );
                        } catch {
                          /* ignore */
                        }
                      }
                    }}
                  >
                    <span className="flex w-full items-center justify-center gap-2">
                      <span>Revenue OS</span>
                      <span className="rounded bg-cyan-500/20 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-cyan-300">
                        New
                      </span>
                    </span>
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      trackLandingCta(
                        LANDING_HOME_SITE_EVENTS.WELCOME_MENU_CTA,
                        "welcome_menu",
                        "Admin login",
                        "/admin",
                      );
                      closeNavigationMenu();
                      router.push("/admin");
                    }}
                    className={`${LINK_PILL} w-full justify-center`}
                  >
                    🔒 Admin Login
                  </button>
                  <div className="my-3 border-t border-white/10" />
                  <button
                    type="button"
                    onClick={async () => {
                      closeNavigationMenu();
                      await handleLogout();
                    }}
                    disabled={loading || !isLoggedIn}
                    className={`${LINK_PILL} w-full justify-center disabled:opacity-40 disabled:cursor-not-allowed`}
                    aria-disabled={loading || !isLoggedIn}
                    title={isLoggedIn ? "Log out" : "Not logged in"}
                  >
                    Logout
                  </button>
                </div>
              )}
            </div>
            </div>
          </div>
        </nav>
        {verseAvailable&&<div aria-label="Explore virtual worlds" className="mx-auto grid max-w-lg grid-cols-2 gap-2 px-4 py-3">
          <Link href="/troo-town" className="rounded-xl border border-cyan-300/60 bg-slate-950/80 px-3 py-3 text-center font-bold text-cyan-100">TROO Town</Link>
          <Link href="/troo-verse" className="rounded-xl border border-violet-300/70 bg-violet-950/70 px-3 py-3 text-center font-bold text-violet-100">TROO-VERSE</Link>
        </div>}

        <section aria-labelledby="landing-introduction-title" className="relative mx-auto max-w-[1500px] px-6 pt-6 pb-2 text-center sm:pt-8">
          <h1 id="landing-introduction-title" className="text-3xl sm:text-4xl xl:text-5xl font-bold tracking-tight text-white">
            Build Your Digital Empire
          </h1>
          <p className="mx-auto mt-3 max-w-4xl text-base sm:text-lg leading-relaxed text-slate-200">
            Build and grow your business with AI agents and automation, digital trust management, blockchain identity, financial readiness, digital assets and immersive virtual experiences.
          </p>
        </section>

        <section className="v4-hero-section relative mx-auto max-w-[1500px] px-5 py-4">
<div className="v4-layout">
<div className="v4-copy">
<details className="v4-welcome spatial-headline"><summary className="cursor-pointer text-cyan-100 font-semibold">Build. Automate. Own your future.</summary><p className="my-3 text-slate-200">Your digital trust ecosystem</p><button className={LINK_PILL} onClick={()=>setRealityOpen(v=>v+1)}>Enter Reality's office</button><Link className={LINK_PILL} href="/welcome-center">Welcome Center</Link></details>
<div key={displayedPortal} id="landing-explanation-card" className="v4-description" tabIndex={0} aria-label="Explanation Card"><span className="v72-plasma" aria-hidden="true">
{Array.from({length:12},(_,j)=><i key={j}
style={{
left:`${8+(j*37)%84}%`,
animationDelay:`-${j*.37}s`,
animationDuration:`${2.6+(j%5)*.45}s`
}}/>)}
</span>
<p className="text-cyan-300 tracking-widest text-xs">{selectedService[0] === "Where Do I Start?" ? "YOUR ENTREPRENEURIAL JOURNEY" : "DISCOVER YOUR POSSIBILITIES"}</p>
<h2 className="text-4xl xl:text-6xl font-bold text-white my-3">{selectedService[0]}</h2>
{selectedService[0] === "Where Do I Start?" ? (
  <div className="space-y-3 text-sm leading-relaxed text-slate-200 sm:text-base">
    <p>Every empire begins with an idea. Whether you&apos;re starting from scratch or expanding an existing business, we&apos;ll help you identify the resources, technology and strategy needed to bring your vision to life.</p>
    <ol className="list-decimal space-y-1 pl-5">
      <li>Identify your idea and business objectives.</li>
      <li>Discover your customers and develop your offer.</li>
      <li>Create your digital assets and business infrastructure.</li>
      <li>Build your AI workforce and automate operations.</li>
      <li>Launch, monetize and grow your business.</li>
    </ol>
    <p className="font-semibold text-cyan-100">You don&apos;t need to know every tool. You just need to know what you want to accomplish.</p>
  </div>
) : selectedDetail && selectedService[0] !== "Mission Statement" && selectedService[0] !== "Consultations" ? (
  <div className="space-y-3 text-sm leading-relaxed text-slate-200 sm:text-base">
    <p>{selectedDetail.overview}</p>
    <p><span className="font-semibold text-cyan-100">Who it helps: </span>{selectedDetail.audience}</p>
    <div>
      <p className="font-semibold text-cyan-100">Use cases</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">
        {selectedDetail.useCases.map(useCase => <li key={useCase}>{useCase}</li>)}
      </ul>
    </div>
    <p>{selectedDetail.benefit}</p>
    {selectedResource && (
      <a className="inline-block text-cyan-200 underline underline-offset-4 hover:text-white"
        href={selectedResource.href} target="_blank" rel="noopener noreferrer"
        onClick={() => trackLandingCta("gateway_service_click", "gateway_market", selectedResource.label, selectedResource.href)}>
        {selectedResource.label}
      </a>
    )}
  </div>
) : <p className="text-lg text-slate-200">{selectedService[1]}</p>}
{consultationSelected && <LandingConsultationPanel isLoggedIn={isLoggedIn} pillClass={LINK_PILL} />}
<div className="mt-5 flex flex-wrap items-center gap-2">
  {selectedTownHref && selectedTownHref !== selectedServiceHref && (
    <Link className={LINK_PILL} href={selectedTownHref}
      onClick={() => trackLandingCta("gateway_service_click", "gateway_town", selectedService[0], selectedTownHref)}>
      Explore in Troo Town
    </Link>
  )}
  <Link className={LINK_PILL} href={selectedServiceHref}
    onClick={() => trackLandingCta("gateway_service_click", "gateway", selectedService[0], selectedServiceHref)}>
    {selectedServiceLabel}
  </Link>
  {selectedService[0] === "Hosting & Virtual Events" && (
    <Link className={LINK_PILL} href={selectedService[2]}>Host an Event</Link>
  )}
  {selectedService[0] !== "Mission Statement" && <button className={LINK_PILL} onClick={() => setRealityOpen(v => v + 1)}>Ask Reality</button>}
</div></div>
</div>
<div className="v4-stage"
aria-label={`Explore ${portals.length} gateways`}
onPointerLeave={()=>{
      pointerPosition.current=null;
      setHoverPortal(null);
    }}>
<div className="v4-orbit" aria-hidden="true"/><div className="v4-orbit v4-orbit-two" aria-hidden="true"/>
{Array.from({length:48},(_,i)=><i key={i} aria-hidden="true" className="v4-star" style={{left:`${(i*37)%100}%`,top:`${(i*23)%100}%`,animationDelay:`-${i%7}s`}}/>)}
{portals.map((original,i)=>{
const active=i===portal;
const shownIndex=active?displayedPortal:i;
const p=portals[shownIndex];
const Icon=portalIcons[shownIndex];
const playingYouTubeCard=active && shownIndex===portal && p[0]==="YouTube";
const building=getSpatialBuilding(p[0]);const rank=(i-portal+portals.length)%portals.length-1;const angle=rank*2*Math.PI/(portals.length-1)-Math.PI/2;return <div key={original[0]} className={`v4-slot ${active?"v4-active":""} ${playingYouTubeCard?"v4-video-selected":""}`} style={{left:active?"50%":`${50+43*Math.cos(angle)}%`,top:active?"50%":`${50+43*Math.sin(angle)}%`,zIndex:active?20:5,transitionDelay:"0ms"}}><div className="v4-card" style={{animationDelay:`-${i*.43}s`}}><span className="v72-plasma" aria-hidden="true">
{Array.from({length:12},(_,j)=><i key={j}
style={{
left:`${8+(j*37)%84}%`,
animationDelay:`-${j*.37}s`,
animationDuration:`${2.6+(j%5)*.45}s`
}}/>)}
</span>
<button type="button"
aria-pressed={shownIndex===portal}
onPointerMove={e=>{
  if(e.pointerType!=="mouse" || ["YouTube", "Consultations"].includes(portals[portal][0])) return;
  const previous=pointerPosition.current;
  const next={x:e.clientX,y:e.clientY};

  if(previous &&
    Math.hypot(next.x-previous.x,next.y-previous.y)<8)
    return;

  pointerPosition.current=next;

  if(!active) setHoverPortal(i);
}}
onClick={e=>{
  pointerPosition.current={
    x:e.clientX,
    y:e.clientY
  };

  setPortal(active?displayedPortal:i);
  setHoverPortal(null);
}}
className="v4-select">
{playingYouTubeCard ? null : building ? (
  <div className="v5-building-frame">
    <Icon
      aria-hidden="true"
      className="v5-building-fallback"
    />
    <SpatialBuildingView
      key={building.modelUrl}
      url={building.modelUrl}
      active={active}
      phase={i * 0.71}
    />
  </div>
) : (
  <div className="v4-icon-frame"><Icon aria-hidden="true" className="v4-icon"/></div>
)}
<span>{p[0]}</span></button>
{playingYouTubeCard && (
  <div className="v4-youtube-player">
    <iframe
      title="TROOTHHURTZ introductory video"
      src={`https://www.youtube-nocookie.com/embed/${LANDING_YOUTUBE_INTRO_ID}?controls=1&playsinline=1&rel=0`}
      loading="lazy"
      referrerPolicy="strict-origin-when-cross-origin"
      allow="encrypted-media; picture-in-picture; fullscreen; web-share"
      allowFullScreen
    />
    <a className="text-xs font-semibold text-cyan-100 underline underline-offset-4"
      href={LANDING_YOUTUBE_INTRO_URL} target="_blank" rel="noopener noreferrer"
      onClick={() => trackLandingCta("gateway_service_click","gateway_video","Watch introductory video on YouTube", LANDING_YOUTUBE_INTRO_URL)}>
      Watch on YouTube
    </a>
  </div>
)}
{active&&<Link className={LINK_PILL} href={landingTownHref(p[0]) ?? p[2]} onClick={()=>trackLandingCta("gateway_service_click","gateway",p[0],landingTownHref(p[0]) ?? p[2])}>{p[0]==="YouTube"?"Watch Video":p[0]==="Where Do I Start?"?"Begin Your Journey":p[0]==="NFT Studio & Digital Assets"?"Open NFT Studio":landingTownHref(p[0])?"Explore in Troo Town":"Learn More"}</Link>}</div></div>})}
</div></div>
<div className="v4-pagination flex items-center justify-center gap-4"><button className={LINK_PILL} onClick={()=>{setHoverPortal(null);setPortal(v=>(v+portals.length-1)%portals.length)}} aria-label="Previous gateway">←</button><span className="text-cyan-100">{displayedPortal+1} / {portals.length}</span><button className={LINK_PILL} onClick={()=>{setHoverPortal(null);setPortal(v=>(v+1)%portals.length)}} aria-label="Next gateway">→</button></div>
<style jsx global>{`
.v4-layout{display:grid;grid-template-columns:minmax(240px, .65fr) minmax(0,1.35fr);align-items:center;gap:24px;min-height:580px}
.v4-copy{padding:20px;display:grid;gap:40px}.v4-welcome{max-width:340px;padding:16px;border:1px solid #52cfff88;border-radius:16px;background:#11213b99}.v4-description{animation:v4-in .65s ease both;min-height:250px}.spatial-headline{animation:v4-in .8s ease both}.spatial-nav{animation:v4-nav .8s ease both}

.v5-building-frame{
  position:relative;
  width:100%;
  min-height:86px;
  border-radius:12px;
  background:radial-gradient(
    ellipse at center,
    #2375ad33,
    transparent 72%
  );
}
.v5-building-fallback{
  position:absolute;
  width:24px;
  height:24px;
  left:8px;
  top:8px;
  opacity:.35;
  color:#a4faff;
}
.v4-active .v5-building-frame{
  min-height:190px;
}
.v4-card{
  border-width:2px!important;
}
.v4-card:hover{
  border-color:#b8faff;
}

/* City artwork floats behind the first screen, independent of document height. */
.v6-city-horizon{
  position:absolute;
  left:0;
  right:0;
  top:clamp(96px,16svh,176px);
  height:clamp(460px,86svh,880px);
  overflow:hidden;
  pointer-events:none;
  z-index:1;
  isolation:isolate;
  mask-image:linear-gradient(to bottom,transparent 0%,#000 16%,#000 70%,transparent 100%);
}

.v6-city-image{
  position:absolute;
  inset:0;
  background-image:url('/images/landing/troo-town-horizon.webp');
  background-size:cover;
  background-repeat:no-repeat;
  background-position:center center;
  opacity:.86;
  filter:brightness(.78) saturate(1.12);
}

.v6-city-atmosphere{
  position:absolute;
  inset:0;
  background:radial-gradient(ellipse at 72% 48%,#0c183814,#080e2233 78%);
}

.v4-stage .v4-card{
  position:relative;
  transform-style:preserve-3d;
  border:2px solid #72d9ff;
  background:
    linear-gradient(
      135deg,
      #8cdbff22 0%,
      transparent 35%
    ),
    linear-gradient(
      145deg,
      #21496de8,
      #11132fe8
    );
  box-shadow:
    0 0 18px #00aaff66,
    0 7px 0 #112b49,
    0 9px 0 #42c8ff55,
    0 15px 24px #0008,
    inset 0 0 18px #60cfff33;
  animation:v6-dimensional-float
    7s ease-in-out infinite;
}

.v4-stage .v4-slot:nth-child(3n) .v4-card{
  animation-direction:reverse;
}

.v4-stage .v4-slot:nth-child(4n) .v4-card{
  animation-duration:9s;
}

.v4-stage .v4-card:hover,
.v4-stage .v4-card:focus-within{
  scale:1.08;
  border-color:#c7faff;
  box-shadow:
    0 0 32px #00cfffaa,
    0 7px 0 #183b60,
    0 9px 0 #71dfff88,
    0 16px 28px #0008,
    inset 0 0 25px #69dfff44;
}

.v4-stage .v4-active .v4-card{
  animation:v6-selected-float
    6s ease-in-out infinite;
  border:3px solid #b1f5ff;
  box-shadow:
    0 0 35px #00cfff88,
    0 0 75px #357fff44,
    0 9px 0 #173858,
    0 11px 0 #5edbff88,
    inset 0 0 35px #777aff55;
}

.v4-stage .v4-orbit{
  opacity:.45;
}

.v4-stage .v5-building-frame{
  min-height:94px;
}

.v4-stage .v4-active .v5-building-frame{
  min-height:210px;
}

.v4-stage .v5-building-fallback{
  width:18px;
  height:18px;
  opacity:.4;
}


/* Spatial V7: panoramic reflective environment */

/* Spatial V7: synchronized optical reflections */

@media(min-width:1051px){

  .v7-reflection-enabled{
    -webkit-box-reflect:below 8px
      linear-gradient(
        to bottom,
        transparent 45%,
        rgba(255,255,255,.08) 70%,
        rgba(255,255,255,.28) 100%
      );
  }

  .v4-stage{
    -webkit-box-reflect:below -18px
      linear-gradient(
        to bottom,
        transparent 50%,
        rgba(255,255,255,.08) 76%,
        rgba(255,255,255,.32) 100%
      );
  }

  .v4-stage .v4-card{
    backdrop-filter:blur(8px);
  }

  .v4-stage .v4-slot:not(.v4-active){
    width:clamp(76px,8vw,112px);
  }
}

@media(max-width:1050px){
  .v4-stage,
  .v7-reflection-enabled{
    -webkit-box-reflect:none;
  }
}



@media(max-width:600px){
  .v6-city-horizon{
    top:clamp(92px,13svh,140px);
    height:clamp(370px,70svh,560px);
  }
  .v6-city-image{
    background-position:center center;
  }
}

@keyframes v6-dimensional-float{
  0%,100%{
    transform:
      translateY(-3px)
      rotateX(5deg)
      rotateY(-7deg)
      rotateZ(-1deg);
  }
  50%{
    transform:
      translateY(5px)
      rotateX(-4deg)
      rotateY(7deg)
      rotateZ(1deg);
  }
}

@keyframes v6-selected-float{
  0%,100%{
    transform:translateY(-3px);
  }
  50%{
    transform:translateY(4px);
  }
}

@media(max-width:600px){
  .v4-stage .v4-card{
    animation:none;
  }
}

@media(prefers-reduced-motion:reduce){
  .v4-stage .v4-card,
  .v4-stage .v4-active .v4-card{
    animation:none;
    transform:none;
  }
}

.v4-stage{position:relative;isolation:isolate;min-height:580px;perspective:1000px;background:radial-gradient(ellipse,#2879be33,transparent 65%);overflow:visible}
.v4-orbit{position:absolute;inset:12% 7%;border:1px solid #52baff55;border-radius:50%;transform:rotate(-18deg);box-shadow:0 0 25px #008cff22}.v4-orbit-two{inset:20% 3%;transform:rotate(22deg);border-color:#b27aff55}
.v4-star{position:absolute;width:2px;height:2px;background:#b4faff;border-radius:50%;box-shadow:0 0 8px #00cfff;animation:v4-twinkle 4s infinite alternate;pointer-events:none}
.v4-slot{position:absolute;width:clamp(74px,10vw,124px);transform:translate(-50%,-50%);transition:left .8s cubic-bezier(.2,.8,.2,1),top .8s cubic-bezier(.2,.8,.2,1),width .6s ease}.v4-slot.v4-active{width:clamp(170px,23vw,280px)}
.v4-card{display:flex;flex-direction:column;align-items:center;gap:12px;padding:10px 5px;border:1px solid #65caff;border-radius:18px;background:linear-gradient(145deg,#21496de8,#11132fe8);box-shadow:0 0 16px #00aaff55,inset 0 0 16px #60cfff22;animation:v4-float 5s ease-in-out infinite;transition:box-shadow .3s,scale .3s}.v4-card:hover,.v4-card:focus-within{scale:1.06;box-shadow:0 0 35px #00cfffaa}.v4-active .v4-card{padding:24px 12px;border:2px solid #a6faff;box-shadow:0 0 55px #00bfff88,inset 0 0 35px #7e6aff55}
.v4-select{display:flex;flex-direction:column;align-items:center;gap:8px;width:100%;color:white;font-size:12px;font-weight:600;line-height:1.2;overflow-wrap:anywhere}.v4-icon{width:30px;height:30px;color:#a4faff;filter:drop-shadow(0 0 8px #00cfff)}.v4-active .v4-icon{width:70px;height:70px}.v4-active .v4-select{font-size:22px}
@keyframes v4-in{from{opacity:0;transform:translateX(-35px)}to{opacity:1;transform:translateX(0)}}@keyframes v4-nav{from{opacity:0;transform:translateX(35px)}to{opacity:1;transform:translateX(0)}}@keyframes v4-float{0%,100%{transform:translateY(-4px)}50%{transform:translateY(5px)}}@keyframes v4-twinkle{from{opacity:.15}to{opacity:.9}}
@media(max-width:1050px){.v4-layout{grid-template-columns:1fr}.v4-copy{gap:12px}.v4-description{min-height:0}.v4-stage{min-height:540px}}
@media(max-width:600px){.v4-stage{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;min-height:0;padding:12px}.v4-slot,.v4-slot.v4-active{position:relative;left:auto!important;top:auto!important;transform:none;width:auto}.v4-slot.v4-active{grid-column:1/-1;grid-row:1}.v4-orbit{display:none}.v4-card{min-height:85px}.v4-copy{padding:8px}}

/* v7-depth-enhancement */

@media(min-width:1051px){

  .v4-stage{
    perspective:850px;
    perspective-origin:50% 42%;
  }

  .v4-stage .v4-slot:not(.v4-active) .v4-card{
    min-height:108px;
    padding:8px 5px;
    justify-content:center;
    gap:6px;
  }

  .v4-stage .v4-slot:not(.v4-active) .v5-building-frame{
    min-height:74px;
  }

  .v4-stage .v4-card{
    background:
      linear-gradient(
        125deg,
        #b8ecff33,
        transparent 30%,
        #8270ff18 75%,
        #68cfff22
      ),
      linear-gradient(
        155deg,
        #163e5cdd,
        #10132cdd
      );

    box-shadow:
      0 0 22px #24bfff55,
      0 7px 0 #10263e,
      0 9px 0 #4dcfff77,
      0 18px 28px #0009,
      inset 0 1px 2px #c6faffaa,
      inset 0 0 22px #54baff33;
  }

  .v4-stage .v4-active .v4-card{
    box-shadow:
      0 0 28px #00cfffaa,
      0 0 65px #286dff66,
      0 0 100px #7655ff33,
      0 10px 0 #163653,
      0 12px 0 #7deaff99,
      0 25px 35px #0009,
      inset 0 1px 3px #e0faffcc,
      inset 0 0 35px #777aff44;
  }

  .v4-stage .v4-card:hover,
  .v4-stage .v4-card:focus-within{
    border-color:#dcfaff;
    box-shadow:
      0 0 28px #00dfffbb,
      0 0 60px #477aff66,
      0 8px 0 #163653,
      0 10px 0 #8beaff99,
      inset 0 0 28px #91cfff55;
  }

  .v4-stage .v4-orbit{
    opacity:.22;
  }
}


@media(prefers-reduced-motion:reduce){.v4-card,.v4-star,.v4-description,.spatial-headline,.spatial-nav{animation:none}.v4-slot,.v4-card{transition:none}}

/* Spatial V7.2: interactive glass and plasma */

.v4-description{
  position:relative;
  isolation:isolate;
  padding:24px;
  border:1px solid #83eaffbb;
  border-radius:22px;
  background:linear-gradient(
    145deg,#163b5938,#10152b48
  );
  backdrop-filter:blur(5px);
  box-shadow:
    0 0 24px #00cfff55,
    0 0 55px #537cff22,
    inset 0 0 24px #72cfff22;
}

.v4-description h2{
  font-size:clamp(28px,3vw,48px);
  overflow-wrap:break-word;
}

.v4-description .v72-plasma{
  z-index:-1;
}

.v72-plasma{
  position:absolute;
  inset:0;
  pointer-events:none;
  overflow:visible;
}

.v72-plasma i{
  position:absolute;
  bottom:8%;
  width:3px;
  height:3px;
  border-radius:50%;
  background:#bafaff;
  box-shadow:
    0 0 5px #00dfff,
    0 0 12px #4a8dff;
  animation:v72-plasma-rise 3s linear infinite;
  opacity:0;
}

@keyframes v72-plasma-rise{
  0%{
    opacity:0;
    transform:translate3d(0,0,0) scale(.5);
  }
  20%{opacity:.8}
  70%{opacity:.5}
  100%{
    opacity:0;
    transform:translate3d(12px,-115px,0) scale(.15);
  }
}

.v72-featured-demos{
  width:100%;
  max-width:1400px;
  margin-inline:auto;
  justify-content:center;
}

.v4-stage .v4-select{
  font-size:14px;
  line-height:1.25;
  overflow-wrap:break-word;
  position:relative;
}

.v4-stage .v4-active .v4-select{
  font-size:25px;
}

.v4-stage .v4-select:focus-visible{
  outline:2px solid #bafaff;
  outline-offset:4px;
  border-radius:8px;
}

@media(min-width:1051px){
  .v4-layout{
    grid-template-columns:
      minmax(260px,.60fr)
      minmax(0,1.40fr);
    gap:20px;
    min-height:650px;
  }

  .v4-stage{
    min-height:650px;
  }

  .v4-stage .v4-slot:not(.v4-active){
    width:clamp(92px,9vw,132px);
  }

  .v4-stage .v4-slot:not(.v4-active) .v4-card{
    min-height:126px;
    padding:10px 6px;
  }

  .v4-stage .v4-slot:not(.v4-active)
  .v5-building-frame{
    min-height:82px;
  }

  .v4-stage .v4-slot.v4-active{
    width:clamp(220px,25vw,320px);
  }

  .v4-stage .v4-active .v5-building-frame{
    min-height:235px;
  }
}

@media(max-width:600px){
  .v4-description{padding:16px}
  .v4-stage .v4-select{font-size:13px}
  .v4-stage .v4-active .v4-select{font-size:23px}
  .v72-featured-demos a{
    min-width:140px;
    flex:1 1 140px;
  }
  .v72-plasma i:nth-child(n+7){
    display:none;
  }
}

@media(prefers-reduced-motion:reduce){
  .v72-plasma i{
    animation:none;
    display:none;
  }
}


/* Keep native player controls usable and separate from the selectable card button. */
.v4-stage .v4-slot.v4-active.v4-video-selected{width:clamp(260px,32vw,400px)}
.v4-stage .v4-video-selected .v4-card{animation:none;gap:10px;padding:14px}
.v4-stage .v4-video-selected .v4-card:hover,
.v4-stage .v4-video-selected .v4-card:focus-within{scale:1}
.v4-youtube-player{display:grid;gap:7px;width:100%;text-align:center}
.v4-youtube-player iframe{display:block;width:100%;min-width:200px;min-height:200px;aspect-ratio:16/9;border:0;background:#000;border-radius:8px}
@media(max-width:600px){
  .v4-stage .v4-slot.v4-active.v4-video-selected{width:100%;min-width:0}
}
/* Stable showcase: content and GLB measurements never set the orbit or pagination height. */
.v4-hero-section{padding-bottom:2.5rem}
.v4-pagination{position:relative;z-index:25;min-height:44px;margin-top:12px}
.v4-pagination>span{min-width:5ch;text-align:center;font-variant-numeric:tabular-nums;white-space:nowrap}
.v4-featured-section{margin-block:3rem 1.5rem}
.v4-copy{min-width:0;min-height:0}
.v4-description{min-height:0;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:#43839a transparent}
.v4-stage .v4-icon-frame,.v4-stage .v5-building-frame{
  display:grid;place-items:center;flex:none;width:100%;
  height:68px;min-height:0!important;max-height:68px;
}
.v4-stage .v4-active .v4-icon-frame,.v4-stage .v4-active .v5-building-frame{
  height:120px;max-height:120px;
}
.v4-stage .v4-select>span{
  display:grid;place-items:center;min-height:2.5em;
}
.v4-stage .v4-slot:not(.v4-active) .v4-card{
  box-sizing:border-box;height:138px;min-height:138px;
  justify-content:center;gap:6px;padding:8px 5px;
}
.v4-stage .v4-slot.v4-active:not(.v4-video-selected) .v4-card{
  box-sizing:border-box;height:256px;justify-content:center;gap:10px;padding:16px 12px;
}
@media(min-width:1051px){
  .v4-layout{height:810px;min-height:810px;grid-template-rows:minmax(0,1fr)}
  .v4-stage{height:650px;min-height:650px;margin-block:4.5rem 5.5rem;align-self:center}
  /* Match the upper edge of the 12-o'clock tile: 72px stage margin +
     7% orbit offset (45.5px) - half the 138px tile (69px) ≈ 48px. */
  .v4-copy{
    height:auto;max-height:none;align-self:stretch;
    padding:48px 20px 28px;gap:18px;
    grid-template-rows:auto minmax(0,1fr);align-content:start;
  }
  .v4-description{max-height:100%;align-self:start}
  .v4-description h2{font-size:clamp(30px,2.7vw,44px);line-height:1.1}
}
@media(min-width:601px) and (max-width:1050px){
  .v4-copy{height:455px;grid-template-rows:auto minmax(0,1fr);align-content:start}
  .v4-description{max-height:100%;align-self:start}
  .v4-stage{height:540px;min-height:540px;margin-block:4.5rem 5.5rem}
}
@media(max-width:600px){
  .v4-copy{height:420px;grid-template-rows:auto minmax(0,1fr);align-content:start}
  .v4-description{max-height:100%;align-self:start}
  .v4-stage{grid-template-rows:320px;grid-auto-rows:138px;align-items:center}
  .v4-stage .v4-slot.v4-active{align-self:center}
  .v4-stage .v4-video-selected .v4-card{max-height:320px;overflow-y:auto}
  .v4-youtube-player iframe{min-width:0;min-height:0;max-height:160px}
  .v4-stage .v4-slot:not(.v4-active) .v4-card{height:138px}
  .v4-stage .v4-card:hover,.v4-stage .v4-card:focus-within{scale:1}
  .v4-featured-section{margin-block:2.5rem 1rem}
}
`}</style>
</section>
<section className="v4-featured-section relative mx-auto max-w-[1500px] px-5" aria-labelledby="featured-demos-heading">
<h2 id="featured-demos-heading" className="text-center text-white font-bold mb-4">EXPLORE OUR FEATURED DEMOS</h2><div className="v72-featured-demos flex flex-wrap justify-center gap-3 pb-2">{[["Realtors","/for-realtors"],["Salon Professionals","/for-salon-professionals"],["Insurance","/for-insurance-brokers"],["Transportation","/for-transportation-services"],["Tax Preparers","/for-tax-professionals"],["Barbershops","/for-barbershops"],["Auto Specialist","/for-mechanics"]].map(d=><Link key={d[1]} href={d[1]} onClick={()=>trackLandingCta(LANDING_HOME_SITE_EVENTS.DEMOS_INDUSTRY_CTA,"gateway_demos",d[0],d[1])} className="shrink-0 rounded-xl border border-cyan-500/50 bg-gradient-to-br from-blue-900/70 to-slate-950 p-4 text-white min-w-[170px] text-center hover:border-cyan-200">{d[0]}</Link>)}</div></section>
<details className="mx-auto max-w-6xl px-5 text-cyan-200"><summary className="cursor-pointer">Explore more about our revenue systems and platform</summary><LandingRevenueMarketingSection /><LandingCommunityVideo /><LandingHomeScrollSections /></details>

        <main className={authOpen || requestedAuth === "login" || requestedAuth === "register" ? "relative flex items-center justify-center px-4 py-5 max-w-6xl mx-auto" : "hidden"}><button type="button" className="absolute top-0 right-4 z-30 text-cyan-200" onClick={()=>{setAuthOpen(false);if(requestedAuth)router.replace("/")}}>Close ×</button>
          <LandingAmbientChips />
          <div
            className="absolute right-0 top-1/2 -translate-y-1/2 w-[180px] h-[180px] sm:w-[220px] sm:h-[220px] md:w-[280px] md:h-[280px] lg:w-[320px] lg:h-[320px] pointer-events-none z-10 rounded-full overflow-hidden"
            style={{
              background:
                "radial-gradient(ellipse 80% 80% at 50% 50%, rgba(15,23,42,0.95) 0%, rgba(2,6,23,0.98) 100%)",
              boxShadow: "0 0 60px rgba(0,209,255,0.15)",
            }}
          >
            <LandingParticleCloud />
          </div>
          <div
            id="hero-auth"
            className="relative z-20 flex w-full max-w-md scroll-mt-24 flex-col items-center gap-1 shrink-0 md:scroll-mt-28"
          >
            <LandingRotatingTagline />
            <LandingHeroEnhancements
              authMode={isRegistering ? "register" : "login"}
            >
              <div
                className="w-full max-w-md bg-black/60 backdrop-blur-md rounded-xl p-8 relative z-10 shrink-0"
                style={{
                  border: "2px solid #00D4FF",
                  boxShadow:
                    "0 0 20px rgba(0, 212, 255, 0.3), 0 0 40px rgba(0, 212, 255, 0.15), inset 0 0 30px rgba(0, 212, 255, 0.05)",
                }}
              >
                <h2 className="text-3xl font-bold text-white text-center mb-2">
                  Welcome to Hero Market
                </h2>
                <p className="text-slate-400 text-center text-sm leading-relaxed mb-6">
                  AI marketing, business infrastructure, and token-gated digital access—in one execution
                  layer.
                </p>

                <div className="flex mb-6">
                  <button
                    onClick={() => setIsRegistering(true)}
                    className={`flex-1 py-2 text-center rounded-l-lg transition-colors ${
                      isRegistering
                        ? "bg-cyan-500 text-black font-semibold"
                        : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    Register
                  </button>
                  <button
                    onClick={() => setIsRegistering(false)}
                    className={`flex-1 py-2 text-center rounded-r-lg transition-colors ${
                      !isRegistering
                        ? "bg-cyan-500 text-black font-semibold"
                        : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    Login
                  </button>
                </div>

                {message && (
                  <div className="mb-4 p-3 bg-green-500/20 border border-green-500 rounded text-green-400 text-sm">
                    {message}
                  </div>
                )}
                {error && (
                  <div className="mb-4 p-3 bg-red-500/20 border border-red-500 rounded text-red-400 text-sm">
                    {error}
                  </div>
                )}

                {isRegistering ? (
                  <form onSubmit={handleRegister} className="space-y-4">
                    <div>
                      <label className="block text-sm text-slate-400 mb-1">
                        Email
                      </label>
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        required
                        className="w-full px-4 py-3 rounded-lg bg-slate-800 border border-slate-600 text-white focus:outline-none focus:ring-2 focus:ring-cyan-500"
                        placeholder="your@email.com"
                      />
                    </div>
                    <div>
                      <label className="block text-sm text-slate-400 mb-1">
                        Username
                      </label>
                      <input
                        type="text"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        required
                        className="w-full px-4 py-3 rounded-lg bg-slate-800 border border-slate-600 text-white focus:outline-none focus:ring-2 focus:ring-cyan-500"
                        placeholder="Choose a username"
                      />
                    </div>
                    <div>
                      <label className="block text-sm text-slate-400 mb-1">
                        Phone Number
                      </label>
                      <input
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        className="w-full px-4 py-3 rounded-lg bg-slate-800 border border-slate-600 text-white focus:outline-none focus:ring-2 focus:ring-cyan-500"
                        placeholder="(555) 123-4567"
                      />
                      <label className="flex items-start gap-2 mt-2 cursor-pointer">
                        <input
                          type="radio"
                          name="smsConsent"
                          checked={smsConsent}
                          onChange={() => setSmsConsent(true)}
                          className="mt-1 accent-cyan-500"
                        />
                        <span className="text-xs text-slate-400">
                          I confirm this number can receive messages from the
                          platform.
                        </span>
                      </label>
                    </div>
                    <label className="flex items-start gap-3 rounded-lg border border-cyan-500/30 bg-slate-800/50 p-3 cursor-pointer">
                      <input
                        type="checkbox"
                        name="skipperEmailConsent"
                        checked={skipperEmailConsent}
                        onChange={(e) => setSkipperEmailConsent(e.target.checked)}
                        className="mt-1 accent-cyan-500"
                      />
                      <span className="text-xs text-slate-300">
                        I agree to receive one introductory email
                        from SKIPPER, the platform's AI executive assistant.
                        If I reply, SKIPPER may respond. Optional.
                        I may unsubscribe at any time.
                      </span>
                    </label>
                    {!message ? (
                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full py-3 bg-cyan-500 hover:bg-cyan-400 text-black font-semibold rounded-lg transition-colors disabled:opacity-50"
                      >
                        {loading ? "Creating..." : "Create Account"}
                      </button>
                    ) : (
                      <a
                        href="https://forms.gle/s2pkDvUJ3XhFq5jd8"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex w-full justify-center py-3 bg-cyan-600 hover:bg-cyan-500 text-white font-semibold rounded-lg transition-colors"
                        onClick={() =>
                          trackLandingCta(
                            LANDING_HOME_SITE_EVENTS.REGISTER_CONTINUE_INTENT,
                            "hero_auth_card",
                            "Continue (registration follow-up)",
                            "https://forms.gle/s2pkDvUJ3XhFq5jd8",
                            "conversion_intent",
                          )
                        }
                      >
                        Continue
                      </a>
                    )}
                  </form>
                ) : (
                  <form onSubmit={handleLogin} className="space-y-4">
                    <div>
                      <label className="block text-sm text-slate-400 mb-1">
                        Email or Username
                      </label>
                      <input
                        type="text"
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        required
                        className="w-full px-4 py-3 rounded-lg bg-slate-800 border border-slate-600 text-white focus:outline-none focus:ring-2 focus:ring-cyan-500"
                        placeholder="Enter email or username"
                      />
                    </div>
                    <div>
                      <label className="block text-sm text-slate-400 mb-1">
                        Password
                      </label>
                      <div className="relative">
                        <input
                          type={showPassword ? "text" : "password"}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          required
                          className="w-full px-4 py-3 pr-12 rounded-lg bg-slate-800 border border-slate-600 text-white focus:outline-none focus:ring-2 focus:ring-cyan-500"
                          placeholder="Enter your password"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          aria-label={
                            showPassword ? "Hide password" : "Show password"
                          }
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                        >
                          {showPassword ? (
                            <EyeOff className="h-5 w-5" />
                          ) : (
                            <Eye className="h-5 w-5" />
                          )}
                        </button>
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full py-3 bg-cyan-500 hover:bg-cyan-400 text-black font-semibold rounded-lg transition-colors disabled:opacity-50"
                    >
                      {loading ? "Logging in..." : "Login"}
                    </button>
                  </form>
                )}
              </div>
            </LandingHeroEnhancements>
          </div>
        </main>



        {/* REALITY Chatbot */}
        <SpatialBuildingCanvas />
        <RealityChatBot openRequest={realityOpen} />

        <section
          aria-labelledby="digital-land-heading"
          className="relative mx-auto max-w-5xl px-5 py-12 sm:py-16"
        >
          <div className="rounded-3xl border border-cyan-400/40 bg-slate-950/70 p-7 text-center shadow-[0_0_40px_rgba(0,209,255,0.16)] backdrop-blur-md sm:p-12">
            <h2
              id="digital-land-heading"
              className="mx-auto max-w-3xl text-2xl font-bold leading-tight text-white sm:text-4xl"
            >
              If we were to give you 1,000 acres of digital land, what would you put in it first?
            </h2>
            <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-slate-300 sm:text-lg">
              A business. A recording studio. A university. A marketplace. An entire city. Your imagination is where it begins.
            </p>
            <p className="mt-6 text-xl font-semibold text-cyan-200 sm:text-2xl">
              Build Your Digital Empire.
            </p>
          </div>
        </section>

        <footer className="py-4 text-center text-slate-400 text-sm border-t border-white/10">
          <p>© 2026 Hero Market. All rights reserved.</p>
        </footer>
      </div>
    </div>
  );
}

export default function HomePage({verseAvailable=false,versePreviewLogin=verseAvailable}:{verseAvailable?:boolean;versePreviewLogin?:boolean} = {}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-400 text-sm">
          Loading…
        </div>
      }
    >
      <HomePageContent verseAvailable={verseAvailable} versePreviewLogin={versePreviewLogin} />
    </Suspense>
  );
}
