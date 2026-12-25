"use client";

import { WorkforceCreationStudio } from "./WorkforceCreationStudio";
import type {
  WorkforceStudioSubmit,
} from "@/lib/executive-agent/workforce/workforce-studio-submission";

import {
  useEffect,
  useMemo,
  useState,
} from "react";

import type {
  ExecutiveWorkforceIntelligence,
} from "@/lib/executive-agent/workforce/workforce-intelligence-reader";

const API = "/api/admin/executive-agent/workforce";

type Intelligence = ExecutiveWorkforceIntelligence;

type Agent = Intelligence["workforce"]["agents"][number];

function AgentPortrait({
  agent,
  available,
}: {
  agent: Agent;
  available: boolean;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [agent.id, available]);

  return (
    <div className="relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-xl border border-cyan-400/20 bg-slate-950/80">
      {available && !failed ? (
        <img
          src={`${API}/portrait?agentId=${encodeURIComponent(agent.id)}`}
          alt={`${agent.name} portrait`}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <span
          aria-label="Portrait unavailable"
          className="text-4xl font-light text-cyan-300/70"
        >
          {agent.name.trim().slice(0, 2).toUpperCase() || "AI"}
        </span>
      )}
    </div>
  );
}

export default function ExecutiveAgentCommandCenter({
  onSubmitWorkforceDesign,
}: {
  onSubmitWorkforceDesign?: WorkforceStudioSubmit;
}) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Intelligence | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [revision, setRevision] = useState(0);

  const [tab, setTab] = useState<
    "agents" | "network" | "buildings" | "assignments"
  >("agents");

  useEffect(() => {
    if (!open) return;

    const controller = new AbortController();

    setLoading(true);
    setError("");
    setData(null);

    async function load() {
      try {
        const response = await fetch(API, {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new Error("Registry unavailable");
        }

        const result: Intelligence = await response.json();

        if (
          result.readOnly !== true ||
          !Array.isArray(result.workforce?.agents) ||
          !Array.isArray(result.workforce?.visualAssets)
        ) {
          throw new Error("Invalid registry response");
        }

        if (!controller.signal.aborted) {
          setData(result);
        }
      } catch {
        if (!controller.signal.aborted) {
          setError(
            "Operational intelligence is unavailable. Please refresh."
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => controller.abort();
  }, [open, revision]);

  const assets = useMemo(
    () => new Map(
      (data?.workforce.visualAssets ?? []).map(
        asset => [asset.agentId, asset]
      )
    ),
    [data]
  );

  const agents = useMemo(() => {
    const query = search.trim().toLowerCase();

    return (data?.workforce.agents ?? []).filter(
      agent =>
        !query ||
        [
          agent.name,
          agent.description,
          agent.runtimeType,
          agent.status,
        ].some(value =>
          value?.toLowerCase().includes(query)
        )
    );
  }, [data, search]);

  function displayCount(value: number | null | undefined) {
    return value ?? "Unknown";
  }

  return (
    <section className="space-y-3">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="skipper-workforce-center"
        onClick={() => setOpen(value => !value)}
        className="w-full rounded-xl border border-yellow-200 bg-yellow-400 px-5 py-4 text-sm font-bold tracking-wide text-slate-950 shadow-[0_0_24px_rgba(250,204,21,0.24)] transition hover:bg-yellow-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-yellow-200"
      >
        AGENT FOUNDRY · BUILDING COMMAND CENTER
        <span className="ml-3">{open ? "−" : "+"}</span>
      </button>

      {open && (
        <div
          id="skipper-workforce-center"
          className="space-y-5 rounded-2xl border border-cyan-400/30 bg-slate-950/70 p-4 shadow-[0_0_32px_rgba(34,211,238,0.08)] backdrop-blur-md sm:p-6"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs uppercase tracking-[0.2em] text-cyan-400">
                SKIPPER Executive Operations
              </p>
              <h2 className="mt-1 text-xl font-semibold text-white">
                Neural Agent Foundry
              </h2>
              <p className="mt-2 text-xs text-slate-400">
                Authenticated operational intelligence · Read-only
              </p>
            </div>

            <button
              type="button"
              disabled={loading}
              onClick={() => setRevision(value => value + 1)}
              className="rounded-lg border border-cyan-400/30 px-4 py-2 text-xs text-cyan-300 transition hover:bg-cyan-400/10 disabled:opacity-50"
            >
              Refresh intelligence
            </button>
          </div>

          <WorkforceCreationStudio
            onSubmitDesign={onSubmitWorkforceDesign}
          />

          {loading && (
            <p role="status" className="text-sm text-cyan-300">
              Retrieving authorized operational intelligence…
            </p>
          )}

          {error && (
            <p role="alert" className="text-sm text-amber-300">
              {error}
            </p>
          )}

          {data && (
            <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {[
                  ["Owned agents", data.workforce.summary.totalAgents],
                  ["Assigned agents", data.workforce.summary.assignedAgents],
                  ["Unassigned agents", data.workforce.summary.unassignedAgents],
                  ["Unresolved bindings", data.workforce.summary.unresolvedBindings],
                ].map(([label, count]) => (
                  <div
                    key={label}
                    className="rounded-xl border border-cyan-400/20 bg-cyan-950/20 p-4"
                  >
                    <p className="text-xs text-slate-400">
                      {label}
                    </p>
                    <p className="mt-2 text-2xl font-semibold text-cyan-200">
                      {displayCount(count as number | null)}
                    </p>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-2">
                {(["agents", "network", "buildings", "assignments"] as const).map(item => (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={tab === item}
                    onClick={() => setTab(item)}
                    className={`rounded-lg border px-4 py-2 text-sm capitalize transition ${
                      tab === item
                        ? "border-cyan-300 bg-cyan-400/15 text-cyan-200"
                        : "border-slate-700 text-slate-400 hover:border-cyan-400/50"
                    }`}
                  >
                    {item}
                  </button>
                ))}
              </div>

              {tab === "agents" && (
                <div className="space-y-4">
                  <input
                    type="search"
                    aria-label="Search authorized agents"
                    placeholder="Search agents, roles or status..."
                    value={search}
                    onChange={event => setSearch(event.target.value)}
                    className="w-full rounded-xl border border-cyan-400/25 bg-slate-950 px-4 py-3 text-sm text-white outline-none focus:border-cyan-300"
                  />

                  <p className="text-xs text-slate-400">
                    Showing {agents.length} of {data.workforce.agents.length} owned agents
                  </p>

                  {agents.length === 0 && (
                    <p className="text-sm text-slate-400">
                      No authorized agents match this view.
                    </p>
                  )}

                  <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
                    {agents.map(agent => {
                      const asset = assets.get(agent.id);

                      return (
                        <article
                          key={agent.id}
                          className="min-w-0 space-y-3 rounded-xl border border-cyan-400/20 bg-slate-900/60 p-3 transition hover:border-cyan-300/70 hover:shadow-[0_0_20px_rgba(34,211,238,0.12)]"
                        >
                          <AgentPortrait
                            agent={agent}
                            available={asset?.profile.status === "available"}
                          />

                          <div>
                            <h3 className="break-words font-semibold text-white">
                              {agent.name}
                            </h3>
                            <p className="text-xs text-cyan-300">
                              {agent.runtimeType ?? "Runtime unspecified"}
                            </p>
                          </div>

                          <p className="line-clamp-3 text-xs text-slate-400">
                            {agent.description ?? "No description recorded."}
                          </p>

                          <dl className="space-y-1 text-xs">
                            <div className="flex justify-between gap-2">
                              <dt className="text-slate-400">Status</dt>
                              <dd className="text-cyan-200">{agent.status}</dd>
                            </div>
                            <div className="flex justify-between gap-2">
                              <dt className="text-slate-400">Assignment</dt>
                              <dd className="text-cyan-200">{agent.assignmentStatus}</dd>
                            </div>
                            <div className="flex justify-between gap-2">
                              <dt className="text-slate-400">GLB record</dt>
                              <dd className="text-cyan-200">
                                {asset?.character.status ?? "unknown"}
                              </dd>
                            </div>
                            <div className="flex justify-between gap-2">
                              <dt className="text-slate-400">Animations</dt>
                              <dd className="text-cyan-200">
                                {displayCount(asset?.character.animationCount)}
                              </dd>
                            </div>
                          </dl>

                          <details className="rounded-lg border border-cyan-400/15 p-2 text-xs">
                            <summary className="cursor-pointer text-cyan-300">
                              Assignment records
                            </summary>

                            {agent.assignmentStatus === "unknown" ? (
                              <p className="mt-2 text-slate-400">
                                Assignment source unavailable.
                              </p>
                            ) : agent.assignments.length === 0 ? (
                              <p className="mt-2 text-slate-400">
                                No binding records.
                              </p>
                            ) : (
                              agent.assignments.map(assignment => (
                                <div
                                  key={assignment.id}
                                  className="mt-2 break-all text-slate-400"
                                >
                                  {assignment.worldId} / {assignment.buildingId}
                                </div>
                              ))
                            )}
                          </details>
                        </article>
                      );
                    })}
                  </div>
                </div>
              )}

              {tab === "network" && (
                <div className="space-y-4">
                  <div className="mx-auto max-w-sm rounded-2xl border border-yellow-300/60 bg-yellow-400/10 p-5 text-center shadow-[0_0_24px_rgba(250,204,21,0.12)]">
                    <p className="text-xs uppercase tracking-widest text-yellow-300">Executive intelligence</p>
                    <h3 className="mt-2 text-xl font-semibold text-white">SKIPPER</h3>
                    <p className="mt-1 text-xs text-slate-300">Advisory oversight · Existing approval workflow</p>
                  </div>
                  <p className="text-center text-xs text-slate-400">
                    Authorized workforce directory — connections represent visibility, not delegated authority.
                  </p>
                  <div aria-hidden="true" className="mx-auto h-6 w-px bg-cyan-400/60" />
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    {data.workforce.agents.map(agent => (
                      <article key={agent.id} className="relative min-w-0 rounded-xl border border-cyan-400/30 bg-slate-900/60 p-3">
                        <div className="flex items-center gap-3">
                          <div className="w-14 shrink-0">
                            <AgentPortrait agent={agent} available={assets.get(agent.id)?.profile.status === "available"} />
                          </div>
                          <div className="min-w-0">
                            <h4 className="break-words text-sm font-semibold text-white">{agent.name}</h4>
                            <p className="text-xs text-cyan-300">{agent.runtimeType ?? "Runtime unspecified"}</p>
                            <p className="text-xs text-slate-400">{agent.status}</p>
                          </div>
                        </div>
                        <p className="mt-3 text-xs text-slate-300">{agent.description ?? "No recorded duties."}</p>
                        <p className="mt-3 text-xs text-cyan-200">Building bindings: {agent.assignmentStatus}</p>
                        {agent.assignments.map(binding => (
                          <p key={binding.id} className="mt-1 break-all text-xs text-slate-400">{binding.worldId} / {binding.buildingId}</p>
                        ))}
                      </article>
                    ))}
                  </div>
                  {data.workforce.agents.length === 0 && <p className="text-sm text-slate-400">No authorized workforce records returned.</p>}
                </div>
              )}

              {tab === "buildings" && (
                <div className="space-y-3">
                  <h3 className="text-sm font-semibold text-cyan-200">
                    Troo Town building intelligence
                  </h3>

                  {!data.town ? (
                    <p className="text-sm text-slate-400">
                      Town intelligence: {data.townSourceStatus}.
                    </p>
                  ) : data.town.snapshot.sourceStatus !== "available" ? (
                    <p className="text-sm text-slate-400">
                      Saved town snapshot unavailable.
                    </p>
                  ) : (
                    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                      {data.town.snapshot.placements.map(building => (
                        <article
                          key={building.buildingId}
                          className="rounded-xl border border-cyan-400/20 bg-slate-900/60 p-4"
                        >
                          <h4 className="font-semibold text-white">
                            {building.name}
                          </h4>
                          <p className="mt-1 text-xs text-cyan-300">
                            {building.classification}
                          </p>
                          <p className="mt-1 text-xs text-slate-400">
                            {building.visible ? "Visible" : "Hidden"}
                          </p>
                          <p className="mt-2 break-words text-xs text-slate-400">
                            {building.serviceDestinations.join(", ") ||
                              "No verified service destination"}
                          </p>
                        </article>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {tab === "assignments" && (
                <div className="space-y-3">
                  <h3 className="text-sm font-semibold text-cyan-200">
                    Troo Town assignment records
                  </h3>

                  {!data.town ? (
                    <p className="text-sm text-slate-400">
                      Town intelligence: {data.townSourceStatus}.
                    </p>
                  ) : data.town.sources.assignments !== "available" ? (
                    <p className="text-sm text-slate-400">
                      Assignment source unavailable.
                    </p>
                  ) : data.town.assignments.length === 0 ? (
                    <p className="text-sm text-slate-400">
                      No assignment records returned.
                    </p>
                  ) : (
                    data.town.assignments.map(assignment => (
                      <article
                        key={assignment.buildingId}
                        className="rounded-xl border border-cyan-400/20 bg-slate-900/60 p-4"
                      >
                        <h4 className="font-semibold text-white">
                          {assignment.buildingName ?? assignment.buildingId}
                        </h4>
                        <p className="mt-1 text-sm text-cyan-200">
                          {assignment.npc?.name ?? "Agent unresolved"}
                        </p>
                        <p className="text-xs text-slate-400">
                          {assignment.npc?.title ?? assignment.agentStatus}
                        </p>
                        <p className="mt-2 text-xs text-slate-400">
                          Publication: {assignment.publicationStatus}
                          {" · "}
                          Chat eligibility: {assignment.propertyChatEligibility}
                        </p>
                      </article>
                    ))
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
