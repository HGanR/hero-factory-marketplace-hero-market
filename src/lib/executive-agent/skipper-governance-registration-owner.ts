import "server-only";

import {
  withSkipperCommercialDb
} from "./skipper-commercial-db";

import {
  createGovernanceFingerprint,
  snapshotGovernanceFingerprintInput,
  campaignPermissionRecord,
  type GovernanceFingerprintInput
} from "./skipper-governance-fingerprint";

import {
  insertGovernanceRequest,
  type RegisteredGovernanceRequest
} from "./skipper-governance-request-registration";

export type DurableGovernanceRegistration =
  Readonly<
    RegisteredGovernanceRequest & {
      registrationCommitted: true;
    }
  >;

export async function registerGovernanceRequest(
  input: GovernanceFingerprintInput,
  signal?: AbortSignal
): Promise<DurableGovernanceRegistration> {
  signal?.throwIfAborted();

  const reviewed = snapshotGovernanceFingerprintInput(input);

  if (reviewed.campaignScope !== undefined &&
      campaignPermissionRecord(reviewed.campaignScope).fingerprintVersion === 3 &&
      process.env.SKIPPER_CAMPAIGN_SPECIALIST_GOVERNANCE_ENABLED !== "true") {
    throw new Error("CAMPAIGN_CONSULTATION_PERSISTENCE_NOT_READY");
  }

  const expectedFingerprint =
    createGovernanceFingerprint(reviewed);

  signal?.throwIfAborted();

  const capture: {
    adapterEntered: boolean;
    transactionEntered: boolean;
    invalidInvocation: boolean;
    evidence: RegisteredGovernanceRequest | null;
  } = {
    adapterEntered: false,
    transactionEntered: false,
    invalidInvocation: false,
    evidence: null
  };

  const registered =
    await withSkipperCommercialDb(
      async db => {
        if (capture.adapterEntered) {
          capture.invalidInvocation = true;

          throw new Error(
            "UNCONFIRMED_REGISTRATION_OUTCOME"
          );
        }

        capture.adapterEntered = true;
        signal?.throwIfAborted();

        return await db.transaction(
          async tx => {
            if (capture.transactionEntered) {
              capture.invalidInvocation = true;

              throw new Error(
                "UNCONFIRMED_REGISTRATION_OUTCOME"
              );
            }

            capture.transactionEntered = true;
            signal?.throwIfAborted();

            const evidence =
              await insertGovernanceRequest(
                tx,
                reviewed,
                signal
              );

            if (
              evidence.requestId !==
                reviewed.requestId ||
              evidence.adminUserId !==
                reviewed.adminUserId ||
              evidence.requestFingerprint !==
                expectedFingerprint ||
              evidence.status !== "pending"
            ) {
              throw new Error(
                "INVALID_REGISTRATION_EVIDENCE"
              );
            }

            signal?.throwIfAborted();

            if (
              capture.invalidInvocation ||
              capture.evidence !== null ||
              !Object.isFrozen(evidence)
            ) {
              throw new Error(
                "UNCONFIRMED_REGISTRATION_OUTCOME"
              );
            }

            capture.evidence = evidence;

            return evidence;
          }
        );
      },
      signal
    );

  signal?.throwIfAborted();

  if (
    capture.invalidInvocation ||
    !capture.adapterEntered ||
    !capture.transactionEntered ||
    capture.evidence === null ||
    registered !== capture.evidence ||
    !Object.isFrozen(registered) ||
    !registered ||
    registered.requestId !== reviewed.requestId ||
    registered.adminUserId !== reviewed.adminUserId ||
    registered.requestFingerprint !==
      expectedFingerprint ||
    registered.status !== "pending"
  ) {
    throw new Error(
      "UNCONFIRMED_REGISTRATION_OUTCOME"
    );
  }

  return Object.freeze({
    ...registered,
    registrationCommitted: true as const
  });
}
