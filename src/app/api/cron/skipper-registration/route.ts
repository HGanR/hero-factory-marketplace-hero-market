import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import mysql from "mysql2/promise";
import { mysql2ConnectionOptionsFromUrl } from "@/lib/db/mysql2-connection-options";
import { deliverSkipperVerification } from "@/lib/marketplace/skipper-verification-delivery";
import { deliverAutonomousSkipperRegistration } from "@/lib/executive-agent/skipper-autonomous-registration-delivery";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

function reply(body: object, status = 200) {
  return NextResponse.json(body, {status, headers: {"Cache-Control": "private, no-store"}});
}

function authorized(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 32 || secret.length > 1024) return false;
  const header = req.headers.get("authorization") || "";
  const expected = Buffer.from("Bearer " + secret);
  const provided = Buffer.from(header);
  return expected.length === provided.length && timingSafeEqual(expected, provided);
}

// Registration-only execution. No reply sync, campaign generation, account approval,
// caller-supplied recipient, or commercial scheduler execution.
export async function GET(req: NextRequest) {
  if (!authorized(req)) return reply({error: "Unauthorized"}, 401);
  if (process.env.SKIPPER_REGISTRATION_WORKER_ENABLED !== "true") return reply({status: "disabled"}, 503);
  const signal = AbortSignal.any([req.signal, AbortSignal.timeout(100000)]);
  let connection: mysql.Connection | undefined;
  try {
    if (!process.env.DATABASE_URL) throw new Error("Storage unavailable.");
    if (process.env.SKIPPER_EMAIL_VERIFICATION_ENABLED === "true" &&
        process.env.SKIPPER_VERIFICATION_DELIVERY_ENABLED === "true") {
      const options = mysql2ConnectionOptionsFromUrl(process.env.DATABASE_URL);
      connection = typeof options === "string" ? await mysql.createConnection(options) : await mysql.createConnection(options);
      const verification = await deliverSkipperVerification(connection, signal);
      await connection.end();
      connection = undefined;
      const outreach = await deliverAutonomousSkipperRegistration(signal);
      return reply({status: "completed", verification, outreach});
    }
    return reply({status: "disabled"}, 503);
  } catch {
    return reply({status: "unavailable"}, 503);
  } finally {
    if (connection) await connection.end().catch(() => {});
  }
}
