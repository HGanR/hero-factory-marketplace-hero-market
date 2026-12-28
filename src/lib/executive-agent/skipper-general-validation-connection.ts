import "server-only";

import mysql from "mysql2";

import {
  resolveGeneralValidationConfig,
} from "./skipper-general-validation-config";

import {
  GENERAL_VALIDATION_IDENTITY_QUERY,
  GENERAL_VALIDATION_TLS_QUERY,
  verifyGeneralValidationIdentity,
} from "./skipper-general-validation-identity";

const DEADLINE_MS = 15000;

function unavailable(): Error {
  return new Error(
    "General validation connection unavailable."
  );
}

export async function inspectGeneralValidationConnection(
  parentSignal?: AbortSignal
) {
  const deadline = AbortSignal.timeout(DEADLINE_MS);

  const signal = parentSignal
    ? AbortSignal.any([parentSignal, deadline])
    : deadline;

  let core: mysql.Connection | undefined;
  let onAbort: (() => void) | undefined;
  let disposed = false;

  const dispose = () => {
    if (!core || disposed) return;

    disposed = true;

    try {
      core.destroy();
    } catch {
      // Never expose transport errors.
    }
  };

  try {
    signal.throwIfAborted();

    const config =
      resolveGeneralValidationConfig(process.env);

    core = mysql.createConnection(config);

    const active = core;

    active.on("error", () => {});

    const connection = active.promise();

    connection.on("error", () => {});

    const result = await new Promise<
      ReturnType<typeof verifyGeneralValidationIdentity>
    >((resolve, reject) => {
      onAbort = () => {
        reject(unavailable());

        dispose();
      };

      signal.addEventListener(
        "abort",
        onAbort,
        { once: true }
      );

      if (signal.aborted) {
        onAbort();
        return;
      }

      const inspect = async () => {
        await connection.connect();

        signal.throwIfAborted();

        const [identityRows] =
          await connection.query(
            GENERAL_VALIDATION_IDENTITY_QUERY
          );

        signal.throwIfAborted();

        const [tlsRows] =
          await connection.query(
            GENERAL_VALIDATION_TLS_QUERY
          );

        signal.throwIfAborted();

        return verifyGeneralValidationIdentity(
          identityRows,
          tlsRows
        );
      };

      inspect().then(resolve, reject);
    });

    signal.throwIfAborted();

    return result;

  } catch {
    throw unavailable();

  } finally {
    if (onAbort) {
      signal.removeEventListener(
        "abort",
        onAbort
      );
    }

    dispose();
  }
}
