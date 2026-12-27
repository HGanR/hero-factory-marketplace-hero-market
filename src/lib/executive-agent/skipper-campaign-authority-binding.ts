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
      AND (
        (fingerprintVersion = 2 AND specialistConsultationEnabled IS NULL)
        OR (fingerprintVersion = 3
          AND specialistConsultationEnabled IS NOT NULL
          AND specialistConsultationEnabled IN (0, 1))
      )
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

/**
 * Preserves the original campaign identity across
 * authority generation rotation.
 *
 * Must run inside the verified governance transaction.
 * Does not extend expiration or modify campaign scope.
 */
export async function carrySkipperCampaignGeneration(
  tx: CampaignTransaction,
  previousGeneration: string,
  nextGeneration: string,
  signal?: AbortSignal
): Promise<string> {
  signal?.throwIfAborted();

  if (
    !isSkipperAuthorityGeneration(previousGeneration) ||
    !isSkipperAuthorityGeneration(nextGeneration) ||
    previousGeneration === nextGeneration
  ) {
    throw new Error("INVALID_CAMPAIGN_TRANSITION");
  }

  const result = await tx.execute(sql`
    SELECT
      b.authorityGeneration,
      b.requestId
    FROM skipper_campaign_authority_bindings b
    INNER JOIN skipper_campaign_scopes s
      ON s.requestId = b.requestId
    WHERE b.authorityGeneration = ${previousGeneration}
      AND (
        (s.fingerprintVersion = 2 AND s.specialistConsultationEnabled IS NULL)
        OR (s.fingerprintVersion = 3
          AND s.specialistConsultationEnabled IS NOT NULL
          AND s.specialistConsultationEnabled IN (0, 1))
      )
    LIMIT 2
    FOR UPDATE
  `);

  signal?.throwIfAborted();

  if (
    !Array.isArray(result) ||
    !Array.isArray(result[0]) ||
    result[0].length !== 1
  ) {
    throw new Error("CAMPAIGN_CONTINUITY_UNAVAILABLE");
  }

  const row = result[0][0];

  if (
    !row ||
    typeof row !== "object" ||
    Array.isArray(row) ||
    row.authorityGeneration !== previousGeneration ||
    !isSkipperAuthorityGeneration(row.requestId)
  ) {
    throw new Error("CAMPAIGN_CONTINUITY_MISMATCH");
  }

  const requestId = row.requestId;

  await bindSkipperCampaignGeneration(
    tx,
    requestId,
    nextGeneration,
    signal
  );

  signal?.throwIfAborted();

  return requestId;
}
