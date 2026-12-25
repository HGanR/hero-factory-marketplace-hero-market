import "server-only";

import { Socket } from "node:net";

export type WorkforceOwnedTransport = Readonly<{
  socket: Socket;
  terminate(): void;
  isRetired(): boolean;
}>;

/**
 * Internal transport ownership foundation.
 *
 * Does not establish a connection, authenticate a
 * database, authorize SQL, or establish rollback.
 *
 * A terminated transport must never be reused.
 */
export function createWorkforceOwnedTransport():
  WorkforceOwnedTransport {

  const socket = new Socket();

  let retired = false;

  // Prevent an unhandled socket error from escaping
  // during connection setup or transport retirement.
  socket.on("error", () => {
    // Driver-specific error handling remains separate.
  });

  socket.once("close", () => {
    retired = true;
  });

  return Object.freeze({
    socket,

    terminate(): void {
      if (retired && socket.destroyed) {
        return;
      }

      retired = true;

      socket.destroy();
    },

    isRetired(): boolean {
      return retired || socket.destroyed;
    },
  });
}
