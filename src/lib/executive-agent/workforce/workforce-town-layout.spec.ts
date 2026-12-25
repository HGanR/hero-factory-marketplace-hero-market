import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  DEFAULT_BUILDINGS,
  type GreenLayout,
} from "../../troo-world/green-terrain-layout";

import {
  resolveWorkforceTownLayout,
} from "./workforce-town-layout";

function fixture(): GreenLayout {
  return {
    version: 1,
    buildings: structuredClone(DEFAULT_BUILDINGS),
    trees: [],
    objects: [],
    imports: [],
    ambient: {
      enabled: false,
      sidewalks: false,
    },
  };
}

const studio: GreenLayout["imports"][number] = {
  elementKey: "synthetic-studio-1",
  glbUrl: "/models/world-assets/TROO_ID_STUDIO_V1.glb",
  position: [0, 0, 0],
  scale: 1,
  rotationY: 0,
};

describe("SKIPPER Troo Town spatial intelligence", () => {
  it("preserves the authoritative world identity", () => {
    const result = resolveWorkforceTownLayout({
      revision: 1,
      layout: fixture(),
    });

    assert.equal(result.worldId, "green-terrain");
  });

  it("preserves snapshot revision", () => {
    const result = resolveWorkforceTownLayout({
      revision: 17,
      layout: fixture(),
    });

    assert.equal(result.revision, 17);
  });

  it("recognizes the five permanent buildings", () => {
    const result = resolveWorkforceTownLayout({
      revision: 1,
      layout: fixture(),
    });

    assert.equal(result.placements.length, 5);
    assert.equal(result.summary.visibleBuildings, 5);
  });

  it("preserves hidden buildings without counting coverage", () => {
    const layout = fixture();
    layout.buildings["nexus-tower"].visible = false;

    const result = resolveWorkforceTownLayout({
      revision: 1,
      layout,
    });

    assert.equal(result.placements.length, 5);
    assert.equal(result.summary.visibleBuildings, 4);
  });

  it("recognizes verified studio placements", () => {
    const layout = fixture();
    layout.imports.push(studio);

    const result = resolveWorkforceTownLayout({
      revision: 1,
      layout,
    });

    assert.equal(result.summary.verifiedStudios, 1);

    assert.deepEqual(
      result.placements.find(
        p => p.buildingId === studio.elementKey
      )?.serviceDestinations,
      ["sovereign-id"]
    );
  });

  it("preserves imported placement identities", () => {
    const layout = fixture();
    layout.imports.push(studio);

    const result = resolveWorkforceTownLayout({
      revision: 1,
      layout,
    });

    assert.ok(result.placements.some(
      p => p.buildingId === studio.elementKey
    ));
  });

  it("does not guess ambiguous studio destinations", () => {
    const layout = fixture();

    layout.imports.push(
      studio,
      {
        ...studio,
        elementKey: "synthetic-studio-2",
      }
    );

    const result = resolveWorkforceTownLayout({
      revision: 1,
      layout,
    });

    assert.equal(result.summary.verifiedStudios, 0);
    assert.equal(result.summary.unclassifiedImports, 2);
  });

  it("does not classify arbitrary models as buildings", () => {
    const layout = fixture();

    layout.imports.push({
      ...studio,
      glbUrl: "/models/synthetic-vehicle.glb",
    });

    const result = resolveWorkforceTownLayout({
      revision: 1,
      layout,
    });

    assert.equal(result.summary.visibleBuildings, 5);
    assert.equal(result.summary.unclassifiedImports, 1);
  });

  it("preserves existing business signage", () => {
    const layout = fixture();

    layout.imports.push({
      ...studio,
      businessSign: "Synthetic Business",
    });

    const result = resolveWorkforceTownLayout({
      revision: 1,
      layout,
    });

    assert.equal(
      result.placements.find(
        p => p.buildingId === studio.elementKey
      )?.name,
      "Synthetic Business"
    );
  });

  it("recognizes the visible stadium destination", () => {
    const result = resolveWorkforceTownLayout({
      revision: 1,
      layout: fixture(),
    });

    assert.deepEqual(
      result.placements.find(
        p => p.buildingId === "stadium-elyseum"
      )?.serviceDestinations,
      ["stadium"]
    );
  });

  it("does not advertise a hidden stadium", () => {
    const layout = fixture();
    layout.buildings["stadium-elyseum"].visible = false;

    const result = resolveWorkforceTownLayout({
      revision: 1,
      layout,
    });

    assert.deepEqual(
      result.placements.find(
        p => p.buildingId === "stadium-elyseum"
      )?.serviceDestinations,
      []
    );
  });

  it("does not fabricate a missing saved layout", () => {
    const result = resolveWorkforceTownLayout(null);

    assert.equal(result.sourceStatus, "missing");
    assert.equal(result.summary.visibleBuildings, null);
    assert.deepEqual(result.placements, []);
  });

  it("rejects invalid revisions", () => {
    assert.throws(() =>
      resolveWorkforceTownLayout({
        revision: -1,
        layout: fixture(),
      })
    );
  });

  it("rejects malformed layout data", () => {
    assert.throws(() =>
      resolveWorkforceTownLayout({
        revision: 1,
        layout: {},
      })
    );
  });

  it("rejects duplicate placement identities", () => {
    const layout = fixture();
    layout.imports.push(studio, studio);

    assert.throws(() =>
      resolveWorkforceTownLayout({
        revision: 1,
        layout,
      })
    );
  });

  it("does not expose raw model URLs", () => {
    const layout = fixture();
    layout.imports.push(studio);

    const result = resolveWorkforceTownLayout({
      revision: 1,
      layout,
    });

    assert.equal(
      JSON.stringify(result).includes("glbUrl"),
      false
    );
  });
});
