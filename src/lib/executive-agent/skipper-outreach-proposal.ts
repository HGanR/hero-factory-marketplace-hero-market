import "server-only";

import { sql } from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";
import * as schema from "@/lib/db/schema";
import {
  SendMemberOutreachEmailPayloadSchema,
} from "./executive-action-payloads";

export async function resolveSkipperOutreachProposal(
  db: MySql2Database<typeof schema>,
  ownerPrompt: string,
  payload: Record<string, unknown>,
) {
  const addresses = [...new Set(
    (ownerPrompt.match(
      /[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi
    ) ?? []).map(value => value.toLowerCase())
  )];

  if (addresses.length !== 1) {
    return {
      ok: false as const,
      message: "Specify exactly one registered recipient email.",
    };
  }

  const requestedEmail = addresses[0];

  if (
    typeof payload.recipientEmail !== "string" ||
    payload.recipientEmail.toLowerCase() !== requestedEmail
  ) {
    return {
      ok: false as const,
      message: "Proposed recipient differs from executive request.",
    };
  }

  const members = await db.select({
    id: schema.marketplaceUsers.id,
    email: schema.marketplaceUsers.email,
  })
    .from(schema.marketplaceUsers)
    .where(sql`LOWER(TRIM(${schema.marketplaceUsers.email})) = ${requestedEmail}`)
    .limit(2);

  if (members.length !== 1) {
    return {
      ok: false as const,
      message: "Recipient could not be uniquely resolved.",
    };
  }

  const member = members[0];

  const validated = SendMemberOutreachEmailPayloadSchema.safeParse({
    memberId: member.id,
    recipientEmail: member.email,
    subject: payload.subject,
    bodyText: payload.bodyText,
    purpose: payload.purpose,
  });

  if (!validated.success) {
    return {
      ok: false as const,
      message: "Incomplete or invalid correspondence proposal.",
    };
  }

  return {
    ok: true as const,
    payload: validated.data,
  };
}
