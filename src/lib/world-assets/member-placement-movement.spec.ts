import { test } from "node:test";
import assert from "node:assert/strict";
import type { Placement } from "@/lib/world-engine/chunk-utils";
import { moveMemberPlacement } from "./member-placement-movement";

const assetId = "builtin-infrastructure:bench";

function fixture(): Placement {
  return {
    id: "bench-1",
    assetId,
    position: [0, 0, 0],
    rotation: [0, Math.PI / 2, 0],
    scale: [1, 1, 1],
    ownerLayer: "user",
  };
}

const owned = new Set([assetId]);

test("authorized asset moves and snaps to grid", () => {
  const original = fixture();
  const result = moveMemberPlacement(
    [original], original.id, 12.4, 18.6,
    42, [], owned
  );

  assert.equal(result.error, null);
  assert.equal(result.placements[0].position[0], 12);
  assert.equal(result.placements[0].position[2], 19);
  assert.ok(Number.isFinite(result.placements[0].position[1]));
});

test("original placement is not mutated", () => {
  const original = fixture();
  const snapshot = JSON.stringify(original);

  moveMemberPlacement(
    [original], original.id, 12, 18,
    42, [], owned
  );

  assert.equal(JSON.stringify(original), snapshot);
});

test("identity rotation and scale are preserved", () => {
  const original = fixture();

  const result = moveMemberPlacement(
    [original], original.id, 12, 18,
    42, [], owned
  );

  assert.equal(result.error, null);
  const moved = result.placements[0];

  assert.equal(moved.id, original.id);
  assert.equal(moved.assetId, original.assetId);
  assert.deepEqual(moved.rotation, original.rotation);
  assert.deepEqual(moved.scale, original.scale);
});

test("unauthorized asset movement is rejected", () => {
  const original = fixture();

  const result = moveMemberPlacement(
    [original], original.id, 12, 18,
    42, [], new Set()
  );

  assert.ok(result.error);
  assert.equal(result.placements[0], original);
});

test("unknown placement cannot be moved", () => {
  const result = moveMemberPlacement(
    [fixture()], "missing", 12, 18,
    42, [], owned
  );

  assert.ok(result.error);
});

test("non-user placement cannot be moved", () => {
  const original = {
    ...fixture(),
    ownerLayer: undefined,
  };

  const result = moveMemberPlacement(
    [original], original.id, 12, 18,
    42, [], owned
  );

  assert.ok(result.error);
});

test("nonfinite coordinates are rejected", () => {
  for (const value of [NaN, Infinity, -Infinity]) {
    const result = moveMemberPlacement(
      [fixture()], "bench-1", value, 18,
      42, [], owned
    );

    assert.ok(result.error);
  }
});

test("world boundary overflow is rejected", () => {
  const result = moveMemberPlacement(
    [fixture()], "bench-1", 101, 0,
    42, [], owned
  );

  assert.ok(result.error);
});

test("infrastructure footprint overflow is rejected", () => {
  const result = moveMemberPlacement(
    [fixture()], "bench-1", 100, 0,
    42, [], owned
  );

  assert.ok(result.error);
});

test("unsnapped movement remains supported", () => {
  const result = moveMemberPlacement(
    [fixture()], "bench-1", 12.4, 18.6,
    42, [], owned, false
  );

  assert.equal(result.error, null);
  assert.equal(result.placements[0].position[0], 12.4);
  assert.equal(result.placements[0].position[2], 18.6);
});

test("authorized commercial building can move", () => {
  const building = {
    ...fixture(),
    id: "building-1",
    assetId: "owned-building-test",
  };

  const result = moveMemberPlacement(
    [building], building.id, 20, 25,
    42, [], new Set([building.assetId])
  );

  assert.equal(result.error, null);
  assert.equal(result.placements[0].position[0], 20);
  assert.equal(result.placements[0].position[2], 25);
});
