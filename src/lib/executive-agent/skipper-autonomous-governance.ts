import "server-only";

import {
  createGovernanceFingerprint,
  snapshotGovernanceFingerprintInput,
  campaignPermissionRecord,
  type GovernanceFingerprintInput
} from "./skipper-governance-fingerprint";

import {
  lockPendingGovernanceRequest
} from "./skipper-governance-journal-ownership";

import {
  finalizeGovernanceJournal
} from "./skipper-governance-journal-finalization";


import {
  bindSkipperCampaignGeneration,
  carrySkipperCampaignGeneration
} from "./skipper-campaign-authority-binding";

import {
  prepareSkipperCampaignQueue
} from "./skipper-campaign-queue-preparation";

import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";

import {
  parseSkipperDatabaseInteger
} from "./skipper-database-integer";

import {
  createSkipperAuthorityGeneration,
  isSkipperAuthorityGeneration,
  matchesSkipperAuthorityGeneration
} from "./skipper-authority-generation";

import {
  withSkipperCommercialDb
} from "./skipper-commercial-db";

import type {
  AutomaticCorrespondenceWorkflow
} from "./skipper-automatic-correspondence-authorization";

export type SkipperGovernanceAction =
  | "grant"
  | "suspend"
  | "resume"
  | "revoke";

export type SkipperGovernanceInput = {
  adminUserId: number;
  workflow: AutomaticCorrespondenceWorkflow;
  action: SkipperGovernanceAction;
  rationale: string;
  humanConfirmed: boolean;
  durationHours?: number;
  expectedAuthorityGeneration: string | null;
};

export class SkipperGovernanceError extends Error {
  constructor(
    public readonly code: string,
    public readonly httpStatus: number
  ) {
    super(code);
    this.name = "SkipperGovernanceError";
  }
}

function reject(
  code: string,
  status: number
): never {
  throw new SkipperGovernanceError(code, status);
}

function campaignGovernanceEnabled(): boolean {
  return process.env.SKIPPER_CAMPAIGN_GOVERNANCE_ENABLED === "true";
}

function requireOneMutation(result: unknown): void {
  if (
    !result ||
    typeof result !== "object" ||
    (result as { affectedRows?: unknown }).affectedRows !== 1
  ) {
    reject("UNCONFIRMED_MUTATION", 409);
  }
}

/**
 * Transitional legacy entry point.
 * Must be removed before production release.
 */
export async function changeSkipperStandingAuthority(
  input: SkipperGovernanceInput,
  signal?: AbortSignal
) {
  return executeGovernanceMutation(input, signal);
}

/**
 * Executes an already registered governance decision.
 * Registration must have committed independently.
 * No automatic registration or mutation replay.
 */
export async function executeRegisteredGovernanceRequest(
  input: GovernanceFingerprintInput,
  signal?: AbortSignal
) {
  signal?.throwIfAborted();

  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) {
    reject("INVALID_REQUEST", 400);
  }

  const reviewed = snapshotGovernanceFingerprintInput(input);

  // Governance registration does not authorize operational
  // execution, mailbox access, or transmission.
  if (
    reviewed.campaignScope !== undefined &&
    !campaignGovernanceEnabled()
  ) {
    reject("CAMPAIGN_EXECUTION_NOT_READY", 409);
  }

  if (reviewed.campaignScope !== undefined &&
      campaignPermissionRecord(reviewed.campaignScope).fingerprintVersion === 3 &&
      process.env.SKIPPER_CAMPAIGN_SPECIALIST_GOVERNANCE_ENABLED !== "true") {
    reject("CAMPAIGN_CONSULTATION_PERSISTENCE_NOT_READY", 409);
  }

  createGovernanceFingerprint(reviewed);

  signal?.throwIfAborted();

  const expectedFingerprint =
    createGovernanceFingerprint(reviewed);

  const result = await executeGovernanceMutation(
    reviewed,
    signal,
    reviewed
  );

  // An interrupted response is not proof of rollback.
  signal?.throwIfAborted();

  const journal = result?.journal;

  if (
    !result ||
    result.ok !== true ||
    result.workflow !== reviewed.workflow ||
    result.action !== reviewed.action ||
    !isSkipperAuthorityGeneration(result.auditId) ||
    !journal ||
    journal.status !== "committed" ||
    journal.requestId !== reviewed.requestId ||
    journal.adminUserId !== reviewed.adminUserId ||
    journal.requestFingerprint !== expectedFingerprint ||
    journal.workflow !== reviewed.workflow ||
    journal.action !== reviewed.action ||
    journal.auditId !== result.auditId ||
    !isSkipperAuthorityGeneration(
      journal.resultingAuthorityGeneration
    ) ||
    journal.resultingAuthorityGeneration ===
      reviewed.expectedAuthorityGeneration ||
    journal.resultingAuthorityGeneration !==
      result.authorization?.authorityGeneration
  ) {
    throw new Error(
      "UNCONFIRMED_GOVERNANCE_OUTCOME"
    );
  }

  signal?.throwIfAborted();

  return Object.freeze({
    ...result,
    journal: Object.freeze({ ...journal }),
    governanceCommitted: true as const
  });
}

async function executeGovernanceMutation(
  input: SkipperGovernanceInput,
  signal?: AbortSignal,
  registered?: GovernanceFingerprintInput
) {
  signal?.throwIfAborted();

  if (!input || typeof input !== "object") {
    reject("INVALID_REQUEST", 400);
  }

  if (
    !Number.isSafeInteger(input.adminUserId) ||
    input.adminUserId <= 0 ||
    input.adminUserId > 2147483647
  ) {
    reject("INVALID_ADMINISTRATOR", 403);
  }

  if (
    input.workflow !== "registration_outreach" &&
    input.workflow !== "incoming_reply"
  ) {
    reject("INVALID_WORKFLOW", 400);
  }

  if (
    !["grant", "suspend", "resume", "revoke"]
      .includes(input.action)
  ) {
    reject("INVALID_ACTION", 400);
  }

  if (input.humanConfirmed !== true) {
    reject("HUMAN_CONFIRMATION_REQUIRED", 400);
  }

  const rationale =
    typeof input.rationale === "string"
      ? input.rationale.trim()
      : "";

  if (
    rationale.length < 10 ||
    rationale.length > 1000 ||
    /[\x00-\x1f\x7f]/.test(rationale)
  ) {
    reject("INVALID_RATIONALE", 400);
  }

  const expectedAuthorityGeneration =
    input.expectedAuthorityGeneration;

  if (
    expectedAuthorityGeneration !== null &&
    !isSkipperAuthorityGeneration(
      expectedAuthorityGeneration
    )
  ) {
    reject("INVALID_EXPECTED_GENERATION", 400);
  }

  if (
    input.action !== "grant" &&
    expectedAuthorityGeneration === null
  ) {
    reject("EXPECTED_GENERATION_REQUIRED", 400);
  }

  const duration = input.durationHours;

  if (input.action === "grant") {
    if (
      typeof duration !== "number" ||
      !Number.isSafeInteger(duration) ||
      duration < 1 ||
      duration > 720
    ) {
      reject("INVALID_DURATION", 400);
    }
  } else if (duration !== undefined) {
    reject("UNEXPECTED_DURATION", 400);
  }

  const adminUsername =
    (process.env.ADMIN_USERNAME ?? "").trim();

  if (!adminUsername) {
    reject("EXECUTIVE_IDENTITY_UNAVAILABLE", 403);
  }

  const adminUserId = input.adminUserId;
  const workflow = input.workflow;
  const action = input.action;
  const auditId = randomUUID();

  const campaignScope = registered?.campaignScope;
  function assertSpecialistGrantConfigured() {
    signal?.throwIfAborted();
    if (campaignScope !== undefined &&
        campaignPermissionRecord(campaignScope).fingerprintVersion === 3 &&
        process.env.SKIPPER_CAMPAIGN_SPECIALIST_GOVERNANCE_ENABLED !== "true") {
      reject("CAMPAIGN_CONSULTATION_PERSISTENCE_NOT_READY", 409);
    }
  }

  const requestedAuthorityKind = campaignScope !== undefined
    ? "campaign"
    : "legacy";

  // One registered request owns exactly one adapter callback and
  // transaction callback. A substituted/replayed return value is not
  // proof that this request's transaction committed.
  const capture: {
    adapterEntered: boolean;
    transactionEntered: boolean;
    invalidInvocation: boolean;
    evidence: unknown;
  } = {
    adapterEntered: false,
    transactionEntered: false,
    invalidInvocation: false,
    evidence: null
  };

  function enter(stage: "adapterEntered" | "transactionEntered") {
    if (!registered) return;
    if (capture[stage]) {
      capture.invalidInvocation = true;
      throw new Error("UNCONFIRMED_GOVERNANCE_OUTCOME");
    }
    capture[stage] = true;
    signal?.throwIfAborted();
  }

  const result = await withSkipperCommercialDb(
    async db => {
      enter("adapterEntered");
      return await db.transaction(async tx => {
        enter("transactionEntered");
        signal?.throwIfAborted();

        const journalOwnership = registered
          ? await lockPendingGovernanceRequest(
              tx,
              registered,
              signal
            )
          : null;

        if (!registered) {
          // Serialize governance changes through the
          // configured executive's database record.
          const [admins] = await tx.execute(sql`
            SELECT id
            FROM marketplace_users
            WHERE id = ${adminUserId}
              AND BINARY username = ${adminUsername}
              AND isActive = 1
              AND isApproved = 1
            FOR UPDATE
          `);

          if (
            !Array.isArray(admins) ||
            admins.length !== 1 ||
            parseSkipperDatabaseInteger(
              admins[0]?.id
            ) !== adminUserId
          ) {
            reject("EXECUTIVE_AUTHORITY_REQUIRED", 403);
          }

          signal?.throwIfAborted();

        }

        signal?.throwIfAborted();

        const [rows] = await tx.execute(sql`
          SELECT
            authorizedBy,
            authorityGeneration,
            authorityKind,
            UNIX_TIMESTAMP(authorizedAt) AS authorizedAfter,
            UNIX_TIMESTAMP(expiresAt) AS expiresAfter,
            UNIX_TIMESTAMP(suspendedAt) AS suspendedAfter,
            UNIX_TIMESTAMP(revokedAt) AS revokedAfter,
            UNIX_TIMESTAMP(UTC_TIMESTAMP()) AS databaseNow
          FROM skipper_autonomous_correspondence_authorizations
          WHERE workflow = ${workflow}
          FOR UPDATE
        `);

        if (!Array.isArray(rows) || rows.length > 1) {
          reject("AMBIGUOUS_AUTHORIZATION", 409);
        }

        if (
          rows.length === 1 &&
          (
            !rows[0] ||
            typeof rows[0] !== "object" ||
            Array.isArray(rows[0])
          )
        ) {
          reject("INVALID_AUTHORIZATION_STATE", 409);
        }

        const previous = rows[0] as {
          authorizedBy: unknown;
          authorityGeneration: unknown;
          authorityKind: unknown;
          authorizedAfter: unknown;
          expiresAfter: unknown;
          suspendedAfter: unknown;
          revokedAfter: unknown;
          databaseNow: unknown;
        } | undefined;

        if (previous) {
          if (
            previous.authorityKind !== "legacy" &&
            previous.authorityKind !== "campaign"
          ) {
            reject("INVALID_AUTHORITY_KIND", 409);
          }

          // Campaign authority requires a registered decision.
          // Never downgrade campaign authority to legacy.
          if (
            previous.authorityKind === "campaign" &&
            (
              ((action === "grant" || action === "resume") &&
                !campaignGovernanceEnabled()) ||
              !registered ||
              workflow !== "registration_outreach" ||
              (action === "grant" && campaignScope === undefined)
            )
          ) {
            reject("CAMPAIGN_EXECUTION_NOT_READY", 409);
          }

          if (
            !isSkipperAuthorityGeneration(
              previous.authorityGeneration
            )
          ) {
            reject("INVALID_AUTHORIZATION_STATE", 409);
          }

          const now = parseSkipperDatabaseInteger(previous.databaseNow);
          const start = parseSkipperDatabaseInteger(previous.authorizedAfter);
          const expiry = parseSkipperDatabaseInteger(previous.expiresAfter);

          if (
            !Number.isSafeInteger(now) ||
            now <= 0 ||
            !Number.isSafeInteger(start) ||
            start <= 0 ||
            start > now ||
            !Number.isSafeInteger(expiry) ||
            expiry <= start ||
            !Number.isSafeInteger(parseSkipperDatabaseInteger(previous.authorizedBy)) ||
            parseSkipperDatabaseInteger(previous.authorizedBy) <= 0 ||
            parseSkipperDatabaseInteger(previous.authorizedBy) > 2147483647
          ) {
            reject("INVALID_AUTHORIZATION_STATE", 409);
          }

          for (const value of [
            previous.suspendedAfter,
            previous.revokedAfter
          ]) {
            if (
              value !== null &&
              (
                !Number.isSafeInteger(parseSkipperDatabaseInteger(value)) ||
                parseSkipperDatabaseInteger(value) < start ||
                parseSkipperDatabaseInteger(value) > now
              )
            ) {
              reject("INVALID_AUTHORIZATION_STATE", 409);
            }
          }
        }

        signal?.throwIfAborted();

        if (
          previous
            ? !matchesSkipperAuthorityGeneration(
                previous.authorityGeneration,
                expectedAuthorityGeneration
              )
            : expectedAuthorityGeneration !== null
        ) {
          reject("AUTHORITY_GENERATION_CONFLICT", 409);
        }

        if (
          previous &&
          (action === "suspend" || action === "resume") &&
          parseSkipperDatabaseInteger(
            previous.authorizedBy
          ) !== adminUserId
        ) {
          reject("AUTHORITY_OWNERSHIP_REQUIRED", 403);
        }

        if (action !== "grant" && !previous) {
          reject("AUTHORIZATION_NOT_FOUND", 404);
        }

        const authorityKind =
          action === "grant"
            ? requestedAuthorityKind
            : previous?.authorityKind;

        if (
          authorityKind !== "legacy" &&
          authorityKind !== "campaign"
        ) {
          reject("INVALID_AUTHORITY_KIND", 409);
        }

        if (
          authorityKind === "campaign" &&
          (
            ((action === "grant" || action === "resume") &&
              !campaignGovernanceEnabled()) ||
            !registered ||
            !journalOwnership ||
            workflow !== "registration_outreach"
          )
        ) {
          reject("CAMPAIGN_GOVERNANCE_NOT_AVAILABLE", 409);
        }

        const authorityGeneration =
          createSkipperAuthorityGeneration();

        if (
          previous &&
          matchesSkipperAuthorityGeneration(
            previous.authorityGeneration,
            authorityGeneration
          )
        ) {
          reject("AUTHORITY_GENERATION_COLLISION", 409);
        }

        if (action === "grant") {
          if (!previous) {
            const [result] = await tx.execute(sql`
              INSERT INTO
                skipper_autonomous_correspondence_authorizations
              (
                workflow,
                authorizedBy,
                authorityGeneration,
                authorityKind,
                authorizedAt,
                expiresAt,
                suspendedAt,
                revokedAt
              )
              VALUES (
                ${workflow},
                ${adminUserId},
                ${authorityGeneration},
                ${authorityKind},
                UTC_TIMESTAMP(),
                TIMESTAMPADD(
                  HOUR,
                  ${duration},
                  UTC_TIMESTAMP()
                ),
                NULL,
                NULL
              )
            `);

            requireOneMutation(result);
          } else {
            const [result] = await tx.execute(sql`
              UPDATE
                skipper_autonomous_correspondence_authorizations
              SET authorizedBy = ${adminUserId},
                  authorityGeneration = ${authorityGeneration},
                  authorityKind = ${authorityKind},
                  authorizedAt = UTC_TIMESTAMP(),
                  expiresAt = TIMESTAMPADD(
                    HOUR,
                    ${duration},
                    UTC_TIMESTAMP()
                  ),
                  suspendedAt = NULL,
                  revokedAt = NULL
              WHERE workflow = ${workflow}
                AND authorityGeneration = ${previous.authorityGeneration}
                AND (
                  revokedAt IS NOT NULL
                  OR expiresAt <= UTC_TIMESTAMP()
                )
            `);

            requireOneMutation(result);
          }
        } else {
          if (!previous) {
            reject("AUTHORIZATION_NOT_FOUND", 404);
          }

          if (action === "suspend") {
            const [result] = await tx.execute(sql`
              UPDATE
                skipper_autonomous_correspondence_authorizations
              SET suspendedAt = UTC_TIMESTAMP(),
                  authorityGeneration = ${authorityGeneration}
              WHERE workflow = ${workflow}
                AND authorityGeneration = ${previous.authorityGeneration}
                AND revokedAt IS NULL
                AND suspendedAt IS NULL
                AND authorizedAt <= UTC_TIMESTAMP()
                AND expiresAt > UTC_TIMESTAMP()
            `);

            requireOneMutation(result);
          }

          if (action === "resume") {
            const [result] = await tx.execute(sql`
              UPDATE
                skipper_autonomous_correspondence_authorizations
              SET suspendedAt = NULL,
                  authorityGeneration = ${authorityGeneration}
              WHERE workflow = ${workflow}
                AND authorityGeneration = ${previous.authorityGeneration}
                AND revokedAt IS NULL
                AND suspendedAt IS NOT NULL
                AND authorizedAt <= UTC_TIMESTAMP()
                AND expiresAt > UTC_TIMESTAMP()
            `);

            requireOneMutation(result);
          }

          if (action === "revoke") {
            const [result] = await tx.execute(sql`
              UPDATE
                skipper_autonomous_correspondence_authorizations
              SET revokedAt = UTC_TIMESTAMP(),
                  authorityGeneration = ${authorityGeneration}
              WHERE workflow = ${workflow}
                AND authorityGeneration = ${previous.authorityGeneration}
                AND revokedAt IS NULL
            `);

            requireOneMutation(result);
          }
        }

        signal?.throwIfAborted();

        const [updated] = await tx.execute(sql`
          SELECT
            authorizedBy,
            authorityGeneration,
            authorityKind,
            UNIX_TIMESTAMP(authorizedAt) AS authorizedAfter,
            UNIX_TIMESTAMP(expiresAt) AS expiresAfter,
            UNIX_TIMESTAMP(suspendedAt) AS suspendedAfter,
            UNIX_TIMESTAMP(revokedAt) AS revokedAfter
          FROM skipper_autonomous_correspondence_authorizations
          WHERE workflow = ${workflow}
          FOR UPDATE
        `);

        if (
          !Array.isArray(updated) ||
          updated.length !== 1
        ) {
          reject("UNCONFIRMED_AUTHORIZATION_STATE", 409);
        }


        const confirmed = updated[0] as {
          authorizedBy: unknown;
          authorityGeneration: unknown;
          authorityKind: unknown;
          authorizedAfter: unknown;
          expiresAfter: unknown;
          suspendedAfter: unknown;
          revokedAfter: unknown;
        };

        if (!confirmed || typeof confirmed !== "object") {
          reject("INVALID_AUTHORIZATION_READBACK", 409);
        }

        if (
          !matchesSkipperAuthorityGeneration(
            authorityGeneration,
            confirmed.authorityGeneration
          )
        ) {
          reject("INVALID_AUTHORIZATION_READBACK", 409);
        }

        if (confirmed.authorityKind !== authorityKind) {
          reject("INVALID_AUTHORITY_KIND_READBACK", 409);
        }

        const owner = parseSkipperDatabaseInteger(confirmed.authorizedBy);
        const start = parseSkipperDatabaseInteger(confirmed.authorizedAfter);
        const expiry = parseSkipperDatabaseInteger(confirmed.expiresAfter);

        if (
          !Number.isSafeInteger(owner) ||
          owner <= 0 ||
          owner > 2147483647 ||
          !Number.isSafeInteger(start) ||
          start <= 0 ||
          !Number.isSafeInteger(expiry) ||
          expiry <= start
        ) {
          reject("INVALID_AUTHORIZATION_READBACK", 409);
        }

        for (const value of [
          confirmed.suspendedAfter,
          confirmed.revokedAfter
        ]) {
          if (
            value !== null &&
            (
              !Number.isSafeInteger(parseSkipperDatabaseInteger(value)) ||
              parseSkipperDatabaseInteger(value) < start
            )
          ) {
            reject("INVALID_AUTHORIZATION_READBACK", 409);
          }
        }

        if (action === "grant") {
          if (
            owner !== adminUserId ||
            expiry - start !== Number(duration) * 3600 ||
            confirmed.suspendedAfter !== null ||
            confirmed.revokedAfter !== null
          ) {
            reject("INVALID_AUTHORIZATION_READBACK", 409);
          }
        } else {
          if (
            !previous ||
            owner !== parseSkipperDatabaseInteger(previous.authorizedBy) ||
            start !== parseSkipperDatabaseInteger(previous.authorizedAfter) ||
            expiry !== parseSkipperDatabaseInteger(previous.expiresAfter)
          ) {
            reject("INVALID_AUTHORIZATION_READBACK", 409);
          }

          if (
            action === "suspend" &&
            (
              confirmed.suspendedAfter === null ||
              confirmed.revokedAfter !== null
            )
          ) {
            reject("INVALID_AUTHORIZATION_READBACK", 409);
          }

          if (
            action === "resume" &&
            (
              confirmed.suspendedAfter !== null ||
              confirmed.revokedAfter !== null
            )
          ) {
            reject("INVALID_AUTHORIZATION_READBACK", 409);
          }

          if (
            action === "revoke" &&
            (
              confirmed.revokedAfter === null ||
              confirmed.suspendedAfter !== previous.suspendedAfter
            )
          ) {
            reject("INVALID_AUTHORIZATION_READBACK", 409);
          }
        }

        // Preserve the validated primitive readback before crossing
        // another asynchronous boundary. Never return a mutable driver row
        // as evidence of a registered governance decision.
        const authorization = registered
          ? Object.freeze({
              authorizedBy: owner,
              authorityGeneration,
              authorizedAfter: start,
              expiresAfter: expiry,
              suspendedAfter: confirmed.suspendedAfter === null
                ? null
                : parseSkipperDatabaseInteger(confirmed.suspendedAfter),
              revokedAfter: confirmed.revokedAfter === null
                ? null
                : parseSkipperDatabaseInteger(confirmed.revokedAfter)
            })
          : updated[0];

        let campaignRequestId: string | null = null;

        if (campaignScope !== undefined) {
          assertSpecialistGrantConfigured();
          if (
            !registered ||
            !journalOwnership ||
            action !== "grant" ||
            workflow !== "registration_outreach" ||
            authorityKind !== "campaign"
          ) {
            reject("INVALID_CAMPAIGN_BINDING_CONTEXT", 409);
          }

          await bindSkipperCampaignGeneration(
            tx,
            journalOwnership.requestId,
            authorityGeneration,
            signal
          );

          signal?.throwIfAborted();

          const queuePreparation =
            await prepareSkipperCampaignQueue(
              tx,
              journalOwnership.requestId,
              authorityGeneration,
              signal
            );

          signal?.throwIfAborted();

          if (
            !queuePreparation ||
            queuePreparation.requestId !== journalOwnership.requestId ||
            queuePreparation.authorityGeneration !== authorityGeneration ||
            !Number.isSafeInteger(queuePreparation.recipientCount) ||
            queuePreparation.recipientCount < 0 ||
            queuePreparation.preparedCount !== queuePreparation.recipientCount
          ) {
            reject("CAMPAIGN_QUEUE_PREPARATION_UNCONFIRMED", 409);
          }

          campaignRequestId = journalOwnership.requestId;

          signal?.throwIfAborted();
        } else if (authorityKind === "campaign") {
          if (
            !registered ||
            !journalOwnership ||
            !previous ||
            previous.authorityKind !== "campaign" ||
            action === "grant" ||
            workflow !== "registration_outreach" ||
            !isSkipperAuthorityGeneration(
              previous.authorityGeneration
            )
          ) {
            reject("INVALID_CAMPAIGN_TRANSITION", 409);
          }

          campaignRequestId =
            await carrySkipperCampaignGeneration(
              tx,
              previous.authorityGeneration,
              authorityGeneration,
              signal
            );

          signal?.throwIfAborted();
        }

        // Cancellation must prevent subsequent audit writes.
        signal?.throwIfAborted();

        const [audit] = await tx.execute(sql`
          INSERT INTO executive_agent_audit_logs (
            id,
            adminUserId,
            prompt,
            toolName,
            actionType,
            targetType,
            targetId,
            inputJson,
            outputJson,
            approvalStatus,
            createdAt
          )
          VALUES (
            ${auditId},
            ${adminUserId},
            NULL,
            'skipper.autonomous.governance',
            ${"skipper_authority_" + action},
            'skipper_standing_authorization',
            ${workflow},
            ${JSON.stringify({
              ...(journalOwnership
                ? {
                    requestId: journalOwnership.requestId,
                    requestFingerprint:
                      journalOwnership.requestFingerprint
                  }
                : {}),
              action,
              workflow,
              rationale,
              humanConfirmed: true,
              expectedAuthorityGeneration,
              durationHours: duration ?? null,
              ...(campaignScope !== undefined
                ? {
                    campaignScope,
                    authorityKind
                  }
                : {}),
              ...(campaignRequestId !== null
                ? {
                    campaignRequestId,
                    authorityKind
                  }
                : {})
            })},
            ${JSON.stringify({
              previous: previous ?? null,
              current: authorization
            })},
            'executed',
            UTC_TIMESTAMP()
          )
        `);

        requireOneMutation(audit);

        signal?.throwIfAborted();

        if (
          authorityKind === "campaign" &&
          (action === "grant" || action === "resume") &&
          !campaignGovernanceEnabled()
        ) {
          reject("CAMPAIGN_GOVERNANCE_NOT_AVAILABLE", 409);
        }

        assertSpecialistGrantConfigured();
        const journal = journalOwnership
          ? await finalizeGovernanceJournal(
              tx,
              journalOwnership,
              auditId,
              authorization.authorityGeneration,
              signal
            )
          : null;

        signal?.throwIfAborted();

        // Recheck after journal finalization, before returning
        // the transaction evidence. Emergency termination remains
        // available independently of campaign activation.
        if (
          authorityKind === "campaign" &&
          (action === "grant" || action === "resume") &&
          !campaignGovernanceEnabled()
        ) {
          reject("CAMPAIGN_GOVERNANCE_NOT_AVAILABLE", 409);
        }

        assertSpecialistGrantConfigured();
        const evidence = {
          ok: true as const,
          auditId,
          workflow,
          action,
          authorization,
          ...(journal ? { journal } : {})
        };

        if (!registered) return evidence;

        if (
          capture.invalidInvocation ||
          capture.evidence !== null ||
          !journal ||
          !Object.isFrozen(journal) ||
          !Object.isFrozen(authorization)
        ) {
          throw new Error("UNCONFIRMED_GOVERNANCE_OUTCOME");
        }

        capture.evidence = Object.freeze(evidence);
        return evidence;
      });
    },
    signal
  );

  if (registered) {
    // A duplicate observed after commit or loss of the response is
    // uncertain, not a rollback and never permission to replay.
    signal?.throwIfAborted();
    if (
      capture.invalidInvocation ||
      !capture.adapterEntered ||
      !capture.transactionEntered ||
      capture.evidence === null ||
      result !== capture.evidence ||
      !Object.isFrozen(result)
    ) {
      throw new Error("UNCONFIRMED_GOVERNANCE_OUTCOME");
    }
  }

  return result;
}


export async function getSkipperStandingAuthorityStatus(
  adminUserId: number,
  signal?: AbortSignal
) {
  signal?.throwIfAborted();

  if (
    !Number.isSafeInteger(adminUserId) ||
    adminUserId <= 0 ||
    adminUserId > 2147483647
  ) {
    reject("INVALID_ADMINISTRATOR", 403);
  }

  const adminUsername =
    (process.env.ADMIN_USERNAME ?? "").trim();

  if (!adminUsername) {
    reject("EXECUTIVE_IDENTITY_UNAVAILABLE", 403);
  }

  return withSkipperCommercialDb(async db => {
    const [admins] = await db.execute(sql`
      SELECT id
      FROM marketplace_users
      WHERE id = ${adminUserId}
        AND BINARY username = ${adminUsername}
        AND isActive = 1
        AND isApproved = 1
      LIMIT 2
    `);

    if (
      !Array.isArray(admins) ||
      admins.length !== 1 ||
      parseSkipperDatabaseInteger(admins[0]?.id) !== adminUserId
    ) {
      reject("EXECUTIVE_AUTHORITY_REQUIRED", 403);
    }

    signal?.throwIfAborted();

    const [rows] = await db.execute(sql`
      SELECT
        workflow,
        authorizedBy,
        authorityGeneration,
        UNIX_TIMESTAMP(authorizedAt) AS authorizedAfter,
        UNIX_TIMESTAMP(expiresAt) AS expiresAfter,
        UNIX_TIMESTAMP(suspendedAt) AS suspendedAfter,
        UNIX_TIMESTAMP(revokedAt) AS revokedAfter,
        UNIX_TIMESTAMP(UTC_TIMESTAMP()) AS databaseNow
      FROM skipper_autonomous_correspondence_authorizations
      WHERE workflow IN (
        'registration_outreach',
        'incoming_reply'
      )
      LIMIT 3
    `);

    signal?.throwIfAborted();

    if (!Array.isArray(rows) || rows.length > 2) {
      reject("INVALID_AUTHORIZATION_STATE", 409);
    }

    const workflows = [
      "registration_outreach",
      "incoming_reply"
    ] as const;

    const seen = new Set<string>();
    const generations = new Set<string>();

    for (const row of rows) {
      if (
        !row ||
        typeof row !== "object" ||
        !workflows.some(w => w === row.workflow) ||
        !isSkipperAuthorityGeneration(
          row.authorityGeneration
        ) ||
        generations.has(row.authorityGeneration) ||
        seen.has(row.workflow)
      ) {
        reject("INVALID_AUTHORIZATION_STATE", 409);
      }

      seen.add(row.workflow);
      generations.add(row.authorityGeneration);
    }

    const authorizations = workflows.map(workflow => {
      const row = rows.find(r => r.workflow === workflow);

      if (!row) {
        return {
          workflow,
          status: "not_authorized" as const,
          authorityEligible: false,
          executiveOwnershipConfirmed: false,
          generationValidated: false,
          authorization: null
        };
      }

      if (
        !isSkipperAuthorityGeneration(
          row.authorityGeneration
        )
      ) {
        reject("INVALID_AUTHORIZATION_STATE", 409);
      }

      const owner = parseSkipperDatabaseInteger(row.authorizedBy);
      const start = parseSkipperDatabaseInteger(row.authorizedAfter);
      const expiry = parseSkipperDatabaseInteger(row.expiresAfter);
      const now = parseSkipperDatabaseInteger(row.databaseNow);

      if (
        !Number.isSafeInteger(owner) ||
        owner <= 0 ||
        owner > 2147483647 ||
        !Number.isSafeInteger(now) ||
        now <= 0 ||
        !Number.isSafeInteger(start) ||
        start <= 0 ||
        start > now ||
        !Number.isSafeInteger(expiry) ||
        expiry <= start
      ) {
        reject("INVALID_AUTHORIZATION_STATE", 409);
      }

      for (const value of [
        row.suspendedAfter,
        row.revokedAfter
      ]) {
        if (
          value !== null &&
          (
            !Number.isSafeInteger(parseSkipperDatabaseInteger(value)) ||
            parseSkipperDatabaseInteger(value) < start ||
            parseSkipperDatabaseInteger(value) > now
          )
        ) {
          reject("INVALID_AUTHORIZATION_STATE", 409);
        }
      }

      const status =
        row.revokedAfter !== null ? "revoked" :
        expiry <= now ? "expired" :
        row.suspendedAfter !== null ? "suspended" :
        "active";

      const executiveOwnershipConfirmed =
        owner === adminUserId;

      return {
        workflow,
        status,
        authorityEligible:
          status === "active" &&
          executiveOwnershipConfirmed,
        executiveOwnershipConfirmed,
        generationValidated: true,
        authorization: {
          authorizedBy: owner,
          authorityGeneration:
            row.authorityGeneration,
          authorizedAfter: start,
          expiresAfter: expiry,
          suspendedAfter: row.suspendedAfter === null
            ? null : parseSkipperDatabaseInteger(row.suspendedAfter),
          revokedAfter: row.revokedAfter === null
            ? null : parseSkipperDatabaseInteger(row.revokedAfter)
        }
      };
    });

    return {
      ok: true as const,
      authorizations,
      executionFlags: {
        automaticCorrespondence:
          process.env.SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED === "true",
        autonomousCorrespondence:
          process.env.SKIPPER_AUTONOMOUS_CORRESPONDENCE_ENABLED === "true",
        emailVerification:
          process.env.SKIPPER_EMAIL_VERIFICATION_ENABLED === "true",
        scheduler:
          process.env.SKIPPER_COMMERCIAL_SCHEDULER_ENABLED === "true",
        outreachSend:
          process.env.SKIPPER_OUTREACH_SEND_ENABLED === "true"
      }
    };
  }, signal);
}
