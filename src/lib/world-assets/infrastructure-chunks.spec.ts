import assert from "node:assert/strict";
import { test } from "node:test";
import { validateInfrastructureChunks } from "./infrastructure-chunks";

const asset = {
  id: "street-1",
  assetId: "builtin-infrastructure:street",
  position: [0, 0, 0],
};

function chunk(
  chunkKey = "0_0",
  placementsJson: unknown = [asset]
) {
  return { chunkKey, placementsJson };
}

test("valid infrastructure chunk succeeds", () => {
  assert.equal(
    validateInfrastructureChunks([chunk()]), null
  );
});

test("negative chunk coordinates are supported", () => {
  assert.equal(
    validateInfrastructureChunks([
      chunk("-1_-1", [
        { ...asset, position: [-1, 0, -1] },
      ]),
    ]),
    null
  );
});

test("incorrect chunk coordinates are rejected", () => {
  assert.match(
    validateInfrastructureChunks([chunk("1_0")]) ?? "",
    /coordinate mismatch/
  );
});

test("missing infrastructure chunk key is rejected", () => {
  assert.match(
    validateInfrastructureChunks([chunk("")]) ?? "",
    /coordinate mismatch/
  );
});

test("duplicate infrastructure chunks are rejected", () => {
  assert.match(
    validateInfrastructureChunks([chunk(), chunk()]) ?? "",
    /Duplicate infrastructure chunk/
  );
});

test("duplicate commercial chunk cannot obscure infrastructure", () => {
  assert.match(
    validateInfrastructureChunks([
      chunk(),
      chunk("0_0", [{ assetId: "commercial" }]),
    ]) ?? "",
    /Duplicate infrastructure chunk/
  );
});

test("unknown builtin namespace identifiers are rejected", () => {
  assert.match(
    validateInfrastructureChunks([
      chunk("0_0", [
        { ...asset, assetId: "builtin-infrastructure:fake" },
      ]),
    ]) ?? "",
    /Unknown infrastructure/
  );
});

test("invalid positions are rejected", () => {
  for (const position of [
    null, [], [NaN, 0, 0], ["0", 0, 0], [Infinity, 0, 0],
  ]) {
    assert.match(
      validateInfrastructureChunks([
        chunk("0_0", [{ ...asset, position }]),
      ]) ?? "",
      /Invalid infrastructure position/
    );
  }
});

test("serialized stored chunks can be published", () => {
  assert.equal(
    validateInfrastructureChunks([
      chunk("0_0", JSON.stringify([asset])),
    ], true),
    null
  );
});

test("serialized draft request chunks are rejected", () => {
  assert.match(
    validateInfrastructureChunks([
      chunk("0_0", JSON.stringify([asset])),
    ]) ?? "",
    /Invalid placement array/
  );
});

test("malformed stored JSON is rejected", () => {
  assert.match(
    validateInfrastructureChunks([
      chunk("0_0", "{invalid"),
    ], true) ?? "",
    /Invalid stored placement JSON/
  );
});

test("malformed chunks are rejected", () => {
  for (const value of [null, {}, [null], [[]]]) {
    assert.notEqual(
      validateInfrastructureChunks(value), null
    );
  }
});

test("commercial placement behavior remains unchanged", () => {
  assert.equal(
    validateInfrastructureChunks([
      chunk("legacy-key", [
        { assetId: "commercial-building" },
      ]),
    ]),
    null
  );
});
