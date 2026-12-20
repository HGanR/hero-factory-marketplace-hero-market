"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";

type Consultant = {
  userId: number;
  displayName: string;
  specialty?: string;
  avatarUrl?: string;
};

const fieldClass = "w-full min-w-0 rounded-lg border border-cyan-400/40 bg-slate-950/70 px-3 py-2 text-sm text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300 [color-scheme:dark]";
const signInHref = "/?auth=login&returnTo=%2F%3Fservice%3Dconsultations";

export function LandingConsultationPanel({ isLoggedIn, pillClass }: { isLoggedIn: boolean; pillClass: string }) {
  const [consultants, setConsultants] = useState<Consultant[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [date, setDate] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [requiresLogin, setRequiresLogin] = useState(false);
  const [message, setMessage] = useState("");
  const [booked, setBooked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const inFlight = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch("/api/consultants", { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!Array.isArray(data.consultants)) throw new Error();
        if (!controller.signal.aborted) setConsultants(data.consultants);
      } catch {
        if (!controller.signal.aborted) setLoadError(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, []);

  async function book(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || booked) return;
    setMessage("");
    if (!isLoggedIn || requiresLogin) {
      setRequiresLogin(true);
      return;
    }
    const scheduledAtMs = new Date(date).getTime();
    if (!selected || !consultants.some(person => person.userId === selected)) {
      setMessage("Select a consultant.");
      return;
    }
    if (!Number.isFinite(scheduledAtMs) || scheduledAtMs < Date.now() + 5 * 60 * 1000) {
      setMessage("Choose a date and time at least five minutes from now.");
      return;
    }
    if (!name.trim() || !email.trim()) {
      setMessage("Enter your name and email.");
      return;
    }
    inFlight.current = true;
    setSubmitting(true);
    try {
      const response = await fetch("/api/consultations/book", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          consultantUserId: selected,
          scheduledAtMs,
          clientNote: `Contact name: ${name.trim()}\nContact email: ${email.trim()}`,
        }),
      });
      if (response.status === 401) {
        setRequiresLogin(true);
        setMessage("Your session needs to be renewed. Sign in or open the full consultation page.");
        return;
      }
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (data.success !== true) throw new Error();
      setBooked(true);
      setMessage("Your consultation has been recorded. The consultant’s availability is not verified here.");
    } catch {
      setMessage("We could not verify your booking. Check the full consultations page before attempting another booking.");
    } finally {
      setSubmitting(false);
      inFlight.current = false;
    }
  }

  if (loading) return <p className="mt-3 text-sm text-cyan-100" role="status">Loading consultants…</p>;
  if (loadError || !consultants.length) return <p className="mt-3 text-sm text-slate-200" role="status">{loadError ? "Consultants could not be loaded." : "No consultants are currently listed."} You can open the full consultation page below.</p>;
  return (
    <form onSubmit={book} className="mt-4 space-y-3 text-sm">
      <fieldset disabled={booked || submitting} className="space-y-3 min-w-0">
        <legend className="font-semibold text-cyan-100">Choose your consultant</legend>
        <div className="flex flex-wrap gap-3 max-h-56 overflow-y-auto py-1">
          {consultants.map(person => (
            <button key={person.userId} type="button" aria-pressed={selected === person.userId}
              className={`flex w-24 flex-col items-center gap-1 rounded-lg border p-2 text-center text-xs transition ${selected === person.userId ? "border-cyan-300 bg-cyan-400/15 shadow-[0_0_12px_#00d1ff66]" : "border-transparent hover:border-cyan-400/50"}`}
              onClick={() => setSelected(person.userId)}>
              <span className="relative grid h-14 w-14 place-items-center overflow-hidden rounded-full border border-cyan-400/70 bg-slate-800 text-lg font-semibold text-cyan-100">
                {person.displayName.slice(0, 1).toUpperCase()}
                {person.avatarUrl && <img alt="" src={person.avatarUrl} loading="lazy" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover" onError={e => { e.currentTarget.style.display = "none"; }} />}
              </span>
              <span className="break-words text-white">{person.displayName}</span>
            </button>
          ))}
        </div>
        {selected !== null && <p className="text-cyan-100">Selected: {consultants.find(person => person.userId === selected)?.displayName}</p>}
        <label className="block space-y-1"><span className="text-cyan-100">Preferred date and time (your local time)</span>
          <input required type="datetime-local" value={date} onChange={e => setDate(e.target.value)} className={fieldClass} />
        </label>
        <p className="text-xs text-slate-300">Consultant availability is not checked by this calendar.</p>
        <label className="block space-y-1"><span className="text-cyan-100">Your name</span>
          <input required maxLength={150} autoComplete="name" value={name} onChange={e => setName(e.target.value)} className={fieldClass} />
        </label>
        <label className="block space-y-1"><span className="text-cyan-100">Your email</span>
          <input required maxLength={254} type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} className={fieldClass} />
        </label>
        <p className="text-xs text-slate-300">Your name and email will be included in the booking note shared with your consultant.</p>
      </fieldset>
      {(!isLoggedIn || requiresLogin) ? (
        <div className="space-y-2">
          <p className="text-xs text-slate-300">Sign in to submit your booking. You may need to reselect your details after signing in.</p>
          <a className={pillClass} href={signInHref}>Sign in to book</a>
        </div>
      ) : <button type="submit" className={pillClass} disabled={!selected || submitting || booked}>{booked ? "Booking recorded" : submitting ? "Submitting…" : "Book consultation"}</button>}
      {message && <p role="status" className="text-sm text-cyan-100">{message}</p>}
    </form>
  );
}
