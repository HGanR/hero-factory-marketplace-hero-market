"use client";

import { useEffect, useRef, useState } from "react";

export default function SkipperVerifyEmailPage() {
  const [token, setToken] = useState("");
  const [status, setStatus] = useState<
    "loading" | "ready" | "submitting" |
    "success" | "error"
  >("loading");

  const [message, setMessage] = useState("");

  const initialized = useRef(false);
  const submitting = useRef(false);

  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;

    const params = new URLSearchParams(
      window.location.hash.slice(1)
    );

    const credential = params.get("token") ?? "";

    window.history.replaceState(
      null,
      "",
      window.location.pathname
    );

    if (!/^[a-f0-9]{64}$/.test(credential)) {
      setStatus("error");
      setMessage("This verification link is invalid.");
      return;
    }

    setToken(credential);
    setStatus("ready");
  }, []);

  async function confirmEmail() {
    if (
      status !== "ready" ||
      !token ||
      submitting.current
    ) return;

    submitting.current = true;
    setMessage("");
    setStatus("submitting");

    try {
      const response = await fetch(
        "/api/marketplace/skipper-email-verification",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          credentials: "same-origin",
          cache: "no-store",
          referrerPolicy: "no-referrer",
          signal: AbortSignal.timeout(15000),
          body: JSON.stringify({ token })
        }
      );

      if (
        response.status === 429 ||
        response.status >= 500
      ) {
        setStatus("ready");
        setMessage(
          "Confirmation temporarily unavailable. " +
          "Please try again shortly."
        );
        return;
      }

      const result = await response.json();

      if (!response.ok || result?.verified !== true) {
        setToken("");
        setStatus("error");
        setMessage(
          "Email confirmation was unsuccessful. " +
          "The link may be invalid or expired."
        );
        return;
      }

      setToken("");
      setStatus("success");
      setMessage(
        "Your email has been confirmed. " +
        "Your account approval status is unchanged."
      );

    } catch {
      setStatus("ready");
      setMessage(
        "Connection unavailable. Please try again."
      );
    } finally {
      submitting.current = false;
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-slate-950 px-5 py-12 text-white">
      <section className="w-full max-w-lg rounded-2xl border border-cyan-400/50 bg-slate-900/80 p-8 shadow-[0_0_35px_rgba(34,211,238,0.15)]">

        <p className="text-xs tracking-[0.3em] text-cyan-300">
          TROOTHHURTZ PLATFORM
        </p>

        <h1 className="mt-4 text-3xl font-semibold">
          SKIPPER
        </h1>

        <h2 className="mt-2 text-xl text-cyan-200">
          Confirm your email
        </h2>

        <p className="mt-5 text-sm leading-relaxed text-slate-300">
          Confirm your email address to complete
          enrollment for introductory correspondence,
          onboarding questionnaires and service
          follow-ups from SKIPPER.
        </p>

        {message && (
          <p role="status" className="mt-5 text-sm text-cyan-100">
            {message}
          </p>
        )}

        {status === "loading" && (
          <p className="mt-6 text-slate-400">
            Checking confirmation link...
          </p>
        )}

        {(status === "ready" ||
          status === "submitting") && (
          <button
            type="button"
            disabled={status === "submitting"}
            onClick={confirmEmail}
            className="mt-6 w-full rounded-xl border border-cyan-300 bg-cyan-500/20 px-5 py-3 font-semibold text-cyan-100 hover:bg-cyan-500/40 disabled:opacity-50"
          >
            {status === "submitting"
              ? "Confirming..."
              : "Confirm Email"}
          </button>
        )}

        {status === "success" && (
          <p className="mt-6 text-emerald-300">
            Email verification complete.
          </p>
        )}

        <a
          href="/"
          className="mt-6 block text-center text-sm text-cyan-300 hover:underline"
        >
          Return to TroothHurtz
        </a>

      </section>
    </main>
  );
}
