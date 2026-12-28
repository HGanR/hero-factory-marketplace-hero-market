import {
  NextRequest,
  NextResponse,
} from "next/server";

import {
  authorizeValidationDiagnostic,
} from "@/lib/executive-agent/skipper-validation-diagnostic-authorization";

import {
  inspectGeneralValidationConnection,
} from "@/lib/executive-agent/skipper-general-validation-connection";

export const runtime = "nodejs";

export const dynamic = "force-dynamic";

export const maxDuration = 30;

function reply(
  body: object,
  status: number
) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control":
        "private, no-store, max-age=0",
      "X-Content-Type-Options":
        "nosniff",
      "Referrer-Policy":
        "no-referrer",
    },
  });
}

export async function GET(req: NextRequest) {
  if (
    !authorizeValidationDiagnostic(
      process.env,
      req.headers.get("authorization")
    )
  ) {
    return reply(
      { error: "NOT_FOUND" },
      404
    );
  }

  try {
    req.signal.throwIfAborted();

    const identity =
      await inspectGeneralValidationConnection(
        req.signal
      );

    req.signal.throwIfAborted();

    return reply({
      ok: true,
      diagnostic: "general-database-identity",
      databaseVerified:
        identity.database === "skipper_validation",
      accountVerified:
        identity.account ===
          "3NgLFcqZxAxMK2Q.skipper_app@%",
      tlsVerified:
        identity.tlsVerified === true,
    }, 200);

  } catch {
    return reply({
      ok: false,
      error: "VALIDATION_UNAVAILABLE",
    }, 503);
  }
}
