import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import mysql from "mysql2/promise";
import { createVerifiedApplicationConnection } from "@/lib/db/verified-application-connection";
import { deliverSkipperVerification } from "@/lib/marketplace/skipper-verification-delivery";
import { deliverAutonomousSkipperRegistration } from "@/lib/executive-agent/skipper-autonomous-registration-delivery";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 240;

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

// Existing authorized cron: either legacy registration or the governed single-contact
// campaign. It never accepts a recipient or creates campaign authorization.
export async function GET(req: NextRequest) {
  if (!authorized(req)) return reply({error: "Unauthorized"}, 401);
  // Single-contact campaigns must use only the governed campaign executor.
  // Do not deliver legacy verification credentials or autonomous registration outreach.
  if (process.env.SKIPPER_REGISTRATION_CONSENT_ONLY_ENABLED === "true") {
    try {
      const { runSkipperConsentCampaignCron } = await import(
        "@/lib/executive-agent/skipper-consent-campaign-cron"
      );
      const signal = AbortSignal.any([req.signal, AbortSignal.timeout(200000)]);
      const result = await runSkipperConsentCampaignCron(signal);
      return reply(result, result.status === "review" ? 503 : 200);
    } catch {
      return reply({status: "unavailable"}, 503);
    }
  }
  if (process.env.SKIPPER_REGISTRATION_WORKER_ENABLED !== "true") return reply({status: "disabled"}, 503);
  const signal = AbortSignal.any([req.signal, AbortSignal.timeout(100000)]);
  let connection: mysql.Connection | undefined;
  try {
    if (!process.env.DATABASE_URL) throw new Error("Storage unavailable.");
    if (process.env.SKIPPER_EMAIL_VERIFICATION_ENABLED === "true" &&
        process.env.SKIPPER_VERIFICATION_DELIVERY_ENABLED === "true") {
      connection = await createVerifiedApplicationConnection(
        process.env.DATABASE_URL
      );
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
