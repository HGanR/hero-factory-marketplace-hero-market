import test from "node:test";
import assert from "node:assert/strict";
import { Socket } from "node:net";

import {
  createWorkforceOwnedTransport,
} from "./workforce-owned-transport";

test("creates an unconnected native socket", () => {
  const transport = createWorkforceOwnedTransport();

  try {
    assert.ok(transport.socket instanceof Socket);
    assert.equal(transport.socket.connecting, false);
    assert.equal(transport.socket.remoteAddress, undefined);
    assert.equal(transport.isRetired(), false);
  } finally {
    transport.terminate();
  }
});

test("transport interface is frozen", () => {
  const transport = createWorkforceOwnedTransport();

  try {
    assert.equal(Object.isFrozen(transport), true);
  } finally {
    transport.terminate();
  }
});

test("termination destroys the underlying socket", () => {
  const transport = createWorkforceOwnedTransport();

  transport.terminate();

  assert.equal(transport.socket.destroyed, true);
  assert.equal(transport.isRetired(), true);
});

test("repeated termination is idempotent", () => {
  const transport = createWorkforceOwnedTransport();

  transport.terminate();
  transport.terminate();
  transport.terminate();

  assert.equal(transport.socket.destroyed, true);
  assert.equal(transport.isRetired(), true);
});

test("separate transports have independent ownership", () => {
  const first = createWorkforceOwnedTransport();
  const second = createWorkforceOwnedTransport();

  try {
    assert.notEqual(first.socket, second.socket);

    first.terminate();

    assert.equal(first.isRetired(), true);
    assert.equal(second.isRetired(), false);
    assert.equal(second.socket.destroyed, false);
  } finally {
    first.terminate();
    second.terminate();
  }
});

test("external socket destruction is detected", () => {
  const transport = createWorkforceOwnedTransport();

  transport.socket.destroy();

  assert.equal(transport.isRetired(), true);
});

test("socket close retires the transport", async () => {
  const transport = createWorkforceOwnedTransport();

  const closed = new Promise<void>(resolve => {
    transport.socket.once("close", () => resolve());
  });

  transport.terminate();

  await closed;

  assert.equal(transport.isRetired(), true);
});

test("socket error during setup is contained", () => {
  const transport = createWorkforceOwnedTransport();

  try {
    assert.doesNotThrow(() => {
      transport.socket.emit(
        "error",
        new Error("simulated transport error")
      );
    });
  } finally {
    transport.terminate();
  }
});

test("socket error after termination is contained", () => {
  const transport = createWorkforceOwnedTransport();

  transport.terminate();

  assert.doesNotThrow(() => {
    transport.socket.emit(
      "error",
      new Error("simulated late transport error")
    );
  });

  assert.equal(transport.isRetired(), true);
});

test("termination does not imply transaction authority", () => {
  const transport = createWorkforceOwnedTransport();

  transport.terminate();

  assert.deepEqual(
    Object.keys(transport).sort(),
    ["isRetired", "socket", "terminate"]
  );

  assert.equal("committed" in transport, false);
  assert.equal("operationalAuthority" in transport, false);
  assert.equal(
    "credentialIssuanceAuthorized" in transport,
    false
  );
});
