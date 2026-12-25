import "server-only";

import mysql from "mysql2/promise";

import {
  createWorkforceOwnedTransport,
  type WorkforceOwnedTransport,
} from "./workforce-owned-transport";

import {
  verifyWorkforceWriteConnection,
} from "./workforce-write-connection";

import type {
  WorkforceDatabaseIdentity,
} from "./workforce-database-identity";

type Environment = Readonly<
  Record<string, string | undefined>
>;

export type WorkforceMysql2Verification =
  Readonly<{
    identity: WorkforceDatabaseIdentity;
    transportRetired: true;
    mutationAuthorized: false;
    operationalAuthority: false;
    credentialIssuanceAuthorized: false;
  }>;

function unavailable(): Error {
  return new Error(
    "Workforce MySQL2 verification unavailable."
  );
}

/**
 * Verification-only MySQL2 adapter.
 *
 * Owns the native transport before driver establishment.
 * Never returns the driver, socket, or transaction lease.
 * Never executes a mutation or issues credentials.
 */
export async function verifyWorkforceMysql2Transport(
  env: Environment = process.env
): Promise<WorkforceMysql2Verification> {

  let transport:
    WorkforceOwnedTransport | undefined;

  try {
    const verified =
      await verifyWorkforceWriteConnection(
        env,

        async config => {
          if (transport) {
            throw unavailable();
          }

          const owned =
            createWorkforceOwnedTransport();

          transport = owned;

          try {
            if (owned.isRetired()) {
              throw unavailable();
            }

            const pending = mysql.createConnection({
              ...config,

              ssl: {
                ...config.ssl,
                minVersion: "TLSv1.2",
              },

              multipleStatements: false,

              stream: () => {
                if (
                  owned.isRetired() ||
                  owned.socket.connecting ||
                  owned.socket.remoteAddress
                ) {
                  throw unavailable();
                }

                owned.socket.setNoDelay(true);

                owned.socket.connect(
                  config.port,
                  config.host
                );

                return owned.socket;
              },
            });

            const connection = await pending;

            connection.on("error", () => {
              owned.terminate();
            });

            if (owned.isRetired()) {
              owned.terminate();
              throw unavailable();
            }

            return Object.freeze({
              connection,

              terminate(): void {
                owned.terminate();
              },
            });

          } catch {
            owned.terminate();
            throw unavailable();
          }
        }
      );

    verified.retire();

    if (
      !transport ||
      !transport.isRetired() ||
      !transport.socket.destroyed
    ) {
      throw unavailable();
    }

    return Object.freeze({
      identity: verified.identity,
      transportRetired: true as const,
      mutationAuthorized: false as const,
      operationalAuthority: false as const,
      credentialIssuanceAuthorized: false as const,
    });

  } catch {
    throw unavailable();

  } finally {
    // This also covers a driver that has not yet
    // returned its connection lease when the
    // establishment deadline expires.
    transport?.terminate();
  }
}
