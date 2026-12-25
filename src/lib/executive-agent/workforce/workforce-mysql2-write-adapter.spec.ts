import test from "node:test";
import assert from "node:assert/strict";

import { createServer } from "node:net";
import type { AddressInfo, Socket } from "node:net";
import { once } from "node:events";

import mysql from "mysql2/promise";

import {
  verifyWorkforceMysql2Transport,
} from "./workforce-mysql2-write-adapter";

import {
  createWorkforceOwnedTransport,
} from "./workforce-owned-transport";

import {
  establishWorkforceConnection,
} from "./workforce-connection-establishment";

const denied = {
  message: "Workforce MySQL2 verification unavailable.",
};

for (const environment of [
  "production",
  "test",
  "",
  undefined,
]) {
  test(
    `actual adapter denies environment ${String(environment)}`,
    async () => {
      await assert.rejects(
        verifyWorkforceMysql2Transport({
          VERCEL_ENV: environment,
          SKIPPER_WORKFORCE_DATABASE_URL:
            "mysql://synthetic:synthetic@127.0.0.1:1/skipper_validation",
        }),
        denied
      );
    }
  );
}

test("actual adapter denies missing dedicated configuration", async () => {
  await assert.rejects(
    verifyWorkforceMysql2Transport({
      VERCEL_ENV: "development",
    }),
    denied
  );
});

test("actual adapter denies unapproved database host", async () => {
  await assert.rejects(
    verifyWorkforceMysql2Transport({
      VERCEL_ENV: "development",
      SKIPPER_WORKFORCE_DATABASE_URL:
        "mysql://synthetic:synthetic@127.0.0.1:1/skipper_validation",
    }),
    denied
  );
});

test("actual adapter denies platform database fallback", async () => {
  await assert.rejects(
    verifyWorkforceMysql2Transport({
      VERCEL_ENV: "preview",
      DATABASE_URL:
        "mysql://synthetic:synthetic@127.0.0.1:1/hero-market",
    }),
    denied
  );
});

test(
  "actual MySQL2 stalled handshake permits owned transport termination",
  { timeout: 10000 },
  async () => {

    const owned =
      createWorkforceOwnedTransport();

    const peers = new Set<Socket>();

    let accepted = 0;
    let disconnected = 0;
    let streamRequests = 0;

    // Deliberately never send a MySQL greeting.
    // No database protocol or authentication is completed.
    const server = createServer(peer => {
      accepted++;
      peers.add(peer);

      peer.on("error", () => {});

      peer.once("close", () => {
        disconnected++;
        peers.delete(peer);
      });
    });

    try {
      const listening = once(
        server,
        "listening"
      );

      server.listen(0, "127.0.0.1");

      await listening;

      const address =
        server.address() as AddressInfo;

      assert.equal(
        address.address,
        "127.0.0.1"
      );

      const peerAccepted = once(
        server,
        "connection"
      );

      const attempt =
        establishWorkforceConnection(
          () => mysql.createConnection({
            host: "127.0.0.1",
            port: address.port,
            user: "synthetic-loopback",
            password: "synthetic-only",
            database: "synthetic",

            connectTimeout: 5000,
            multipleStatements: false,

            ssl: {
              rejectUnauthorized: true,
              verifyIdentity: true,
              minVersion: "TLSv1.2",
            },

            stream: () => {
              streamRequests++;

              owned.socket.connect(
                address.port,
                "127.0.0.1"
              );

              return owned.socket;
            },
          }),

          connection => {
            connection.on("error", () => {});
            owned.terminate();
          },

          1000
        );

      const deniedAttempt = assert.rejects(
        attempt,
        /Workforce connection establishment unavailable/
      );

      const [peer] = await peerAccepted as [Socket];

      assert.equal(accepted, 1);
      assert.equal(streamRequests, 1);

      console.log(
        "PASS: Actual MySQL2 driver used owned native socket."
      );

      const peerClosed = once(peer, "close");

      await deniedAttempt;

      owned.terminate();

      await peerClosed;

      assert.equal(owned.socket.destroyed, true);
      assert.equal(owned.isRetired(), true);
      assert.equal(disconnected, 1);

      console.log(
        "PASS: Stalled MySQL2 handshake exceeded deadline."
      );

      console.log(
        "PASS: Pending native transport terminated."
      );

      console.log(
        "PASS: Loopback server observed disconnection."
      );

    } finally {
      owned.terminate();

      for (const peer of peers) {
        peer.destroy();
      }

      if (server.listening) {
        await new Promise<void>(resolve => {
          server.close(() => resolve());
        });
      }
    }
  }
);
