import "server-only";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import {
  readSkipperRequestJson,
  SkipperRequestBodyError
} from "@/lib/marketplace/skipper-request-body";


import {
  getExecutiveAdminUserId
} from "@/lib/admin/get-executive-admin-user-id";

import {
  changeSkipperStandingAuthority,
  getSkipperStandingAuthorityStatus,
  SkipperGovernanceError
} from "@/lib/executive-agent/skipper-autonomous-governance";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const BodySchema = z.object({
  workflow: z.enum([
    "registration_outreach",
    "incoming_reply"
  ]),
  action: z.enum([
    "grant",
    "suspend",
    "resume",
    "revoke"
  ]),
  rationale: z.string().trim().min(10).max(1000),
  humanConfirmed: z.literal(true),
  expectedAuthorityGeneration: z.string()
    .length(36)
    .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    .nullable(),
  durationHours: z.number().int().min(1).max(720).optional()
}).strict().superRefine((value, ctx) => {
  if (
    value.action !== "grant" &&
    value.expectedAuthorityGeneration === null
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["expectedAuthorityGeneration"],
      message: "Existing authority generation is required."
    });
  }

  if (
    (value.action === "grant") !==
    (value.durationHours !== undefined)
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["durationHours"],
      message: "Duration is required only for grants."
    });
  }
});

function reply(body: object, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

export async function POST(req: NextRequest) {
  try {
    if (
      req.headers.get("origin") !==
      req.nextUrl.origin
    ) {
      return reply({
        ok: false,
        code: "ORIGIN_REJECTED"
      }, 403);
    }

    const adminUserId =
      await getExecutiveAdminUserId(req);

    if (adminUserId == null) {
      return reply({
        ok: false,
        code: "UNAUTHORIZED"
      }, 401);
    }

    const contentType = (
      req.headers.get("content-type") ?? ""
    ).split(";")[0].trim().toLowerCase();

    if (contentType !== "application/json") {
      return reply({
        ok: false,
        code: "UNSUPPORTED_CONTENT_TYPE"
      }, 415);
    }

    const body = await readSkipperRequestJson(
      req,
      8192
    );

    const parsed = BodySchema.safeParse(body);

    if (!parsed.success) {
      return reply({
        ok: false,
        code: "VALIDATION_ERROR"
      }, 400);
    }

    req.signal.throwIfAborted();

    const result =
      await changeSkipperStandingAuthority(
        {
          ...parsed.data,
          adminUserId
        },
        req.signal
      );

    return reply(result);

  } catch (error) {
    if (error instanceof SkipperRequestBodyError) {
      return reply({
        ok: false,
        code: error.code
      }, error.httpStatus);
    }

    if (error instanceof SkipperGovernanceError) {
      return reply({
        ok: false,
        code: error.code
      }, error.httpStatus);
    }

    return reply({
      ok: false,
      code: "GOVERNANCE_UNAVAILABLE"
    }, 503);
  }
}


export async function GET(req: NextRequest) {
  try {
    const adminUserId =
      await getExecutiveAdminUserId(req);

    if (adminUserId == null) {
      return reply({
        ok: false,
        code: "UNAUTHORIZED"
      }, 401);
    }

    const result =
      await getSkipperStandingAuthorityStatus(
        adminUserId,
        req.signal
      );

    return reply(result);
  } catch (error) {
    if (error instanceof SkipperGovernanceError) {
      return reply({
        ok: false,
        code: error.code
      }, error.httpStatus);
    }

    return reply({
      ok: false,
      code: "GOVERNANCE_UNAVAILABLE"
    }, 503);
  }
}
