import { NextRequest, NextResponse } from "next/server";
import mysql from "mysql2/promise";

import {
  readSkipperRequestJson,
  SkipperRequestBodyError
} from "@/lib/marketplace/skipper-request-body";


import {
  mysql2ConnectionOptionsFromUrl
} from "@/lib/db/mysql2-connection-options";

import {
  redeemSkipperEmailVerification
} from "@/lib/marketplace/skipper-email-verification-store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function reply(body: object, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

// Opening an email link must never consume a token.
export function GET() {
  return reply({
    service: "skipper-email-verification",
    confirmationRequired: true
  });
}

export async function POST(request: NextRequest) {
  if (
    process.env.SKIPPER_EMAIL_VERIFICATION_ENABLED !== "true"
  ) {
    return reply({ error: "Verification unavailable." }, 503);
  }

  if (
    request.headers.get("origin") !== request.nextUrl.origin
  ) {
    return reply({ error: "Forbidden." }, 403);
  }

  const contentType = (
    request.headers.get("content-type") ?? ""
  ).split(";")[0].trim().toLowerCase();

  if (contentType !== "application/json") {
    return reply({ error: "JSON required." }, 415);
  }

  let token: string;

  try {
    const body = await readSkipperRequestJson(
      request,
      1024
    );

    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      Object.keys(body).length !== 1 ||
      !("token" in body) ||
      typeof body.token !== "string" ||
      body.token.length !== 64 ||
      !/^[a-f0-9]{64}$/.test(body.token)
    ) {
      return reply({
        error: "Invalid verification."
      }, 400);
    }

    token = body.token;

    request.signal.throwIfAborted();

  } catch (error) {
    if (error instanceof SkipperRequestBodyError) {
      const message =
        error.httpStatus === 408
          ? "Request timed out."
          : error.httpStatus === 413
            ? "Request too large."
            : "Invalid request.";

      return reply({
        error: message
      }, error.httpStatus);
    }

    return reply({
      error: "Invalid request."
    }, 400);
  }

  let connection: mysql.Connection | undefined;

  try {
    request.signal.throwIfAborted();

    if (!process.env.DATABASE_URL) {
      throw new Error("Storage unavailable.");
    }

    const options = mysql2ConnectionOptionsFromUrl(
      process.env.DATABASE_URL
    );

    connection = typeof options === "string"
      ? await mysql.createConnection(options)
      : await mysql.createConnection(options);

    request.signal.throwIfAborted();

    const {
      enforceSkipperPublicRequestLimit
    } = await import(
      "@/lib/marketplace/skipper-public-request-guard"
    );

    request.signal.throwIfAborted();

    const limit = await enforceSkipperPublicRequestLimit(
      connection,
      request,
      "verification"
    );

    request.signal.throwIfAborted();

    if (!limit.allowed) {
      return NextResponse.json(
        {
          error: "Too many verification requests. Please try again later."
        },
        {
          status: 429,
          headers: {
            "Cache-Control": "private, no-store",
            "Referrer-Policy": "no-referrer",
            "X-Content-Type-Options": "nosniff",
            "Retry-After": String(limit.retryAfter)
          }
        }
      );
    }

    request.signal.throwIfAborted();

    await connection.beginTransaction();

    request.signal.throwIfAborted();

    const verified = await redeemSkipperEmailVerification(
      connection,
      token
    );

    request.signal.throwIfAborted();

    if (!verified) {
      await connection.rollback();

      return reply({
        error: "Verification invalid or expired."
      }, 400);
    }

    request.signal.throwIfAborted();

    await connection.commit();

    return reply({
      success: true,
      verified: true,
      message: "Email confirmed successfully."
    });

  } catch {
    if (connection) {
      await connection.rollback().catch(() => {});
    }

    return reply({
      error: "Verification temporarily unavailable."
    }, 503);

  } finally {
    if (connection) {
      await connection.end().catch(() => {});
    }
  }
}
