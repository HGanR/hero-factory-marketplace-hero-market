import "server-only";

import {
  createWorkforceTransactionLifecycle,
} from "./workforce-transaction-lifecycle";

import {
  createWorkforceTransactionHandoff,
  type WorkforceHandoff,
  type WorkforceTransactionOwnership,
} from "./workforce-transaction-handoff";

import {
  resolveWorkforceDatabaseConfig,
  type WorkforceDatabaseConfig,
} from "./workforce-database-config";

import {
  verifyWorkforceDatabaseIdentity,
  type WorkforceDatabaseIdentity,
} from "./workforce-database-identity";

import {
  withWorkforceVerificationDeadline,
} from "./workforce-database-deadline";

import type {
  WorkforceTransactionPort,
} from "./workforce-transaction-evidence";

import {
  establishWorkforceConnection,
  WORKFORCE_CONNECTION_TIMEOUT_MS,
} from "./workforce-connection-establishment";

type Environment = Readonly<
  Record<string, string | undefined>
>;

export type WorkforceWriteConnectionPort =
  WorkforceTransactionPort & {
    query(
      sql: string
    ): Promise<readonly [unknown, unknown]>;
  };

export type WorkforceWriteConnectionLease =
  Readonly<{
    connection: WorkforceWriteConnectionPort;
    terminate(): void;
  }>;

type ConnectionFactory = (
  config: WorkforceDatabaseConfig
) => Promise<WorkforceWriteConnectionLease>;

export type VerifiedWorkforceWriteConnection =
  Readonly<{
    identity: WorkforceDatabaseIdentity;
    operationalAuthority: false;
    mutationAuthorized: false;
    retire(): void;
  }>;

const claimedConnections = new WeakSet<object>();

// Only capabilities issued by this verification boundary
// may transfer ownership. Structural copies are rejected.
type VerifiedOwnershipRecord = Readonly<{
  ownership: WorkforceHandoff;
  connection: WorkforceWriteConnectionPort;
}>;

const verifiedOwnership = new WeakMap<
  VerifiedWorkforceWriteConnection,
  VerifiedOwnershipRecord
>();

/**
 * Internal ownership transfer only.
 *
 * Does not expose the connection, authorize SQL,
 * authenticate an administrator or permit issuance.
 */
export function transferVerifiedWorkforceOwnership(
  verified: unknown
): WorkforceTransactionOwnership | null {
  if (
    !verified ||
    typeof verified !== "object"
  ) {
    return null;
  }

  const capability = verifiedOwnership.get(
    verified as VerifiedWorkforceWriteConnection
  );

  if (!capability) {
    return null;
  }

  return capability.ownership.handoff();
}

/**
 * Internal, single-use lifecycle transfer.
 *
 * The driver and ownership capability originate from
 * the same private verification record.
 *
 * No caller-supplied driver, SQL, mutation callback,
 * or credential issuance authority is accepted.
 *
 * Not connected to a live execution path.
 */
export function transferVerifiedWorkforceLifecycle(
  verified: unknown
): WorkforceTransactionPort | null {
  if (
    !verified ||
    typeof verified !== "object"
  ) {
    return null;
  }

  const record = verifiedOwnership.get(
    verified as VerifiedWorkforceWriteConnection
  );

  if (!record) {
    return null;
  }

  const owner = record.ownership.handoff();

  if (!owner) {
    return null;
  }

  try {
    return createWorkforceTransactionLifecycle(
      record.connection,
      owner
    );
  } catch {
    owner.retire();

    throw unavailable();
  }
}

function claimConnection(
  lease: WorkforceWriteConnectionLease
): boolean {
  const connection = lease?.connection;

  if (
    !connection ||
    typeof connection !== "object" ||
    claimedConnections.has(connection)
  ) {
    return false;
  }

  claimedConnections.add(connection);

  return true;
}

function retireLateConnection(
  lease: WorkforceWriteConnectionLease
): void {
  // A late response must never terminate a
  // connection already owned by another operation.
  if (!claimConnection(lease)) {
    return;
  }

  try {
    lease.terminate();
  } catch {
    // The connection remains permanently claimed.
    // Never expose transport-specific errors.
  }
}

function unavailable(): Error {
  return new Error(
    "Workforce write connection unavailable."
  );
}

/**
 * Internal verification foundation.
 *
 * Accepts a trusted connection factory only.
 * Does not expose the raw connection, execute SQL
 * mutations, or authorize credential issuance.
 *
 * The connection is permanently claimed once received.
 * A successful verification transfers retirement
 * responsibility to the returned capability.
 */
export async function verifyWorkforceWriteConnection(
  env: Environment,
  connect: ConnectionFactory,
  establishmentTimeoutMs = WORKFORCE_CONNECTION_TIMEOUT_MS
): Promise<VerifiedWorkforceWriteConnection> {

  let lease:
    WorkforceWriteConnectionLease | undefined;

  let ownsConnection = false;
  let retired = false;

  function retire(): void {
    if (!ownsConnection || retired) {
      return;
    }

    retired = true;

    try {
      lease?.terminate();
    } catch {
      // Never expose driver details.
    }
  }

  try {
    // Unlike the read foundation, writes require an
    // explicitly identified non-production environment.
    if (
      env.VERCEL_ENV !== "development" &&
      env.VERCEL_ENV !== "preview"
    ) {
      throw unavailable();
    }

    const config =
      resolveWorkforceDatabaseConfig(env);

    lease = await establishWorkforceConnection(
      () => connect(config),
      retireLateConnection,
      establishmentTimeoutMs
    );

    if (!claimConnection(lease)) {
      throw unavailable();
    }

    ownsConnection = true;

    const connection = lease.connection;

    const [identityRows] =
      await withWorkforceVerificationDeadline(
        () => connection.query(
          "SELECT DATABASE() AS db, CURRENT_USER() AS account"
        )
      );

    const [tlsRows] =
      await withWorkforceVerificationDeadline(
        () => connection.query(
          "SHOW SESSION STATUS LIKE 'Ssl_cipher'"
        )
      );

    const identity =
      verifyWorkforceDatabaseIdentity(
        identityRows,
        tlsRows
      );

    const ownership =
      createWorkforceTransactionHandoff(() => {
        if (!ownsConnection || retired) {
          throw unavailable();
        }

        retired = true;

        // Preserve cleanup failure evidence for the
        // ownership state machine.
        lease!.terminate();
      });

    const verified = Object.freeze({
      identity,
      operationalAuthority: false as const,
      mutationAuthorized: false as const,

      retire(): void {
        ownership.retire();
      },
    });

    verifiedOwnership.set(
      verified,
      Object.freeze({
        ownership,
        connection,
      })
    );

    return verified;

  } catch {
    retire();
    throw unavailable();
  }
}
