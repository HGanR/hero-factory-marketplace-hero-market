// src/app/admin/emails-sent/page.tsx
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Mail, ArrowLeft } from "lucide-react";

type EmailRecord = {
  id: string;
  recipientEmail: string;
  emailType: string;
  subject: string;
  body: string;
  status: string;
  failureReason: string | null;
  sentAt: string | null;
  createdAt: string;
};

type IncomingCorrespondence = {
  id: string;
  subject: string;
  bodyText: string;
  receivedAt: string;
  classification: string;
  reviewStatus: string;
  gmailThreadId: string;
};

export default function EmailsSentPage() {
  const router = useRouter();
  const [emails, setEmails] = useState<EmailRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState("");
  const [syncCursor, setSyncCursor] = useState<string | null>(null);
  const [incomingRevision, setIncomingRevision] = useState(0);

  async function syncMailbox() {
    if (syncing) return;

    setSyncing(true);
    setSyncStatus("Retrieving SKIPPER correspondence...");

    try {
      const response = await fetch(
        "/api/admin/emails-sent/sync",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pageToken: syncCursor }),
          cache: "no-store",
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || "Mailbox synchronization unavailable."
        );
      }

      setSyncCursor(
        typeof data.nextPageToken === "string"
          ? data.nextPageToken
          : null
      );

      setSyncStatus(
        `${data.processed} messages processed. ` +
        (data.nextPageToken
          ? "More correspondence is available."
          : "Mailbox page retrieval complete.")
      );

      setIncomingRevision(value => value + 1);

    } catch (error) {
      setSyncStatus(
        error instanceof Error
          ? error.message
          : "Mailbox synchronization unavailable."
      );
    } finally {
      setSyncing(false);
    }
  }
  const [error, setError] = useState("");
  const [selectedAddress, setSelectedAddress] = useState<string | null>(null);
  const addressKey = (address: string) => address.trim().toLowerCase();
  const [history, setHistory] = useState<{ address: string; records: EmailRecord[]; error: string } | null>(null);
  const [incoming, setIncoming] = useState<{
    address: string;
    messages: IncomingCorrespondence[];
    truncated: boolean;
    error: string;
  } | null>(null);

  useEffect(() => {
    setIncoming(null);
    if (!selectedAddress) return;

    const address = selectedAddress;
    const controller = new AbortController();

    async function loadIncoming() {
      try {
        const response = await fetch(
          "/api/admin/emails-sent/incoming?recipient=" +
            encodeURIComponent(address),
          {
            signal: controller.signal,
            cache: "no-store",
          }
        );

        const data = await response.json();

        if (!response.ok || !Array.isArray(data.messages)) {
          throw new Error("Incoming correspondence unavailable.");
        }

        if (!controller.signal.aborted) {
          setIncoming({
            address,
            messages: data.messages,
            truncated: data.truncated === true,
            error: "",
          });
        }
      } catch {
        if (!controller.signal.aborted) {
          setIncoming({
            address,
            messages: [],
            truncated: false,
            error: "Incoming correspondence is unavailable.",
          });
        }
      }
    }

    void loadIncoming();
    return () => controller.abort();
  }, [selectedAddress, incomingRevision]);

  const addressHistory = history?.address === selectedAddress ? history?.records ?? [] : [];
  useEffect(() => {
    if (!selectedAddress) return;
    const controller = new AbortController();
    setHistory(null);
    const address = selectedAddress;
    async function loadHistory() {
      try {
        const res = await fetch("/api/admin/emails-sent?recipient=" + encodeURIComponent(address), { signal: controller.signal, cache: "no-store" });
        const data = await res.json();
        if (!res.ok || !Array.isArray(data.emails)) throw new Error("Unable to load recipient history.");
        if (!controller.signal.aborted) setHistory({ address, records: data.emails, error: "" });
      } catch {
        if (!controller.signal.aborted) setHistory({ address, records: [], error: "Unable to load recipient history." });
      }
    }
    void loadHistory();
    return () => controller.abort();
  }, [selectedAddress]);

  useEffect(() => {
    const isAdmin = localStorage.getItem("adminLoggedIn") === "true";
    if (!isAdmin) {
      router.push("/admin");
      return;
    }
  }, [router]);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const res = await fetch("/api/admin/emails-sent");
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || "Failed to load emails");
        if (active) setEmails(Array.isArray(data?.emails) ? data.emails : []);
      } catch (err: unknown) {
        if (active) setError(err instanceof Error ? err.message : "Failed to load emails");
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-cyan-900 to-slate-900 text-white">
      <div className="px-6 py-5 border-b border-cyan-500/30 flex items-center justify-between">
        <div>
          <div className="text-xl font-bold flex items-center gap-2">
            <Mail className="h-5 w-5 text-cyan-300" />
            EMAILS SENT
          </div>
          <div className="text-xs text-slate-300 mt-1">
            Outbound emails tracked by the notification service (marketplace registrations, password resets, etc.)
          </div>
        </div>
        <Link
          href="/admin"
          className="flex items-center gap-2 px-3 py-2 rounded-lg border border-cyan-500/40 text-cyan-300 hover:bg-cyan-500/20 transition-colors text-sm"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Admin
        </Link>
      </div>
      <div className="p-6">
        <div className="mb-5 rounded-lg border border-cyan-500/40 bg-black/40 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold text-cyan-300">
                SKIPPER Mailbox
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Read-only correspondence synchronization.
                No emails will be transmitted.
              </p>
            </div>

            <button
              type="button"
              disabled={syncing}
              onClick={syncMailbox}
              className="rounded-lg border border-cyan-400/50 px-4 py-2 text-sm text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-50"
            >
              {syncing
                ? "Synchronizing..."
                : syncCursor
                  ? "Retrieve Next Page"
                  : "Sync SKIPPER Mailbox"}
            </button>
          </div>

          {syncStatus && (
            <p role="status" className="mt-3 text-sm text-slate-300">
              {syncStatus}
            </p>
          )}
        </div>
        {selectedAddress !== null && !loading && !error && (
          <section className="mb-6 rounded-lg border border-cyan-500/40 bg-black/40 p-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <h2 className="font-semibold break-all">{selectedAddress} — correspondence history</h2>
              <button type="button" onClick={() => setSelectedAddress(null)} className="text-cyan-300 underline">Close history</button>
            </div>
            <p className="text-xs text-slate-300 mt-2">Showing up to 500 outbound records for this address. SENT means submitted to the provider, not confirmed delivered.</p>
            {history?.address !== selectedAddress ? <p role="status">Loading correspondence…</p> : history.error ? <p role="alert" className="text-red-300">{history.error}</p> : addressHistory.length === 0 ? <p>No outbound records found.</p> : null}
            {addressHistory.map(record => (
              <div key={record.id} className="mt-3 border-t border-slate-700 pt-3">
                <div className="text-sm font-medium">{record.subject}</div>
                {record.emailType === "SKIPPER_OUTREACH" && <details className="mt-2"><summary className="cursor-pointer text-cyan-300">Read message</summary><p className="whitespace-pre-wrap break-words text-sm mt-2">{record.body}</p></details>}
                <div className="text-xs text-slate-300">{new Date(record.sentAt ?? record.createdAt).toLocaleString()} · {record.status}</div>
                {(record.status === "FAILED" || record.status === "BOUNCED") && <div role="alert" className="text-sm text-red-300 mt-1">Delivery alert: {record.failureReason || record.status}</div>}
              </div>
            ))}
            <div className="mt-6 border-t border-cyan-500/40 pt-5">
              <h3 className="text-lg font-semibold text-cyan-300">
                Incoming correspondence
              </h3>

              <p className="mt-1 text-xs text-slate-400">
                Sender matches are not proof of authenticated identity.
                Payment claims require independent verification.
              </p>

              {incoming?.address !== selectedAddress ? (
                <p role="status" className="mt-3 text-sm">
                  Loading incoming correspondence...
                </p>
              ) : incoming.error ? (
                <p role="alert" className="mt-3 text-sm text-amber-300">
                  {incoming.error}
                </p>
              ) : (
                <>
                  {incoming.messages.length === 0 && (
                    <p className="mt-3 text-sm text-slate-300">
                      No stored incoming correspondence found.
                    </p>
                  )}

                  {incoming.messages.map(message => (
                    <article
                      key={message.id}
                      className="mt-3 rounded-lg border border-cyan-500/20 bg-slate-900/60 p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-cyan-300">
                          INCOMING
                        </span>
                        <span className="text-xs text-slate-400">
                          {new Date(message.receivedAt).toLocaleString()}
                        </span>
                      </div>

                      <h4 className="mt-2 font-medium break-words">
                        {message.subject || "(No subject)"}
                      </h4>

                      <div className="mt-2 text-xs text-slate-400">
                        {message.classification === "THREAD_ADDRESS_MATCH"
                          ? "Associated outreach thread"
                          : "Registered sender address match"}
                        {" · "}
                        {message.reviewStatus === "PENDING"
                          ? "Awaiting review"
                          : message.reviewStatus}
                      </div>

                      <details className="mt-3">
                        <summary className="cursor-pointer text-sm text-cyan-300">
                          Read incoming message
                        </summary>
                        <p className="mt-3 whitespace-pre-wrap break-words text-sm text-slate-200">
                          {message.bodyText || "No plain-text content available."}
                        </p>
                      </details>
                    </article>
                  ))}

                  {incoming.truncated && (
                    <p className="mt-3 text-xs text-amber-300">
                      Showing the latest 100 incoming messages.
                      Older correspondence is not displayed.
                    </p>
                  )}
                </>
              )}
            </div>
          </section>
        )}
        {loading ? (
          <div className="text-slate-300">Loading…</div>
        ) : error ? (
          <div className="text-red-400">{error}</div>
        ) : emails.length === 0 ? (
          <div className="text-slate-300">No emails sent yet.</div>
        ) : (
          <div className="bg-black/50 rounded-lg border border-cyan-500/30 overflow-x-auto">
            <table className="w-full min-w-[900px]">
              <thead className="bg-slate-800">
                <tr>
                  <th className="px-4 py-3 text-left text-sm text-slate-400">Sent</th>
                  <th className="px-4 py-3 text-left text-sm text-slate-400">To</th>
                  <th className="px-4 py-3 text-left text-sm text-slate-400">Type</th>
                  <th className="px-4 py-3 text-left text-sm text-slate-400">Subject</th>
                  <th className="px-4 py-3 text-left text-sm text-slate-400">Status</th>
                </tr>
              </thead>
              <tbody>
                {emails.map((e) => (
                  <tr key={e.id} className="border-t border-slate-700">
                    <td className="px-4 py-3 text-sm text-slate-200">
                      {(e.sentAt ? new Date(e.sentAt) : new Date(e.createdAt)).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-200"><button type="button" onClick={() => setSelectedAddress(addressKey(e.recipientEmail))} className="text-cyan-300 underline text-left break-all">{e.recipientEmail}</button>{emails.some(record => addressKey(record.recipientEmail) === addressKey(e.recipientEmail) && (record.status === "FAILED" || record.status === "BOUNCED")) && <div className="text-xs text-red-300 mt-1">Delivery alert in history</div>}</td>
                    <td className="px-4 py-3 text-sm text-slate-300">{e.emailType}</td>
                    <td className="px-4 py-3 text-sm text-slate-200 max-w-[280px] truncate" title={e.subject}>
                      {e.subject}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`text-xs font-medium px-2 py-1 rounded ${
                          e.status === "SENT"
                            ? "bg-green-500/30 text-green-300"
                            : e.status === "FAILED" || e.status === "BOUNCED"
                              ? "bg-red-500/30 text-red-300"
                              : "bg-amber-500/30 text-amber-300"
                        }`}
                      >
                        {e.status}
                      </span>
                      {e.failureReason && (
                        <div className="text-xs text-red-400 mt-1 truncate max-w-[200px]" title={e.failureReason}>
                          {e.failureReason}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
