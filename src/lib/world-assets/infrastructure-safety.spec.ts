import assert from "node:assert/strict";
import { test } from "node:test";

import {
  parseInfrastructureBounds,
  validateInfrastructurePlacement,
  validateInfrastructureCollection,
  snapInfrastructurePosition,
  snapInfrastructureRotation,
  infrastructureTerrainElevation,
} from "./infrastructure-safety";

import {
  FREE_INFRASTRUCTURE_ASSETS,
} from "./free-infrastructure";

import type { Placement } from "../world-engine/chunk-utils";

function placement(
  overrides: Partial<Placement> = {}
): Placement {
  return {
    id: "test-placement",
    assetId: "builtin-infrastructure:street",
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    ownerLayer: "user",
    ...overrides,
  };
}

const zone = {
  boundsJson: {
    minX: 10,
    maxX: 20,
    minZ: -5,
    maxZ: 5,
  },
};

test("all nine free assets accept valid placements", () => {
  assert.equal(FREE_INFRASTRUCTURE_ASSETS.length, 9);

  for (const asset of FREE_INFRASTRUCTURE_ASSETS) {
    assert.equal(
      validateInfrastructurePlacement(
        placement({ assetId: asset.id }), []
      ),
      null,
      asset.name
    );
  }
});

test("explicit bounds are supported", () => {
  assert.deepEqual(
    parseInfrastructureBounds(zone.boundsJson),
    zone.boundsJson
  );
});

test("center and dimensions are supported", () => {
  assert.deepEqual(
    parseInfrastructureBounds({
      centerX: 15,
      centerZ: 0,
      width: 10,
      length: 10,
    }),
    zone.boundsJson
  );
});

test("serialized database boundaries are supported", () => {
  assert.deepEqual(
    parseInfrastructureBounds(JSON.stringify(zone.boundsJson)),
    zone.boundsJson
  );
});

test("malformed boundaries fail closed", () => {
  const malformed = [
    null,
    {},
    [],
    "invalid JSON",
    { centerX: 15 },
    { minX: 10, maxX: 20 },
    { minX: 20, maxX: 10, minZ: 0, maxZ: 5 },
    { minX: 10, maxX: 10, minZ: 0, maxZ: 5 },
    { minX: NaN, maxX: 20, minZ: 0, maxZ: 5 },
    { minX: 10, maxX: Infinity, minZ: 0, maxZ: 5 },
    { centerX: 0, centerZ: 0, width: -1, length: 10 },
    { centerX: 0, centerZ: 0, width: 0, length: 10 },
    { centerX: "0", centerZ: 0, width: 10, length: 10 },
  ];

  for (const boundsJson of malformed) {
    assert.equal(parseInfrastructureBounds(boundsJson), null);

    assert.match(
      validateInfrastructurePlacement(
        placement(), [{ boundsJson }]
      ) ?? "",
      /Invalid reserved zone/
    );
  }
});

test("placement outside reserved zone succeeds", () => {
  assert.equal(
    validateInfrastructurePlacement(placement(), [zone]),
    null
  );
});

test("footprint intersection is rejected", () => {
  assert.match(
    validateInfrastructurePlacement(
      placement({ position: [7, 0, 0] }), [zone]
    ) ?? "",
    /intersects a reserved zone/
  );
});

test("rotated footprint intersection is rejected", () => {
  assert.match(
    validateInfrastructurePlacement(
      placement({
        position: [2, 0, 0],
        rotation: [0, Math.PI / 2, 0],
      }),
      [zone]
    ) ?? "",
    /intersects a reserved zone/
  );
});

test("world boundary overflow is rejected", () => {
  assert.match(
    validateInfrastructurePlacement(
      placement({ position: [99, 0, 0] }), []
    ) ?? "",
    /world boundaries/
  );
});

test("nonfinite transformations are rejected", () => {
  assert.match(
    validateInfrastructurePlacement(
      placement({ position: [NaN, 0, 0] }), []
    ) ?? "",
    /Invalid infrastructure transformation/
  );
});

test("invalid scale is rejected", () => {
  for (const scale of [0, -1, 0.24, 5.01, 100]) {
    assert.match(
      validateInfrastructurePlacement(
        placement({ scale: [scale, 1, 1] }), []
      ) ?? "",
      /scale must be/
    );
  }
});

test("vertical rotation is rejected", () => {
  assert.match(
    validateInfrastructurePlacement(
      placement({ rotation: [1, 0, 0] }), []
    ) ?? "",
    /horizontal rotation/
  );
});

test("excessive elevation is rejected", () => {
  assert.match(
    validateInfrastructurePlacement(
      placement({ position: [0, 41, 0] }), []
    ) ?? "",
    /elevation/
  );
});

test("platform ownership spoofing is rejected", () => {
  assert.match(
    validateInfrastructurePlacement(
      placement({
        ownerLayer: "platform" as Placement["ownerLayer"],
      }),
      []
    ) ?? "",
    /ownership layer/
  );
});

test("duplicate placement IDs are rejected", () => {
  assert.match(
    validateInfrastructureCollection(
      [placement(), placement()], []
    ) ?? "",
    /Duplicate/
  );
});

test("maximum infrastructure quantity is enforced", () => {
  const assets = Array.from(
    { length: 251 },
    (_, i) => placement({ id: `placement-${i}` })
  );

  assert.match(
    validateInfrastructureCollection(assets, []) ?? "",
    /Maximum 250/
  );
});

test("unknown builtin infrastructure is rejected", () => {
  assert.match(
    validateInfrastructureCollection([
      placement({
        assetId: "builtin-infrastructure:unknown",
      }),
    ], []) ?? "",
    /Unknown infrastructure/
  );
});

test("commercial assets remain outside infrastructure validation", () => {
  assert.equal(
    validateInfrastructureCollection([
      placement({ assetId: "commercial-building" }),
    ], []),
    null
  );
});

test("position and rotation snapping remain functional", () => {
  assert.equal(snapInfrastructurePosition(2.6), 3);

  assert.ok(
    Math.abs(
      snapInfrastructureRotation(16 * Math.PI / 180) -
      Math.PI / 12
    ) < 0.000001
  );
});

test("terrain elevation calculation is finite", () => {
  assert.ok(
    Number.isFinite(
      infrastructureTerrainElevation(placement(), 42)
    )
  );
});
