import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";

import {
  inspectSkipperCommercialScheduler,
} from "@/lib/executive-agent/skipper-commercial-scheduler";

import {
  runSkipperCommercialExecution,
} from "@/lib/executive-agent/skipper-commercial-execution";

import {
  inspectSkipperCommercialReconciliation,
} from "@/lib/executive-agent/skipper-commercial-reconciliation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 240;

function authorized(req: NextRequest): boolean {
  const secret =
    process.env.SKIPPER_COMMERCIAL_SCHEDULER_SECRET?.trim();

  if (!secret || secret.length < 32) return false;

  const header = req.headers.get("authorization") ?? "";

  if (!header.startsWith("Bearer ")) return false;

  const supplied = header.slice(7);

  if (!supplied || supplied.length > 1024) return false;

  const expectedBytes = Buffer.from(secret, "utf8");
  const suppliedBytes = Buffer.from(supplied, "utf8");

  return (
    expectedBytes.length === suppliedBytes.length &&
    timingSafeEqual(expectedBytes, suppliedBytes)
  );
}

function reply(body: object, status: number) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
    },
  });
}

export async function POST(req: NextRequest) {
  if (!authorized(req)) {
    return reply({ error: "Unauthorized" }, 401);
  }

  try {
    const modes = req.nextUrl.searchParams.getAll("mode");

    if (modes.length > 1) {
      return reply({ error: "Invalid operation" }, 400);
    }

    const mode = modes[0] ?? "diagnostics";

    if (mode === "diagnostics") {
      return reply({
        ok: true,
        ...inspectSkipperCommercialScheduler(),
      }, 200);
    }

    if (mode === "reconciliation") {
      return reply({
        ok: true,
        ...await inspectSkipperCommercialReconciliation(
          req.signal
        ),
      }, 200);
    }

    if (mode !== "execute") {
      return reply({ error: "Invalid operation" }, 400);
    }

    if (
      process.env.SKIPPER_COMMERCIAL_SCHEDULER_ENABLED !== "true" ||
      process.env.SKIPPER_COMMERCIAL_HTTP_EXECUTION_ENABLED !== "true"
    ) {
      return reply({
        ok: false,
        status: "disabled",
      }, 503);
    }

    req.signal.throwIfAborted();

    const result = await runSkipperCommercialExecution(
      req.signal
    );

    const successful =
      result.status === "completed" ||
      result.status === "deferred";

    return reply({
      ok: successful,
      ...result,
    }, successful ? 200 :
       result.status === "busy" ? 409 : 503);

  } catch {
    return reply({
      ok: false,
      error: "SKIPPER_SCHEDULER_UNAVAILABLE",
    }, 503);
  }
}
