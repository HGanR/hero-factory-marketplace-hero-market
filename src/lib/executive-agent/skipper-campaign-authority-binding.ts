import "server-only";

import { sql } from "drizzle-orm";

import {
  isSkipperAuthorityGeneration
} from "./skipper-authority-generation";

type CampaignTransaction = {
  execute(query: ReturnType<typeof sql>): Promise<unknown>;
};

export async function bindSkipperCampaignGeneration(
  tx: CampaignTransaction,
  requestId: string,
  authorityGeneration: string,
  signal?: AbortSignal
): Promise<void> {
  signal?.throwIfAborted();

  if (
    !isSkipperAuthorityGeneration(requestId) ||
    !isSkipperAuthorityGeneration(authorityGeneration) ||
    requestId === authorityGeneration
  ) {
    throw new Error("INVALID_CAMPAIGN_BINDING");
  }

  const insertion = await tx.execute(sql`
    INSERT INTO skipper_campaign_authority_bindings (
      authorityGeneration,
      requestId,
      boundAt
    )
    SELECT
      ${authorityGeneration},
      requestId,
      UTC_TIMESTAMP()
    FROM skipper_campaign_scopes
    WHERE requestId = ${requestId}
      AND fingerprintVersion = 2
  `);

  signal?.throwIfAborted();

  if (
    !Array.isArray(insertion) ||
    !insertion[0] ||
    insertion[0].affectedRows !== 1
  ) {
    throw new Error("UNCONFIRMED_CAMPAIGN_BINDING");
  }

  const readback = await tx.execute(sql`
    SELECT
      authorityGeneration,
      requestId
    FROM skipper_campaign_authority_bindings
    WHERE authorityGeneration = ${authorityGeneration}
    LIMIT 2
    FOR UPDATE
  `);

  signal?.throwIfAborted();

  if (
    !Array.isArray(readback) ||
    !Array.isArray(readback[0]) ||
    readback[0].length !== 1
  ) {
    throw new Error("UNCONFIRMED_CAMPAIGN_BINDING");
  }

  const row = readback[0][0];

  if (
    !row ||
    typeof row !== "object" ||
    Array.isArray(row) ||
    row.authorityGeneration !== authorityGeneration ||
    row.requestId !== requestId
  ) {
    throw new Error("CAMPAIGN_BINDING_MISMATCH");
  }
}
