import "server-only";

import { createHash } from "node:crypto";

const DOMAIN = "SKIPPER_COMMERCIAL_RECOVERY_EVIDENCE";
const POLICY_VERSION = 1;
const MAX_DEPTH = 12;
const MAX_NODES = 512;
const MAX_STRING_BYTES = 65536;
const MAX_CANONICAL_BYTES = 262144;

const UUID_V4 =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

const HEX_64 = /^[a-f0-9]{64}$/;

export type RecoveryDigestTarget =
  | {
      operation: "registration_reconciliation";
      targetId: string;
      claimId: string;
    }
  | {
      operation: "incoming_reply_review";
      targetId: string;
      claimId: string;
    }
  | {
      operation: "scheduler_ownership_review";
      targetId: string;
      claimId: null;
    };

function invalid(): never {
  throw new Error("INVALID_RECOVERY_DIGEST_EVIDENCE");
}

function validateTarget(
  target: RecoveryDigestTarget
): void {
  if (
    !target ||
    typeof target !== "object" ||
    Array.isArray(target) ||
    (
      Object.getPrototypeOf(target) !== Object.prototype &&
      Object.getPrototypeOf(target) !== null
    ) ||
    Reflect.ownKeys(target).length !== 3 ||
    !["operation", "targetId", "claimId"].every(key => {
      const descriptor =
        Object.getOwnPropertyDescriptor(target, key);

      return Boolean(
        descriptor &&
        descriptor.enumerable &&
        "value" in descriptor
      );
    }) ||
    typeof target.targetId !== "string"
  ) invalid();

  switch (target.operation) {
    case "registration_reconciliation": {
      const memberId = Number(target.targetId);

      if (
        !/^[1-9][0-9]{0,15}$/.test(target.targetId) ||
        !Number.isSafeInteger(memberId) ||
        memberId <= 0 ||
        String(memberId) !== target.targetId ||
        typeof target.claimId !== "string" ||
        !UUID_V4.test(target.claimId)
      ) invalid();

      return;
    }

    case "incoming_reply_review":
      if (
        !HEX_64.test(target.targetId) ||
        typeof target.claimId !== "string" ||
        !UUID_V4.test(target.claimId)
      ) invalid();

      return;

    case "scheduler_ownership_review":
      if (
        !UUID_V4.test(target.targetId) ||
        target.claimId !== null
      ) invalid();

      return;

    default:
      invalid();
  }
}

function canonicalEvidence(value: unknown): string {
  const active = new Set<object>();

  let nodes = 0;
  let bytes = 0;

  function account(fragment: string): string {
    bytes += Buffer.byteLength(fragment, "utf8");

    if (bytes > MAX_CANONICAL_BYTES) invalid();

    return fragment;
  }

  function visit(input: unknown, depth: number): string {
    nodes += 1;

    if (nodes > MAX_NODES || depth > MAX_DEPTH) {
      invalid();
    }

    if (input === null) return account("null");

    switch (typeof input) {
      case "boolean":
        return account(input ? "true" : "false");

      case "string":
        if (
          Buffer.byteLength(input, "utf8") >
          MAX_STRING_BYTES
        ) invalid();

        return account(JSON.stringify(input));

      case "number":
        if (
          !Number.isSafeInteger(input) ||
          Object.is(input, -0)
        ) invalid();

        return account(String(input));

      case "object":
        break;

      default:
        invalid();
    }

    if (!input || typeof input !== "object") {
      invalid();
    }

    if (active.has(input)) invalid();

    active.add(input);

    try {
      if (Array.isArray(input)) {
        if (
          Object.getPrototypeOf(input) !== Array.prototype ||
          input.length > MAX_NODES ||
          Reflect.ownKeys(input).length !== input.length + 1
        ) invalid();

        const parts: string[] = [];

        account("[");

        for (let index = 0; index < input.length; index++) {
          const descriptor =
            Object.getOwnPropertyDescriptor(
              input,
              String(index)
            );

          if (
            !descriptor ||
            !descriptor.enumerable ||
            !("value" in descriptor)
          ) invalid();

          if (index > 0) account(",");

          parts.push(
            visit(descriptor.value, depth + 1)
          );
        }

        account("]");

        return "[" + parts.join(",") + "]";
      }

      const prototype = Object.getPrototypeOf(input);

      if (
        prototype !== Object.prototype &&
        prototype !== null
      ) invalid();

      const keys = Reflect.ownKeys(input);

      if (
        keys.length > MAX_NODES ||
        keys.some(key => typeof key !== "string")
      ) invalid();

      const sorted = (keys as string[]).sort();

      const parts: string[] = [];

      account("{");

      for (const key of sorted) {
        if (
          !/^[A-Za-z][A-Za-z0-9_]{0,79}$/.test(key) ||
          key === "constructor" ||
          key === "prototype"
        ) invalid();

        const descriptor =
          Object.getOwnPropertyDescriptor(input, key);

        if (
          !descriptor ||
          !descriptor.enumerable ||
          !("value" in descriptor)
        ) invalid();

        if (parts.length > 0) account(",");

        const encodedKey = account(JSON.stringify(key));

        account(":");

        parts.push(
          encodedKey + ":" +
          visit(descriptor.value, depth + 1)
        );
      }

      account("}");

      return "{" + parts.join(",") + "}";
    } finally {
      active.delete(input);
    }
  }

  return visit(value, 0);
}

/**
 * Internal deterministic recovery evidence fingerprint.
 *
 * Only trusted, explicitly projected server-side evidence
 * may be supplied by an authorized recovery coordinator.
 *
 * This utility does not establish evidence provenance,
 * historical authorization, provider acceptance,
 * worker termination, or mutation eligibility.
 *
 * No database access, network access, journal insertion,
 * correspondence transmission, or ownership release.
 *
 * Never pass credentials, message bodies, access tokens,
 * raw HTTP payloads, or unrestricted database records.
 */
export function createSkipperRecoveryEvidenceDigest(
  target: RecoveryDigestTarget,
  evidence: unknown
): string {
  validateTarget(target);

  if (
    !evidence ||
    typeof evidence !== "object" ||
    Array.isArray(evidence) ||
    Object.keys(evidence).length === 0
  ) invalid();

  const canonical = canonicalEvidence({
    domain: DOMAIN,
    policyVersion: POLICY_VERSION,
    operation: target.operation,
    targetId: target.targetId,
    claimId: target.claimId,
    evidence,
  });

  return createHash("sha256")
    .update(canonical, "utf8")
    .digest("hex");
}
