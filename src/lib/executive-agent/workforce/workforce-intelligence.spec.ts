import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  collectWorkforceIntelligence,
} from "./workforce-intelligence";

describe("SKIPPER unified operational intelligence", () => {
  function fixture(environment: string | undefined) {
    const calls: Array<[string, number]> = [];

    const dependencies = {
      environment,
      readWorkforce: async (ownerUserId: number) => {
        calls.push(["workforce", ownerUserId]);
        return { agents: [{ id: "existing-agent" }] };
      },
      readTown: async (ownerUserId: number) => {
        calls.push(["town", ownerUserId]);
        return {
          buildings: [{ id: "existing-building" }],
        };
      },
    };

    return { calls, dependencies };
  }

  it("combines existing workforce and town intelligence", async () => {
    const { dependencies } = fixture("production");

    const result = await collectWorkforceIntelligence(
      1,
      dependencies
    );

    assert.equal(
      result.workforce.agents[0].id,
      "existing-agent"
    );

    assert.equal(
      result.town?.buildings[0].id,
      "existing-building"
    );
  });

  it("preserves authenticated owner scope", async () => {
    const { calls, dependencies } = fixture("production");

    await collectWorkforceIntelligence(42, dependencies);

    assert.deepEqual(calls, [
      ["workforce", 42],
      ["town", 42],
    ]);
  });

  it("rejects invalid owner identities before retrieval", async () => {
    const { calls, dependencies } = fixture("production");

    for (const id of [0, -1, NaN, Infinity, 1.5]) {
      await assert.rejects(
        collectWorkforceIntelligence(id, dependencies)
      );
    }

    assert.equal(calls.length, 0);
  });

  it("declares read-only intelligence", async () => {
    const { dependencies } = fixture("production");

    const result = await collectWorkforceIntelligence(
      1,
      dependencies
    );

    assert.equal(result.readOnly, true);
    assert.equal(result.accessScope, "authenticated-owner");
  });

  it("preserves workforce data when town retrieval fails", async () => {
    const { dependencies } = fixture("production");

    dependencies.readTown = async () => {
      throw new Error("Private database error");
    };

    const result = await collectWorkforceIntelligence(
      1,
      dependencies
    );

    assert.equal(result.workforce.agents.length, 1);
    assert.equal(result.town, null);
    assert.equal(result.townSourceStatus, "unavailable");

    assert.doesNotMatch(
      JSON.stringify(result),
      /Private database error/
    );
  });

  it("fails closed when workforce retrieval fails", async () => {
    const { calls, dependencies } = fixture("production");

    dependencies.readWorkforce = async () => {
      throw new Error("Unavailable");
    };

    await assert.rejects(
      collectWorkforceIntelligence(1, dependencies)
    );

    assert.equal(calls.length, 0);
  });

  for (const environment of [
    "preview",
    "development",
    "test",
    undefined,
  ]) {
    it(
      `withholds town assignments in ${environment}`,
      async () => {
        const { calls, dependencies } = fixture(environment);

        const result = await collectWorkforceIntelligence(
          1,
          dependencies
        );

        assert.equal(result.town, null);

        assert.equal(
          result.townSourceStatus,
          "environment-restricted"
        );

        assert.deepEqual(calls, [["workforce", 1]]);
      }
    );
  }

  it("identifies successful town reader execution", async () => {
    const { dependencies } = fixture("production");

    const result = await collectWorkforceIntelligence(
      1,
      dependencies
    );

    assert.equal(result.townSourceStatus, "available");
  });
});
