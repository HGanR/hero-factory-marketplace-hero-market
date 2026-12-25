import test from "node:test";
import assert from "node:assert/strict";

import { execFileSync } from "node:child_process";
import { once } from "node:events";

import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
} from "node:fs";

import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";

import {
  createServer,
  connect,
  type TLSSocket,
} from "node:tls";

import {
  createWorkforceOwnedTransport,
} from "./workforce-owned-transport";

test(
  "owned socket destruction terminates an established verified TLS session",
  { timeout: 15000 },
  async () => {

    const directory = mkdtempSync(
      join(tmpdir(), "skipper-local-tls-")
    );

    const transport =
      createWorkforceOwnedTransport();

    const peers = new Set<TLSSocket>();

    let server:
      ReturnType<typeof createServer> |
      undefined;

    let client: TLSSocket | undefined;

    const deadline = setTimeout(() => {
      transport.terminate();
      client?.destroy();

      for (const peer of peers) {
        peer.destroy();
      }

      server?.close();
    }, 10000);

    try {
      const keyPath = join(directory, "key.pem");
      const certPath = join(directory, "cert.pem");
      const configPath = join(directory, "openssl.cnf");

      writeFileSync(
        configPath,
        [
          "[req]",
          "distinguished_name = dn",
          "x509_extensions = extensions",
          "prompt = no",
          "[dn]",
          "CN = localhost",
          "[extensions]",
          "subjectAltName = DNS:localhost,IP:127.0.0.1",
          "basicConstraints = critical,CA:TRUE",
          "keyUsage = critical,digitalSignature,keyEncipherment,keyCertSign",
          "extendedKeyUsage = serverAuth",
          "",
        ].join("\n"),
        { mode: 0o600 }
      );

      execFileSync(
        "openssl",
        [
          "req",
          "-x509",
          "-newkey", "rsa:2048",
          "-nodes",
          "-days", "1",
          "-keyout", keyPath,
          "-out", certPath,
          "-config", configPath,
        ],
        {
          stdio: "ignore",
          timeout: 5000,
        }
      );

      const key = readFileSync(keyPath);
      const cert = readFileSync(certPath);

      server = createServer({
        key,
        cert,
        minVersion: "TLSv1.2",
      });

      server.on("secureConnection", peer => {
        peers.add(peer);

        peer.on("error", () => {});

        peer.once("close", () => {
          peers.delete(peer);
        });

        peer.on("data", data => {
          peer.write(data);
        });
      });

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

      const accepted = once(
        server,
        "secureConnection"
      );

      const connected = once(
        transport.socket,
        "connect"
      );

      transport.socket.connect(
        address.port,
        "127.0.0.1"
      );

      await connected;

      client = connect({
        socket: transport.socket,
        servername: "localhost",
        ca: cert,
        rejectUnauthorized: true,
        minVersion: "TLSv1.2",
      });

      client.on("error", () => {});

      await once(client, "secureConnect");

      const [peer] = await accepted as [TLSSocket];

      assert.equal(client.authorized, true);
      assert.equal(client.encrypted, true);

      assert.ok(
        client.getProtocol()?.startsWith("TLS")
      );

      assert.equal(
        transport.isRetired(),
        false
      );

      console.log(
        "PASS: Certificate-verified TLS session established."
      );

      const payload = Buffer.from(
        "SKIPPER_LOCAL_TLS_TEST"
      );

      const received = new Promise<Buffer>(
        (resolve, reject) => {
          let accumulated = Buffer.alloc(0);

          const onClose = () => {
            reject(new Error(
              "TLS session closed before echo."
            ));
          };

          client!.once("close", onClose);

          client!.on("data", function onData(chunk) {
            accumulated = Buffer.concat([
              accumulated,
              chunk,
            ]);

            if (accumulated.length >= payload.length) {
              client!.removeListener(
                "data",
                onData
              );

              client!.removeListener(
                "close",
                onClose
              );

              resolve(accumulated);
            }
          });
        }
      );

      client.write(payload);

      assert.deepEqual(
        await received,
        payload
      );

      console.log(
        "PASS: Encrypted bidirectional traffic verified."
      );

      const closed = Promise.all([
        once(transport.socket, "close"),
        once(client, "close"),
        once(peer, "close"),
      ]);

      transport.terminate();

      await closed;

      assert.equal(
        transport.socket.destroyed,
        true
      );

      assert.equal(client.destroyed, true);
      assert.equal(peer.destroyed, true);
      assert.equal(transport.isRetired(), true);

      console.log(
        "PASS: Underlying owned socket destroyed."
      );

      console.log(
        "PASS: Client TLS session terminated."
      );

      console.log(
        "PASS: Server-side TLS peer disconnected."
      );

      transport.terminate();

      assert.equal(
        transport.isRetired(),
        true
      );

      console.log(
        "PASS: Repeated termination remains safe."
      );

    } finally {
      clearTimeout(deadline);

      transport.terminate();
      client?.destroy();

      for (const peer of peers) {
        peer.destroy();
      }

      if (server?.listening) {
        await new Promise<void>(resolve => {
          server!.close(() => resolve());
        });
      }

      rmSync(directory, {
        recursive: true,
        force: true,
      });
    }
  }
);
