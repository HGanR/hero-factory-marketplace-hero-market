/**
 * RealityChatBot.tsx
 * Floating chatbot avatar for the landing page
 * NPC: REALITY - General assistant for Hero Market
 * Style: Neon Electric Blue, Glass HUD aesthetic
 */

"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { Fragment } from "react";
import { CLIENT_SERVICE_OPTIONS } from "@/lib/revenue-os/client-service-options";
import { X, Send, Calendar, Clock } from "lucide-react";
import Image from "next/image";
import { generateRealityResponse, getAppointmentOfferResponse } from "@/lib/npc/reality-knowledge";
import { parseAppointmentDate } from "@/lib/parse-appointment-date";
import { landingCtaMetadata, LANDING_HOME_SITE_EVENTS } from "@/lib/analytics/landing-site-event-metadata";
import { trackSiteEvent } from "@/lib/analytics/site-analytics-client";

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: Date;
  isTyping?: boolean;
}

interface UserContext {
  isRegistered: boolean;
  hasJoinedCommunity: boolean;
  username?: string;
}

const NPC_ID = "reality-assistant";
const NPC_NAME = "REALITY";

// Neon Electric Blue color
const NEON_BLUE = "#00D4FF";
const NEON_BLUE_GLOW = "0 0 20px #00D4FF, 0 0 40px #00D4FF, 0 0 60px #00D4FF";

// Check user registration and community status
function getUserContext(): UserContext {
  if (typeof window === "undefined") {
    return { isRegistered: false, hasJoinedCommunity: false };
  }
  
  try {
    const userStr = localStorage.getItem("user");
    const user = userStr ? JSON.parse(userStr) : null;
    const hasJoinedCommunity = localStorage.getItem("hasJoinedCommunity") === "true";
    
    return {
      isRegistered: !!user,
      hasJoinedCommunity,
      username: user?.username || user?.name,
    };
  } catch {
    return { isRegistered: false, hasJoinedCommunity: false };
  }
}

function getInitialGreeting(context: UserContext): string {
  if (context.isRegistered && context.username) {
    if (context.hasJoinedCommunity) {
      return `Welcome back, **${context.username}**! Great to see you again. As a community member, you have access to all our exclusive features. How can I help you today?`;
    }
    return `Welcome back, **${context.username}**! Thanks for stopping by. I'm REALITY, your AI guide for Hero Market. I can help you understand our platform, explain features, answer questions, and guide you through next steps. What would you like to know?`;
  }
  if (context.hasJoinedCommunity) {
    return `Welcome back! Great to see you again as a **community member**. How can I help you today?`;
  }
  // New visitor — collect a name first (then business + optional state) before the Hero Factory prompt
  return `Hi! I'm **REALITY**, your AI guide for Hero Market. Do you mind sharing your **name** so I can address you correctly?`;
}

type IntakeStep = "await_referral" | "await_name" | "await_email" | "await_business" | "await_state";

type BusinessIntent = "has_business" | "planning" | "neither";

function parseBusinessIntent(text: string): BusinessIntent | null {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  if (/^(neither|none|no|n\/a|na|personal|student|just browsing)$/i.test(t)) return "neither";
  if (/\b(neither|no business|not planning|no plans|don'?t have a business|no company)\b/i.test(t)) return "neither";
  if (/\b(plan|planning|going to start|starting|start a business|new business|will open|opening soon|soon)\b/i.test(t))
    return "planning";
  if (/\b(have|has|own|run|running|operate|current business|existing business|already)\b/i.test(t)) return "has_business";
  if (/^current$/i.test(t)) return "has_business";
  if (/^planning$/i.test(t)) return "planning";
  return null;
}

function extractBusinessState(raw: string): string | null {
  const names = "Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming|District of Columbia";
  const codes = "AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC";
  const direct = raw.trim().replace(/[.!]$/, "");
  if (new RegExp("^(?:" + names + "|" + codes + ")$", "i").test(direct)) return direct;
  const match = raw.match(new RegExp("\\b(?:in|located in|based in)\\s+(" + names + "|" + codes + ")\\b", "i"));
  return match?.[1] ?? null;
}

function looksLikeEmail(raw: string): boolean {
  const t = raw.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i.test(t);
}

async function postRealityLead(payload: {
  sessionId: string;
  displayName?: string;
  email?: string;
  businessStatus?: BusinessIntent;
  businessState?: string | null;
  businessNeeds?: string;
  briefingConfirmed?: true;
}, welcomeCenter = false): Promise<void> {
  const response = await fetch(welcomeCenter ? "/api/public/welcome-reality-dossier" : "/api/public/landing-reality-lead", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (welcomeCenter) {
    if (!response.ok) throw new Error("Dossier intake failed");
    const result = await response.json();
    if (result.ok !== true || !result.contactId) throw new Error("Dossier save not confirmed");
  }
}

// Community join link
const COMMUNITY_JOIN_LINK = "https://www.paypal.com/ncp/payment/F2TG6ELW8M2B4";

// Render message content with links and formatting
function renderMessageContent(content: string): React.ReactNode {
  if (content.includes("[[MEMBERSHIP_CHECKOUT]]")) {
    return content.split("[[MEMBERSHIP_CHECKOUT]]").map((part, index) => (
      <Fragment key={index}>
        {index > 0 && <a href="https://www.paypal.com/ncp/payment/E8M4TEKENH846" target="_blank" rel="noopener noreferrer" className="font-semibold underline" style={{color: NEON_BLUE}} onClick={(e) => e.stopPropagation()}>Membership checkout (PayPal)</a>}
        {renderTextWithBold(part, index * 100)}
      </Fragment>
    ));
  }

  // Check for JOIN_COMMUNITY_LINK marker and replace with actual link
  if (content.includes("[[JOIN_COMMUNITY_LINK]]")) {
    const parts = content.split("[[JOIN_COMMUNITY_LINK]]");
    const result: React.ReactNode[] = [];
    
    parts.forEach((part, index) => {
      if (index > 0) {
        // Add the link before this part
        result.push(
          <a
            key={`join-link-${index}`}
            href={COMMUNITY_JOIN_LINK}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold underline hover:no-underline"
            style={{
              color: NEON_BLUE,
              textShadow: `0 0 8px ${NEON_BLUE}`,
            }}
            onClick={(e) => {
              e.stopPropagation();
              void trackSiteEvent({
                path: "/",
                eventType: "button_click",
                metadata: {
                  ...landingCtaMetadata({
                    eventName: LANDING_HOME_SITE_EVENTS.REALITY_JOIN_COMMUNITY_CLICK,
                    source: "reality_chat",
                    route: "/",
                    label: "Join community (PayPal)",
                    targetHref: COMMUNITY_JOIN_LINK,
                  }),
                },
              });
              void trackSiteEvent({
                path: "/",
                eventType: "outbound_paypal",
                metadata: {
                  ...landingCtaMetadata({
                    eventName: LANDING_HOME_SITE_EVENTS.REALITY_PAYPAL_OUTBOUND,
                    source: "reality_chat",
                    route: "/",
                    label: "Join community (PayPal)",
                    targetHref: COMMUNITY_JOIN_LINK,
                  }),
                  destination: "paypal",
                  offerName: "community",
                  amountEstimate: "155",
                },
              });
            }}
          >
            Join Community Here
          </a>
        );
      }
      // Add the text part with bold rendering
      result.push(...renderTextWithBold(part, index * 100));
    });
    
    return result;
  }
  
  // Default: just render with bold text support
  return renderTextWithBold(content, 0);
}

// Render text with **bold** markers
function renderTextWithBold(text: string, startKey: number): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const boldRegex = /\*\*(.*?)\*\*/g;
  let lastIndex = 0;
  let match;
  let key = startKey;
  
  while ((match = boldRegex.exec(text)) !== null) {
    // Add text before bold
    if (match.index > lastIndex) {
      parts.push(<span key={`text-${key++}`}>{text.slice(lastIndex, match.index)}</span>);
    }
    // Add bold text
    parts.push(
      <strong key={`bold-${key++}`} className="font-semibold" style={{ color: NEON_BLUE }}>
        {match[1]}
      </strong>
    );
    lastIndex = match.index + match[0].length;
  }
  
  // Add remaining text
  if (lastIndex < text.length) {
    parts.push(<span key={`text-${key++}`}>{text.slice(lastIndex)}</span>);
  }
  
  return parts.length > 0 ? parts : [<span key={`text-${key}`}>{text}</span>];
}

// Appointment booking state
interface AppointmentData {
  name: string;
  email: string;
  phone?: string;
  date?: string;
  time?: string;
  topic?: string;
}

type BookingStep = "idle" | "collecting_name" | "collecting_email" | "collecting_date" | "confirming_date" | "collecting_time" | "collecting_topic" | "confirming";

// Onboarding flow states
type OnboardingStep = "asked_if_know" | "asked_other_questions" | "complete";

export default function RealityChatBot({ openRequest = 0 }: { openRequest?: number } = {}) {
  const [isOpen, setIsOpen] = useState(false);
  const welcomeCenter = typeof window !== "undefined" && window.location.pathname.replace(/\/$/, "") === "/welcome-center";
  useEffect(() => { if (openRequest > 0) setIsOpen(true); }, [openRequest]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isPending, setIsPending] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [userContext, setUserContext] = useState<UserContext>({ isRegistered: false, hasJoinedCommunity: false });
  const discoveryRef = useRef<{stage: "idle" | "needs" | "review" | "done"; needs: string}>({stage:"idle", needs:""});
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  /** Stable per page load — merges CRM updates for one landing visitor. */
  const leadSessionRef = useRef<string | null>(null);
  const visitorContact = useRef({ name: "", email: "" });
  const beginBooking = (): string => {
    const { name, email } = visitorContact.current;
    setAppointmentData({ name, email });
    setBookingStep(name ? (email ? "collecting_date" : "collecting_email") : "collecting_name");
    return name && email ? "I have your contact details from this consultation. What date would you prefer for your appointment?" : name ? "What email should our specialist use to contact you?" : getAppointmentOfferResponse() + "\n\nLet\u0027s start with your **name**. What should I call you?";
  };
  function getLeadSessionId(): string {
    if (!leadSessionRef.current) {
      leadSessionRef.current =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `rv-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    }
    if (welcomeCenter) {
      try { window.sessionStorage.setItem("reality-welcome-dossier-session-v1", leadSessionRef.current); } catch { /* Storage may be disabled. */ }
    }
    return leadSessionRef.current;
  }
  
  // Appointment booking state
  const [bookingStep, setBookingStep] = useState<BookingStep>("idle");
  const [appointmentData, setAppointmentData] = useState<AppointmentData>({ name: "", email: "" });
  const [availableSlots, setAvailableSlots] = useState<string[]>([]);
  
  // Onboarding flow state (for new visitors)
  const [onboardingStep, setOnboardingStep] = useState<OnboardingStep | null>(null);
  /** Pre-qualification before “Welcome to the Hero Factory! Do you know how to begin?” */
  const [intakeStep, setIntakeStep] = useState<IntakeStep | null>(null);

  // Keep the anonymous dossier identifier stable across same-tab reloads.
  // Do not persist names, emails, conversation text or appointment details in browser storage.
  useEffect(() => {
    if (!welcomeCenter) return;
    try {
      const saved = window.sessionStorage.getItem("reality-welcome-dossier-session-v1");
      if (saved && /^[a-zA-Z0-9-]{1,100}$/.test(saved)) leadSessionRef.current = saved;
    } catch { /* Storage may be disabled. */ }
  }, [welcomeCenter]);

  // Load user context on mount and when chat opens
  useEffect(() => {
    const context = getUserContext();
    setUserContext(context);
  }, [isOpen]);

  // Listen for community join events
  useEffect(() => {
    const handleStorageChange = () => {
      setUserContext(getUserContext());
    };
    window.addEventListener("storage", handleStorageChange);
    return () => window.removeEventListener("storage", handleStorageChange);
  }, []);

  useEffect(() => {
    if (isOpen && messages.length === 0) {
      const context = getUserContext();
      setUserContext(context);
      setMessages([
        {
          id: "welcome",
          role: "assistant",
          content: getInitialGreeting(context),
          timestamp: new Date(),
        },
      ]);
      if (!context.isRegistered && !context.hasJoinedCommunity) {
        setIntakeStep("await_name");
        setOnboardingStep(null);
      } else {
        setIntakeStep(null);
      }
    }
  }, [isOpen, messages.length]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    if (isOpen) {
      inputRef.current?.focus();
    }
  }, [isOpen]);

  // Fetch available time slots for a date
  const fetchAvailableSlots = async (date: string): Promise<string[] | null> => {
    setAvailableSlots([]);
    try {
      const res = await fetch(`/api/appointments?action=available_slots&date=${encodeURIComponent(date)}`);
      const data = await res.json();
      if (!res.ok || !Array.isArray(data.availableSlots) || !data.availableSlots.every((slot: unknown) => typeof slot === "string")) return null;
      setAvailableSlots(data.availableSlots);
      return data.availableSlots;
    } catch {
      return null;
    }
  };

  // Book the appointment
  const bookAppointment = async (data: AppointmentData): Promise<{ success: boolean; message: string; appointmentId?: string }> => {
    try {
      // Parse date and time into a proper timestamp
      const dateStr = data.date || "";
      const timeStr = data.time || "";
      
      // Parse time like "9:00 AM" or "2:00 PM"
      const timeMatch = timeStr.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
      if (!timeMatch) {
        return { success: false, message: "Invalid time format" };
      }
      
      let hour = parseInt(timeMatch[1]);
      const minute = parseInt(timeMatch[2]);
      const period = timeMatch[3].toUpperCase();
      
      if (period === "PM" && hour !== 12) hour += 12;
      if (period === "AM" && hour === 12) hour = 0;
      
      const appointmentDate = new Date(dateStr + "T12:00:00");
      appointmentDate.setHours(hour, minute, 0, 0);
      
      const res = await fetch("/api/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          visitorName: data.name,
          visitorEmail: data.email,
          visitorPhone: data.phone,
          appointmentDate: appointmentDate.toISOString(),
          appointmentType: data.topic?.toLowerCase().includes("trust") ? "trust_consultation" 
            : data.topic?.toLowerCase().includes("family") ? "family_office" 
            : "general_consultation",
          topic: data.topic,
        }),
      });
      
      const result = await res.json();
      if (res.ok && result.success) {
        return { success: true, message: result.message, appointmentId: result.appointmentId };
      }
      return { success: false, message: result.error || "Failed to book appointment" };
    } catch {
      return { success: false, message: "Failed to connect to booking system" };
    }
  };

  const sendMessage = useCallback(
    async (text: string) => {
      if (!text.trim() || isPending) return;

      const userMsg: Message = {
        id: `user-${Date.now()}`,
        role: "user",
        content: text.trim(),
        timestamp: new Date(),
      };
      const typingMsg: Message = {
        id: "typing",
        role: "assistant",
        content: "",
        timestamp: new Date(),
        isTyping: true,
      };

      setMessages((prev) => [...prev, userMsg, typingMsg]);
      setInput("");
      setIsPending(true);

      let reply: string;
      const normalized = text.trim().toLowerCase();

      const discovery = discoveryRef.current;
      if (!intakeStep && bookingStep === "idle" && (discovery.stage === "needs" || discovery.stage === "review" || /^(help me (get started|find services)|start discovery|explore my needs)$/i.test(normalized))) {
        if (discovery.stage === "idle" || discovery.stage === "done") {
          discovery.stage = "needs";
          reply = "Tell me what you want to accomplish, what is getting in your way, and what support you need.";
        } else if (discovery.stage === "needs") {
          if (text.trim().length > 1800) {
            reply = "Please summarize your needs in fewer than 1800 characters.";
          } else {
            discovery.needs = text.trim();
            discovery.stage = "review";
            const terms = discovery.needs.toLowerCase().match(/[a-z0-9]+/g) || [];
            const matches = CLIENT_SERVICE_OPTIONS.filter(service => service.toLowerCase().split(/\s+/).some(word => word.length > 2 && terms.includes(word)));
            reply = "Here is your proposed briefing: " + discovery.needs + (matches.length ? "\n\nPotential services to discuss: " + matches.join(", ") : "\n\nA specialist can help identify suitable services.") + "\n\nIs this accurate? Reply confirm to submit it for internal review, or provide a correction.";
          }
        } else if (/^(confirm|yes|approved|correct)$/i.test(normalized)) {
          try {
            await postRealityLead({sessionId:getLeadSessionId(),businessNeeds:discovery.needs,briefingConfirmed:true},true);
            discovery.stage = "done";
            reply = "Your confirmed briefing has been submitted for internal review. This does not approve an account or authorize external actions. Would you like to schedule a consultation or learn about membership pricing?";
          } catch {
            reply = "I could not save your briefing. Please reply confirm to retry.";
          }
        } else {
          discovery.stage = "needs";
          reply = "Please provide the revised complete briefing so I can show it to you for confirmation.";
        }
        setMessages(prev => prev.filter(m => m.id !== "typing").concat({id:`assistant-${Date.now()}`,role:"assistant",content:reply,timestamp:new Date()}));
        setIsPending(false);
        return;
      }

      // Explicit membership pricing and checkout requests are distinct from community enrollment.
      if (!intakeStep && bookingStep === "idle" && /\b(membership|29\.99|59\.99)\b/i.test(normalized) && /\b(price|cost|pricing|how much|pay|purchase|checkout|subscribe|join|sign up)\b/i.test(normalized)) {
        const wantsCheckout = /\b(pay|purchase|checkout|subscribe|join|sign up)\b/i.test(normalized);
        reply = "Membership is $29.99 per month for the first 12 months, compared with $59.99 per month thereafter — a $360 first-year saving. Membership includes website tools, live assistance, 24/7 support, SMART TRUST Desktop, trust administration and access to the AI workforce. " + (wantsCheckout ? "If you are ready, use [[MEMBERSHIP_CHECKOUT]]. Opening checkout does not confirm payment or approve an account. " : "Would you like the membership checkout link? ") + "You can also schedule a consultation without purchasing.";
        setMessages((prev) => prev.filter((m) => m.id !== "typing").concat({id: `assistant-${Date.now()}`, role: "assistant", content: reply, timestamp: new Date()}));
        setIsPending(false);
        return;
      }

      if (intakeStep) {
        const sid = getLeadSessionId();
        if (intakeStep === "await_name") {
          const name = text.trim().replace(/^(?:my name is|call me|i am|i\u0027m)\s+/i, "");
          if (name.length < 2 || name.length > 80 || /[?@!]/.test(name) || /^(?:can|could|would|will|what|how|why|please|do|does)\b/i.test(name)) {
            reply =
              "Could you share what you'd like me to call you? Even a **first name** is enough so I can address you properly.";
          } else {
            try {
              await postRealityLead({ sessionId: sid, displayName: name }, welcomeCenter);
            } catch {
              if (welcomeCenter) {
                setMessages(prev => prev.filter(m => m.id !== "typing").concat({
                  id: `assistant-${Date.now()}`, role: "assistant",
                  content: "I could not confirm that your information was saved. Please try again before we continue.",
                  timestamp: new Date(),
                }));
                setIsPending(false);
                return;
              }
            }
            visitorContact.current.name = name;
            setIntakeStep("await_email");
            reply = `Nice to meet you, **${name}**! Do you mind sharing your **email address**? I'll only use it so our team can follow up if needed, and it shows up in our CRM for the specialists who help new members.`;
          }
        } else if (intakeStep === "await_email") {
          const em = text.trim();
          if (!looksLikeEmail(em)) {
            reply =
              "That doesn't look like a complete email yet (for example **name@company.com**). Could you double-check and paste it again?";
          } else {
            try {
              await postRealityLead({ sessionId: sid, email: em.trim().toLowerCase() }, welcomeCenter);
            } catch {
              if (welcomeCenter) {
                setMessages(prev => prev.filter(m => m.id !== "typing").concat({
                  id: `assistant-${Date.now()}`, role: "assistant",
                  content: "I could not confirm that your information was saved. Please try again before we continue.",
                  timestamp: new Date(),
                }));
                setIsPending(false);
                return;
              }
            }
            visitorContact.current.email = em.toLowerCase();
            setIntakeStep(welcomeCenter ? "await_referral" : "await_business");
            reply = welcomeCenter ? "How did you hear about us? If a member invited you, please share their name so our team can acknowledge the referral. You can also say skip." : `Thanks! I’ve noted **${em.trim()}**.\n\nDo you have a **current business** today, or are you **planning** to start one in the near future? Reply **current**, **planning**, or **neither**.`;
          }
        } else if (intakeStep === "await_referral") {
          const source = text.trim().slice(0, 500);
          try {
            if (!/^(skip|prefer not to say)$/i.test(source)) await postRealityLead({ sessionId: sid, businessNeeds: `Referral / discovery source (visitor reported): ${source}` }, true);
            setIntakeStep("await_business");
            reply = "Thank you. Do you have a **current business**, are you **planning** to start one, or **neither**?";
          } catch {
            reply = "I could not save your referral information right now. Please try again or type **skip** to continue.";
          }
        } else if (intakeStep === "await_business") {
          const intent = parseBusinessIntent(text);
          if (!intent) {
            reply =
              "I want to route your follow-up correctly: do you **already operate a business**, are you **planning to start one**, or **neither** for now? Reply with **current**, **planning**, or **neither**.";
          } else {
            try {
              const state = intent !== "neither" ? extractBusinessState(text) : null;
              await postRealityLead({ sessionId: sid, businessStatus: intent, ...(state ? { businessState: state } : {}) }, welcomeCenter);
            } catch {
              if (welcomeCenter) {
                setMessages(prev => prev.filter(m => m.id !== "typing").concat({
                  id: `assistant-${Date.now()}`, role: "assistant",
                  content: "I could not confirm that your information was saved. Please try again before we continue.",
                  timestamp: new Date(),
                }));
                setIsPending(false);
                return;
              }
            }
            if ((intent === "has_business" || intent === "planning") && !extractBusinessState(text)) {
              setIntakeStep("await_state");
              reply =
                "Thanks! Do you mind sharing which **U.S. state** your business is located in—or will be located in? (A state abbreviation like **TX** or the full name is fine.)";
            } else {
              setIntakeStep(null);
              setOnboardingStep("asked_if_know");
              reply = `Welcome to the **Hero Factory**! Do you know how to begin?`;
            }
          }
        } else if (intakeStep === "await_state") {
          const st = extractBusinessState(text);
          if (!st) {
            reply = "Which **state** should I note for your business (or future business)?";
          } else {
            try {
              await postRealityLead({ sessionId: sid, businessState: st }, welcomeCenter);
            } catch {
              if (welcomeCenter) {
                setMessages(prev => prev.filter(m => m.id !== "typing").concat({
                  id: `assistant-${Date.now()}`, role: "assistant",
                  content: "I could not confirm that your information was saved. Please try again before we continue.",
                  timestamp: new Date(),
                }));
                setIsPending(false);
                return;
              }
            }
            setIntakeStep(null);
            setOnboardingStep("asked_if_know");
            reply = `Welcome to the **Hero Factory**! Do you know how to begin?`;
          }
        }

        setMessages((prev) =>
          prev.filter((m) => m.id !== "typing").concat({
            id: `assistant-${Date.now()}`,
            role: "assistant",
            content: reply,
            timestamp: new Date(),
          }),
        );
        setIsPending(false);
        return;
      }

      // Handle onboarding flow for new visitors
      if (onboardingStep && onboardingStep !== "complete") {
        const isYes = /^(yes|yeah|yep|sure|ok|okay|please|y)$/i.test(normalized) || /^yes/i.test(normalized);
        const isNo = /^(no|nope|nah|n|not really|i don'?t)$/i.test(normalized) || /^no\b/i.test(normalized) || /\b(?:not sure|unsure|don\u0027t know|need guidance|guide me)\b/i.test(normalized);
        
        switch (onboardingStep) {
          case "asked_if_know":
            if (isNo) {
              // User doesn't know how to begin - provide link directly
              setOnboardingStep("complete");
              reply = `To begin, you can [[JOIN_COMMUNITY_LINK]] to get started.\n\nOnce your payment is confirmed, you will receive a link to the community.\n\nIf you need anything else, feel free to ask!`;
            } else if (isYes) {
              // User knows how to begin - transition to helpful assistant mode
              setOnboardingStep("complete");
              reply = "Great! I can help you understand our platform, explain features, and guide you through getting started. I can answer questions and schedule appointments with our Specialists.\n\nWhat would you like to know?";
            } else {
              // Unclear response - provide guidance
              reply = "I'm sorry, I didn't quite catch that. Do you know how to begin? Please answer **Yes** or **No**.";
            }
            break;
            
          case "asked_other_questions":
            if (isNo) {
              // User has no more questions - close conversation
              setOnboardingStep("complete");
              reply = "Thank you for visiting **Hero Factory**! If you have any questions in the future, feel free to chat with me anytime. Have a great day!";
            } else if (isYes) {
              // User has more questions - transition to helpful assistant mode
              setOnboardingStep("complete");
              reply = "I can help you understand our platform, explain features, and guide you through getting started. I can answer questions and schedule appointments with our Specialists.\n\nWhat would you like to know?";
            } else {
              // User asked a question directly - handle it and stay in assistant mode
              setOnboardingStep("complete");
              // Fall through to normal message handling below
              // Don't return here - let the message be processed normally
              break;
            }
            
            if (isNo || isYes) {
              setMessages((prev) =>
                prev.filter((m) => m.id !== "typing").concat({
                  id: `assistant-${Date.now()}`,
                  role: "assistant",
                  content: reply,
                  timestamp: new Date(),
                })
              );
              setIsPending(false);
              return;
            }
            break;
        }
        
        // If we have a reply from onboarding flow, send it
        if (reply! && onboardingStep !== "complete") {
          setMessages((prev) =>
            prev.filter((m) => m.id !== "typing").concat({
              id: `assistant-${Date.now()}`,
              role: "assistant",
              content: reply,
              timestamp: new Date(),
            })
          );
          setIsPending(false);
          return;
        }
      }

      // Handle appointment booking flow
      if (bookingStep !== "idle") {
        switch (bookingStep) {
          case "collecting_name":
            const name = text.trim();
            setAppointmentData(prev => ({ ...prev, name }));
            visitorContact.current.name = name;
            setBookingStep(appointmentData.email ? "collecting_date" : "collecting_email");
            reply = appointmentData.email ? "What date would you prefer for your appointment?" : `Great, **${name}**! What email address should our specialist use to contact you if needed?`;
            break;
            
          case "collecting_email":
            const email = text.trim();
            if (!looksLikeEmail(email)) {
              reply = "That doesn't look like a valid email address. Please provide a valid email address so our specialist can contact you if needed.";
            } else {
              visitorContact.current.email = email;
              setAppointmentData(prev => ({ ...prev, email }));
              setBookingStep("collecting_date");
              reply = "Perfect! When would you like to schedule your appointment?\n\nYou can say things like:\n• **March 16, 2026** or **March 16th 2026**\n• **3/16/2026** or **3-16-2026** or **03 16 2026**\n• **March 16th 12pm** (date and time together)\n• **tomorrow** or **next Tuesday**\n\n**Available Hours:**\n• Monday - Friday: 9:00 AM - 9:00 PM\n• Saturday - Sunday: 10:00 AM - 10:00 PM";
            }
            break;
            
          case "collecting_date":
            // Extract time first if included (e.g., "March 16th 12pm", "March 16 at 2:00 PM")
            const dateInput = text.trim();
            const timePattern = /(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i;
            const timeMatch = dateInput.match(timePattern);
            let extractedTime: string | null = null;
            let dateOnly = dateInput;
            
            if (timeMatch) {
              const hour = timeMatch[1];
              const minutes = timeMatch[2] || "00";
              const period = timeMatch[3].toUpperCase();
              extractedTime = `${hour}:${minutes} ${period}`;
              dateOnly = dateInput.replace(timePattern, "").replace(/\s+at\s*/i, " ").replace(/\s+/g, " ").trim();
            }
            
            const parsed = parseAppointmentDate(dateOnly);
            
            if (parsed) {
              const dateStr = parsed.date.toISOString().split("T")[0];
              setAppointmentData(prev => ({ ...prev, date: dateStr }));
              
              // If user also provided a time, skip confirmation and go straight to topic
              if (extractedTime) {
                let normalizedTime = extractedTime;
                const tMatch = extractedTime.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
                if (tMatch) {
                  normalizedTime = `${tMatch[1]}:${tMatch[2]} ${tMatch[3].toUpperCase()}`;
                }
                const verifiedSlots = await fetchAvailableSlots(dateStr);
                if (!verifiedSlots?.includes(normalizedTime)) {
                  reply = "That time could not be verified as available. Please choose another date or time.";
                  setBookingStep("collecting_date");
                  break;
                }
                setAppointmentData(prev => ({ ...prev, date: dateStr, time: normalizedTime }));
                setBookingStep("collecting_topic");
                reply = `Perfect! I've noted your appointment for **${parsed.formatted}** at **${normalizedTime}**.\n\nWhat topic would you like to discuss? For example:\n• Trust Structuring\n• Family Office Organization\n• Entity Setup\n• Website Development\n• NFT Website Development\n• NFT Development\n• Seal Creation\n• 3D World Consultation\n• General Consultation`;
              } else {
                // Ask for confirmation before showing slots
                setBookingStep("confirming_date");
                reply = `Just to confirm, you'd like to schedule for **${parsed.formatted}**. Is that correct?`;
              }
            } else {
              reply = "I couldn't understand that date. You can try formats like:\n• **March 16, 2026** or **March 16th 2026**\n• **3/16/2026** or **3-16-2026** or **03 16 2026**\n• **tomorrow** or **next Tuesday**";
            }
            break;
            
          case "confirming_date":
            if (/^(yes|yeah|yep|correct|right|that's right|that is correct|confirm)/i.test(normalized)) {
              const dateStr = appointmentData.date!;
              const formattedDate = new Date(dateStr + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
              const slots = await fetchAvailableSlots(dateStr);
              setBookingStep("collecting_time");
              
              if (slots === null) {
                reply = "I cannot verify appointment availability right now. Please try another date or try again shortly.";
                setBookingStep("collecting_date");
              } else if (slots.length > 0) {
                reply = `Great! For **${formattedDate}**, here are the available time slots:\n\n${slots.map((s: string) => `• ${s}`).join("\n")}\n\nWhich time works best for you?`;
              } else {
                reply = `I'm sorry, there are no available slots on ${formattedDate}. Would you like to try a different date?`;
                setBookingStep("collecting_date");
              }
            } else if (/^(no|nope|wrong|incorrect|different|change)/i.test(normalized)) {
              setBookingStep("collecting_date");
              reply = "No problem! What date would you like to schedule for?\n\nYou can say things like:\n• **March 16, 2026** or **March 16th 2026**\n• **3/16/2026** or **3-16-2026**\n• **tomorrow** or **next Tuesday**";
            } else {
              // User might have typed a corrected date (e.g. "March 17" or "3/17/2026")
              const corrected = parseAppointmentDate(text.trim());
              if (corrected) {
                const dateStr = corrected.date.toISOString().split("T")[0];
                setAppointmentData(prev => ({ ...prev, date: dateStr }));
                reply = `Got it! Just to confirm, you'd like to schedule for **${corrected.formatted}**. Is that correct?`;
              } else {
                reply = "Please confirm: is **" + new Date(appointmentData.date! + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }) + "** the correct date? (Yes/No)";
              }
            }
            break;
            
          case "collecting_time":
            const time = text.trim();
            // More flexible time parsing - handles: "12pm", "12 pm", "12:00pm", "12:00 PM", "noon", etc.
            let formattedTime: string | null = null;
            
            // Handle "noon" and "midnight"
            if (/^noon$/i.test(time)) {
              formattedTime = "12:00 PM";
            } else if (/^midnight$/i.test(time)) {
              formattedTime = "12:00 AM";
            } else {
              // Try to extract time from input
              const timeExtract = time.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?/i);
              if (timeExtract) {
                let hour = parseInt(timeExtract[1]);
                const minutes = timeExtract[2] || "00";
                let period = (timeExtract[3] || "").replace(/\./g, "").toUpperCase();
                
                // If no AM/PM specified, try to infer from hour
                if (!period) {
                  // Assume PM for business hours if hour is 1-8
                  if (hour >= 1 && hour <= 8) {
                    period = "PM";
                  } else if (hour >= 9 && hour <= 11) {
                    period = "AM";
                  } else if (hour === 12) {
                    period = "PM";
                  } else {
                    // For hours like 13-23, convert to 12-hour format
                    if (hour > 12) {
                      hour = hour - 12;
                      period = "PM";
                    } else {
                      period = "AM";
                    }
                  }
                }
                
                formattedTime = `${hour}:${minutes} ${period}`;
              }
            }
            
            if (formattedTime && availableSlots.includes(formattedTime)) {
              setAppointmentData(prev => ({ ...prev, time: formattedTime! }));
              setBookingStep("collecting_topic");
              reply = `Great, **${formattedTime}** it is!\n\nWhat topic would you like to discuss? For example:\n• Trust Structuring\n• Family Office Organization\n• Entity Setup\n• Website Development\n• NFT Website Development\n• NFT Development\n• Seal Creation\n• 3D World Consultation\n• General Consultation`;
            } else {
              reply = `I couldn't understand that time. Please select one of the available times:\n\n${availableSlots.map(s => `• ${s}`).join("\n")}\n\nPlease choose a listed time.`;
            }
            break;
            
          case "collecting_topic":
            const topic = text.trim();
            if (welcomeCenter && topic.length <= 2000) {
              try {
                await postRealityLead({ sessionId: getLeadSessionId(), businessNeeds: topic, ...(appointmentData.name ? { displayName: appointmentData.name } : {}), ...(appointmentData.email ? { email: appointmentData.email } : {}) }, true);
              } catch {
                reply = "I could not save your consultation details right now. Please try entering your topic again.";
                break;
              }
            }
            setAppointmentData(prev => ({ ...prev, topic }));
            setBookingStep("confirming");
            
            const dateFormatted = new Date(appointmentData.date! + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
            reply = `Perfect! Let me confirm your appointment:\n\n**Name:** ${appointmentData.name}\n**Email:** ${appointmentData.email}\n**Date:** ${dateFormatted}\n**Time:** ${appointmentData.time}\n**Topic:** ${topic}\n\nShall I book this appointment? (Yes/No)`;
            break;
            
          case "confirming":
            if (/^(yes|yeah|yep|confirm|book|sure|ok|okay)/i.test(normalized)) {
              const finalData = { ...appointmentData, topic: appointmentData.topic || text.trim() };
              const result = await bookAppointment(finalData);
              
              if (result.success) {
                reply = `Excellent! Your appointment has been confirmed!\n\n**Confirmation ID:** ${result.appointmentId}\n\nPlease keep your confirmation ID for your records. Our specialist will be ready to help you with ${appointmentData.topic}.\n\nIs there anything else I can help you with?`;
                setBookingStep("idle");
                setAppointmentData({ name: "", email: "" });
              } else {
                reply = `I'm sorry, there was an issue booking your appointment: ${result.message}\n\nWould you like to try a different time?`;
                setBookingStep("collecting_time");
              }
            } else if (/^(no|cancel|nevermind|stop)/i.test(normalized)) {
              reply = "No problem! I've cancelled the booking. Is there anything else I can help you with?";
              setBookingStep("idle");
              setAppointmentData({ name: "", email: "" });
            } else {
              reply = "Please confirm with **Yes** to book the appointment, or **No** to cancel.";
            }
            break;
        }
        
        setMessages((prev) =>
          prev.filter((m) => m.id !== "typing").concat({
            id: `assistant-${Date.now()}`,
            role: "assistant",
            content: reply,
            timestamp: new Date(),
          })
        );
        setIsPending(false);
        return;
      }

      // Check if user wants to schedule an appointment
      if (/(schedule|book|appointment|meet|speak.*specialist|consultation.*time)/i.test(normalized)) {
        reply = beginBooking();
        
        setMessages((prev) =>
          prev.filter((m) => m.id !== "typing").concat({
            id: `assistant-${Date.now()}`,
            role: "assistant",
            content: reply,
            timestamp: new Date(),
          })
        );
        setIsPending(false);
        return;
      }

      // First, try the local knowledge base for instant response
      const localResponse = generateRealityResponse(text.trim(), userContext);
      
      // Check if the response indicates we should offer an appointment
      if (localResponse === "APPOINTMENT_OFFER") {
        reply = beginBooking();
        
        setMessages((prev) =>
          prev.filter((m) => m.id !== "typing").concat({
            id: `assistant-${Date.now()}`,
            role: "assistant",
            content: reply,
            timestamp: new Date(),
          })
        );
        setIsPending(false);
        return;
      }
      
      try {
        // Also try the API for more dynamic responses
        const res = await fetch("/api/troo-world/npc-chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            npcId: NPC_ID,
            message: text.trim(),
            sessionId,
            worldId: "landing-page",
            userContext: {
              isRegistered: userContext.isRegistered,
              hasJoinedCommunity: userContext.hasJoinedCommunity,
              username: userContext.username,
            },
          }),
        });

        if (res.ok) {
          const data = await res.json();
          // Use API response if available, otherwise use local knowledge base
          reply = data.response || data.reply || localResponse;
          if (data.sessionId) setSessionId(data.sessionId);
        } else {
          // Fall back to local knowledge base
          reply = localResponse;
        }
      } catch {
        // Fall back to local knowledge base
        reply = localResponse;
      }

      setMessages((prev) =>
        prev
          .filter((m) => m.id !== "typing")
          .concat({
            id: `assistant-${Date.now()}`,
            role: "assistant",
            content: reply,
            timestamp: new Date(),
          })
      );
      setIsPending(false);
    },
    [isPending, sessionId, userContext, bookingStep, appointmentData, availableSlots, onboardingStep, intakeStep, welcomeCenter]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendMessage(input);
  };

  return (
    <>
      {/* Custom CSS for neon pulse animation */}
      <style jsx>{`
        @keyframes neonPulse {
          0%, 100% {
            box-shadow: 0 0 5px ${NEON_BLUE}, 0 0 10px ${NEON_BLUE}, 0 0 20px ${NEON_BLUE}, 0 0 40px ${NEON_BLUE};
            border-color: ${NEON_BLUE};
          }
          50% {
            box-shadow: 0 0 10px ${NEON_BLUE}, 0 0 20px ${NEON_BLUE}, 0 0 40px ${NEON_BLUE}, 0 0 80px ${NEON_BLUE};
            border-color: #fff;
          }
        }
        @keyframes hudFloat {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-2px); }
        }
        @keyframes scanline {
          0% { transform: translateY(-100%); }
          100% { transform: translateY(100%); }
        }
      `}</style>

      {/* Floating Avatar Button */}
      {!isOpen && (
        <button
          onClick={() => {
            void trackSiteEvent({
              path: "/",
              eventType: "agent_interaction",
              metadata: {
                ...landingCtaMetadata({
                  eventName: LANDING_HOME_SITE_EVENTS.REALITY_WIDGET_OPEN,
                  source: "landing_reality_widget",
                  route: "/",
                  label: "Open REALITY assistant",
                }),
              },
            });
            setIsOpen(true);
          }}
          className="fixed bottom-6 right-6 z-50 group"
          aria-label="Open chat with REALITY"
        >
          <div className="relative flex flex-col items-center">
            {/* Name label with neon style - ABOVE the avatar */}
            <div className="mb-2 whitespace-nowrap">
              <span 
                className="text-sm font-bold px-4 py-1.5 rounded-full tracking-wider"
                style={{
                  color: NEON_BLUE,
                  backgroundColor: "rgba(0, 0, 0, 0.7)",
                  border: `1px solid ${NEON_BLUE}`,
                  boxShadow: `0 0 10px ${NEON_BLUE}40`,
                  textShadow: `0 0 10px ${NEON_BLUE}`,
                }}
              >
                REALITY
              </span>
            </div>
            
            {/* Avatar container */}
            <div className="relative">
              {/* Neon glow effect */}
              <div 
                className="absolute inset-[-8px] rounded-full opacity-70 group-hover:opacity-100 transition-opacity"
                style={{
                  background: `radial-gradient(circle, ${NEON_BLUE}40 0%, transparent 70%)`,
                  filter: "blur(12px)",
                  animation: "neonPulse 2s ease-in-out infinite",
                }}
              />
              
              {/* Avatar image with neon border - doubled size from 64px to 128px */}
              <div 
                className="relative w-32 h-32 rounded-full overflow-hidden group-hover:scale-110 transition-transform cursor-pointer"
                style={{
                  border: `4px solid ${NEON_BLUE}`,
                  boxShadow: NEON_BLUE_GLOW,
                  animation: "neonPulse 2s ease-in-out infinite",
                }}
              >
                <Image
                  src="/reality-avatar.png"
                  alt="REALITY"
                  fill
                  className="object-cover"
                  sizes="128px"
                />
              </div>
              
              {/* Status indicator - scaled up proportionally */}
              <div 
                className="absolute -top-1 -right-1 w-7 h-7 rounded-full flex items-center justify-center"
                style={{
                  backgroundColor: "#00FF88",
                  boxShadow: "0 0 10px #00FF88, 0 0 20px #00FF88",
                  border: "2px solid rgba(0,0,0,0.8)",
                }}
              >
                <span className="text-[10px] font-bold text-black">AI</span>
              </div>
            </div>
          </div>
        </button>
      )}

      {/* Chat Window - Glass HUD Style */}
      {isOpen && (
        <div 
          className="fixed bottom-6 right-6 z-50 w-[380px] max-w-[calc(100vw-48px)] h-[520px] max-h-[calc(100vh-120px)] flex flex-col overflow-hidden rounded-2xl"
          style={{
            background: "linear-gradient(135deg, rgba(0, 20, 40, 0.85) 0%, rgba(0, 10, 30, 0.9) 50%, rgba(0, 20, 40, 0.85) 100%)",
            backdropFilter: "blur(20px)",
            border: `2px solid ${NEON_BLUE}`,
            boxShadow: `0 0 30px ${NEON_BLUE}40, inset 0 0 60px rgba(0, 212, 255, 0.05)`,
          }}
        >
          {/* Scanline overlay effect */}
          <div 
            className="absolute inset-0 pointer-events-none opacity-[0.03] z-10"
            style={{
              background: "repeating-linear-gradient(0deg, transparent, transparent 2px, rgba(0, 212, 255, 0.1) 2px, rgba(0, 212, 255, 0.1) 4px)",
            }}
          />

          {/* Header */}
          <div 
            className="flex items-center justify-between px-4 py-3 border-b relative z-20"
            style={{
              background: "linear-gradient(90deg, rgba(0, 212, 255, 0.1) 0%, rgba(0, 212, 255, 0.05) 50%, rgba(0, 212, 255, 0.1) 100%)",
              borderColor: `${NEON_BLUE}60`,
            }}
          >
            <div className="flex items-center gap-3">
              <div 
                className="relative w-11 h-11 rounded-full overflow-hidden"
                style={{
                  border: `2px solid ${NEON_BLUE}`,
                  boxShadow: `0 0 15px ${NEON_BLUE}60`,
                }}
              >
                <Image
                  src="/reality-avatar.png"
                  alt="REALITY"
                  fill
                  className="object-cover"
                  sizes="44px"
                />
              </div>
              <div style={{ animation: "hudFloat 3s ease-in-out infinite" }}>
                <h3 
                  className="font-bold tracking-wider"
                  style={{ 
                    color: NEON_BLUE, 
                    textShadow: `0 0 10px ${NEON_BLUE}`,
                    letterSpacing: "0.1em",
                  }}
                >
                  {NPC_NAME}
                </h3>
                <p 
                  className="text-xs tracking-wide"
                  style={{ 
                    color: "#00FF88",
                    textShadow: "0 0 8px #00FF88",
                  }}
                >
                  ● ONLINE
                </p>
              </div>
            </div>
            <button
              onClick={() => setIsOpen(false)}
              className="p-2 rounded-lg transition-all hover:scale-110"
              style={{
                color: NEON_BLUE,
                border: `1px solid ${NEON_BLUE}40`,
                backgroundColor: "rgba(0, 212, 255, 0.1)",
              }}
              aria-label="Close chat"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Messages - HUD floating text style */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4 relative z-20">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
                style={{ animation: "hudFloat 4s ease-in-out infinite" }}
              >
                {msg.isTyping ? (
                  <div 
                    className="rounded-xl px-4 py-3"
                    style={{
                      background: "rgba(0, 212, 255, 0.1)",
                      border: `1px solid ${NEON_BLUE}40`,
                    }}
                  >
                    <div className="flex gap-1.5">
                      <span 
                        className="w-2 h-2 rounded-full animate-bounce" 
                        style={{ backgroundColor: NEON_BLUE, boxShadow: `0 0 8px ${NEON_BLUE}`, animationDelay: "0ms" }} 
                      />
                      <span 
                        className="w-2 h-2 rounded-full animate-bounce" 
                        style={{ backgroundColor: NEON_BLUE, boxShadow: `0 0 8px ${NEON_BLUE}`, animationDelay: "150ms" }} 
                      />
                      <span 
                        className="w-2 h-2 rounded-full animate-bounce" 
                        style={{ backgroundColor: NEON_BLUE, boxShadow: `0 0 8px ${NEON_BLUE}`, animationDelay: "300ms" }} 
                      />
                    </div>
                  </div>
                ) : (
                  <div
                    className="max-w-[85%] rounded-xl px-4 py-3"
                    style={{
                      background: msg.role === "user" 
                        ? "linear-gradient(135deg, rgba(0, 212, 255, 0.3) 0%, rgba(0, 150, 200, 0.2) 100%)"
                        : "rgba(0, 40, 60, 0.6)",
                      border: `1px solid ${msg.role === "user" ? NEON_BLUE : `${NEON_BLUE}40`}`,
                      boxShadow: msg.role === "user" ? `0 0 15px ${NEON_BLUE}30` : "none",
                    }}
                  >
                    <div 
                      className="text-sm whitespace-pre-wrap font-light tracking-wide"
                      style={{
                        color: msg.role === "user" ? "#fff" : "rgba(200, 240, 255, 0.95)",
                        textShadow: msg.role === "user" ? `0 0 8px ${NEON_BLUE}` : "none",
                      }}
                    >
                      {msg.role === "assistant" ? renderMessageContent(msg.content) : msg.content}
                    </div>
                  </div>
                )}
              </div>
            ))}
            <div ref={messagesEndRef} />
          </div>

          {/* Input - HUD style */}
          <form 
            onSubmit={handleSubmit} 
            className="p-3 relative z-20"
            style={{
              borderTop: `1px solid ${NEON_BLUE}40`,
              background: "rgba(0, 20, 40, 0.5)",
            }}
          >
            <div className="flex gap-2">
              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Enter message..."
                disabled={isPending}
                className="flex-1 px-4 py-3 rounded-xl text-white placeholder:text-cyan-700 focus:outline-none disabled:opacity-50 tracking-wide"
                style={{
                  background: "rgba(0, 40, 60, 0.5)",
                  border: `1px solid ${NEON_BLUE}50`,
                  boxShadow: `inset 0 0 20px rgba(0, 212, 255, 0.05)`,
                }}
              />
              <button
                type="submit"
                disabled={!input.trim() || isPending}
                className="px-5 py-3 rounded-xl transition-all disabled:opacity-30 disabled:cursor-not-allowed hover:scale-105"
                style={{
                  background: `linear-gradient(135deg, ${NEON_BLUE} 0%, #0088AA 100%)`,
                  boxShadow: `0 0 20px ${NEON_BLUE}60`,
                  border: "none",
                }}
                aria-label="Send message"
              >
                <Send className="w-5 h-5 text-black" />
              </button>
            </div>
          </form>

          {/* Corner decorations - HUD style */}
          <div 
            className="absolute top-0 left-0 w-6 h-6 border-t-2 border-l-2 rounded-tl-2xl pointer-events-none"
            style={{ borderColor: NEON_BLUE }}
          />
          <div 
            className="absolute top-0 right-0 w-6 h-6 border-t-2 border-r-2 rounded-tr-2xl pointer-events-none"
            style={{ borderColor: NEON_BLUE }}
          />
          <div 
            className="absolute bottom-0 left-0 w-6 h-6 border-b-2 border-l-2 rounded-bl-2xl pointer-events-none"
            style={{ borderColor: NEON_BLUE }}
          />
          <div 
            className="absolute bottom-0 right-0 w-6 h-6 border-b-2 border-r-2 rounded-br-2xl pointer-events-none"
            style={{ borderColor: NEON_BLUE }}
          />
        </div>
      )}
    </>
  );
}
