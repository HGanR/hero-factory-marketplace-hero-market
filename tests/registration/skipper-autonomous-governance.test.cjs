const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function loadGovernanceDependency(
  name,
  resolveDependency, runtimeEnv
) {
  const allowed = new Set([
    "./skipper-governance-fingerprint",
    "./skipper-campaign-scope",
    "./skipper-governance-journal-ownership",
    "./skipper-governance-journal-finalization",
        "./skipper-campaign-authority-binding"
  ]);

  if (!allowed.has(name)) {
    throw new Error(
      "Unexpected governance dependency: " + name
    );
  }

  const filename = path.resolve(
    __dirname,
    "../../src/lib/executive-agent/",
    name.slice(2) + ".ts"
  );

  const source = fs.readFileSync(
    filename,
    "utf8"
  );

  const compiled = ts.transpileModule(
    source,
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022
      }
    }
  ).outputText;

  const loaded = { exports: {} };

  vm.runInNewContext(compiled, {
    module: loaded,
    exports: loaded.exports,
    Buffer,
    process: { env: runtimeEnv },
    require(dependency) {
      if (dependency === "server-only") {
        return {};
      }

      if (dependency === "node:crypto") {
        return require(dependency);
      }

      return resolveDependency(dependency);
    }
  });

  return loaded.exports;
}

const path = require("node:path");

const now = Math.floor(Date.now() / 1000);

const previousGeneration =
  "11111111-1111-4111-8111-111111111111";

const replacementGeneration =
  "22222222-2222-4222-8222-222222222222";

const active = {
  authorityKind: "legacy",
  authorityGeneration: previousGeneration,
  authorizedBy: 1,
  authorizedAfter: now - 60,
  expiresAfter: now + 3600,
  suspendedAfter: null,
  revokedAfter: null,
  databaseNow: now
};

const input = {
  expectedAuthorityGeneration: null,
  adminUserId: 1,
  workflow: "registration_outreach",
  action: "grant",
  rationale: "Explicit executive authorization.",
  humanConfirmed: true,
  durationHours: 24
};

function fixture(options = {}) {
  const calls = [];
  const state = {
    committed: false,
    rolledBack: false
  };

  const mod = { exports: {} };

  const source = fs.readFileSync(
    path.resolve(
      __dirname,
      "../../src/lib/executive-agent/" +
      "skipper-autonomous-governance.ts"
    ),
    "utf8"
  );

  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    }
  }).outputText;


  let expectedState = {
    ...active,
    authorizedAfter: now,
    expiresAfter: now + 86400
  };

  let registeredRequest = null;
  let pendingJournal = null;
  let finalizedJournal = null;
  let campaignBinding = null;
  let campaignOffset = 0;

  const runtimeEnv = {
    ADMIN_USERNAME: "executive-test",
    ...options.env
  };

  const tx = {
    async execute(query) {
      calls.push(query);
      const index = calls.length - 1;

      if (options.disableCampaignAt === index) {
        runtimeEnv.SKIPPER_CAMPAIGN_GOVERNANCE_ENABLED =
          "false";
      }

      if (options.cancelAt === index) {
        options.controller.abort();
      }


      if (options.failAt === index) {
        throw new Error("Simulated database failure");
      }

      const responses = [
        options.admins ?? [{ id: 1 }],
        options.previous ?? [],
        { affectedRows: options.mutationRows ?? 1 },
        options.updated
          ? options.updated.map(row => ({
              ...row,
              authorityGeneration:
                Object.prototype.hasOwnProperty.call(
                  options,
                  "readbackGeneration"
                )
                  ? options.readbackGeneration
                  : replacementGeneration
            }))
          : [{
              ...expectedState,
              authorityGeneration:
                Object.prototype.hasOwnProperty.call(
                  options,
                  "readbackGeneration"
                )
                  ? options.readbackGeneration
                  : replacementGeneration
            }],
        { affectedRows: options.auditRows ?? 1 }
      ];

      if (registeredRequest) {
        const scope = registeredRequest.campaignScope;
        const sqlText = query.text;

        if (/FROM skipper_campaign_scopes/.test(sqlText) &&
            /fingerprintVersion/.test(sqlText) &&
            !/INSERT INTO/.test(sqlText)) {
          campaignOffset++;
          return [options.campaignScopeRows ?? [{
            requestId: registeredRequest.requestId,
            requestFingerprint:
              pendingJournal.requestFingerprint,
            fingerprintVersion: scope?.specialistConsultation === undefined ? 2 : 3,
            specialistConsultationEnabled: scope?.specialistConsultation === undefined ? null : scope.specialistConsultation ? 1 : 0,
            adminUserId: registeredRequest.adminUserId,
            audience: scope?.audience,
            durationHours: scope?.durationHours,
            repliesEnabled: scope?.replies ? 1 : 0,
            notificationsEnabled: scope?.notify ? 1 : 0,
            ...options.campaignScopeOverrides
          }]];
        }

        if (/FROM skipper_campaign_authority_bindings b/.test(sqlText)) {
          campaignOffset++;
          return [options.continuityRows ?? [{
            authorityGeneration: query.values[0],
            requestId: options.originalCampaignRequestId
          }]];
        }

        if (/INSERT INTO skipper_campaign_authority_bindings/.test(sqlText)) {
          campaignOffset++;
          campaignBinding = {
            authorityGeneration: query.values[0],
            requestId: query.values[1]
          };

          return [{
            affectedRows: options.bindingRows ?? 1
          }];
        }

        if (/FROM skipper_campaign_authority_bindings/.test(sqlText)) {
          campaignOffset++;
          return [options.bindingReadback ?? [{
            ...campaignBinding
          }]];
        }

        const journalIndex = index - campaignOffset;

        const journalResponses = [
          responses[0],
          options.journalRows ?? [pendingJournal],
          responses[1],
          responses[2],
          responses[3],
          responses[4],
          { affectedRows: options.finalizationRows ?? 1 }
        ];

        if (journalIndex === 6) {
          finalizedJournal = {
            ...pendingJournal,
            status: "committed",
            auditId: query.values[0],
            resultingAuthorityGeneration: query.values[1],
            resolvedAfter: now,
            ...options.finalizedOverrides
          };
        }

        if (journalIndex === 7) {
          return [[finalizedJournal]];
        }

        return [journalResponses[journalIndex]];
      }

      return [responses[index]];
    }
  };

  const db = {
    async transaction(run) {
      let result;

      try {
        if (options.bypassTransaction) {
          return options.bypassTransaction;
        }

        if (options.duplicateTransaction === "concurrent") {
          const first = run(tx);
          const second = run(tx);
          const outcomes = await Promise.allSettled([first, second]);
          if (outcomes[0].status === "rejected") {
            throw outcomes[0].reason;
          }
          result = outcomes[0].value;
        } else {
          result = await run(tx);
        }

        if (options.commitFailure) {
          throw new Error("SIMULATED_COMMIT_FAILURE");
        }
      } catch (error) {
        state.rolledBack = true;
        throw error;
      }

      state.committed = true;

      if (options.duplicateTransaction === "afterCommit") {
        await assert.rejects(run(tx), /UNCONFIRMED_GOVERNANCE_OUTCOME/);
      }

      // Failures after commit must not simulate rollback.
      if (options.afterCommit) {
        options.afterCommit();
      }

      if (options.lostCommitResponse) {
        throw new Error("SIMULATED_LOST_COMMIT_RESPONSE");
      }

      if (options.alterCommitEvidence) {
        return options.alterCommitEvidence(result);
      }

      return result;
    }
  };

  vm.runInNewContext(compiled, {
    module: mod,
    exports: mod.exports,
    process: {
      env: runtimeEnv
    },
    require: function resolveGovernanceModule(name) {
      if (name === "server-only") return {};

      if (name === "node:crypto") {
        return require(name);
      }

      if (name === "drizzle-orm") {
        return {
          sql(strings, ...values) {
            return {
              text: strings.join("?"),
              values
            };
          }
        };
      }


      if (name === "./skipper-database-integer") {
        const numericSource = fs.readFileSync(
          path.resolve(
            __dirname,
            "../../src/lib/executive-agent/" +
            "skipper-database-integer.ts"
          ),
          "utf8"
        );

        const numericModule = { exports: {} };

        const numericCompiled = ts.transpileModule(
          numericSource,
          {
            compilerOptions: {
              module: ts.ModuleKind.CommonJS,
              target: ts.ScriptTarget.ES2022
            }
          }
        ).outputText;

        vm.runInNewContext(numericCompiled, {
          module: numericModule,
          exports: numericModule.exports,
          require(dependency) {
            if (dependency === "server-only") {
              return {};
            }

            throw new Error(
              "Unexpected numeric dependency: " +
              dependency
            );
          }
        });

        return numericModule.exports;
      }

      if (name === "./skipper-authority-generation") {
        const generationSource = fs.readFileSync(
          path.resolve(
            __dirname,
            "../../src/lib/executive-agent/" +
            "skipper-authority-generation.ts"
          ),
          "utf8"
        );

        const generationModule = { exports: {} };

        const generationCompiled = ts.transpileModule(
          generationSource,
          {
            compilerOptions: {
              module: ts.ModuleKind.CommonJS,
              target: ts.ScriptTarget.ES2022
            }
          }
        ).outputText;

        vm.runInNewContext(generationCompiled, {
          module: generationModule,
          exports: generationModule.exports,
          require(dependency) {
            if (dependency === "server-only") return {};

            if (dependency === "node:crypto") {
              return {
                randomUUID: () =>
                  options.generatedGeneration ??
                  replacementGeneration
              };
            }

            throw new Error(
              "Unexpected generation import: " +
              dependency
            );
          }
        });

        return generationModule.exports;
      }

      if ([
        "./skipper-governance-fingerprint",
    "./skipper-campaign-scope",
        "./skipper-governance-journal-ownership",
        "./skipper-governance-journal-finalization",
        "./skipper-campaign-authority-binding"
      ].includes(name)) {
        return loadGovernanceDependency(
          name,
          dependency => resolveGovernanceModule(dependency), runtimeEnv
        );
      }

      if (name === "./skipper-campaign-queue-preparation") {
        return {
          async prepareSkipperCampaignQueue(
            tx, requestId, authorityGeneration, signal
          ) {
            signal?.throwIfAborted();

            if (options.prepareCampaignQueue) {
              return options.prepareCampaignQueue(
                tx, requestId, authorityGeneration, signal
              );
            }

            return Object.freeze({
              requestId,
              authorityGeneration,
              recipientCount: 0,
              preparedCount: 0
            });
          }
        };
      }

      if (name === "./skipper-commercial-db") {
        return {
          withSkipperCommercialDb: async run => {
            if (options.bypassAdapter) return options.bypassAdapter;
            if (options.duplicateAdapter === "concurrent") {
              const outcomes = await Promise.allSettled([run(db), run(db)]);
              if (outcomes[0].status === "rejected") {
                throw outcomes[0].reason;
              }
              return outcomes[0].value;
            }
            const result = await run(db);
            if (options.duplicateAdapter === "afterCommit") {
              await assert.rejects(run(db), /UNCONFIRMED_GOVERNANCE_OUTCOME/);
            }
            return options.alterAdapterEvidence
              ? options.alterAdapterEvidence(result)
              : result;
          }
        };
      }

      throw new Error("Unexpected import: " + name);
    }
  });

  return {

    run(request, signal) {
      return this.runRaw({
        ...request,
        expectedAuthorityGeneration:
          options.previous?.[0]?.authorityGeneration ??
          (request.action === "grant"
            ? null
            : previousGeneration)
      }, signal);
    },

    runRegistered(request, signal) {
      registeredRequest = { ...request };

      const crypto = require("node:crypto");

      const fingerprint = crypto.createHash("sha256")
        .update(JSON.stringify([
          request.campaignScope
            ? request.campaignScope.specialistConsultation === undefined ? "skipper-governance-request-v2" : "skipper-governance-request-v3"
            : "skipper-governance-request-v1",
          request.requestId,
          request.adminUserId,
          request.workflow,
          request.action,
          request.rationale.trim(),
          true,
          request.expectedAuthorityGeneration,
          request.durationHours ?? null,
          ...(request.campaignScope ? [
            request.campaignScope.audience,
            request.campaignScope.replies,
            request.campaignScope.notify,
            ...(request.campaignScope.specialistConsultation === undefined ? [] : [request.campaignScope.specialistConsultation])
          ] : [])
        ]))
        .digest("hex");

      pendingJournal = {
        requestId: request.requestId,
        adminUserId: request.adminUserId,
        workflow: request.workflow,
        action: request.action,
        requestFingerprint: fingerprint,
        expectedAuthorityGeneration:
          request.expectedAuthorityGeneration,
        status: "pending",
        auditId: null,
        resultingAuthorityGeneration: null,
        rejectionCode: null,
        resolvedAt: null,
        createdAfter: now - 10,
        databaseNow: now,
        ...options.journalOverrides
      };

      return this.runRaw(request, signal);
    },

    runRaw(request, signal) {
      if (request.action === "grant" &&
          request.campaignScope) {
        expectedState = {
          ...expectedState,
          authorityKind: "campaign",
          expiresAfter:
            now + request.durationHours * 3600
        };
      }

      if (request.action !== "grant") {
        expectedState = {
          ...(options.previous?.[0] ?? active)
        };

        if (request.action === "suspend") {
          expectedState.suspendedAfter = now;
        }

        if (request.action === "resume") {
          expectedState.suspendedAfter = null;
        }

        if (request.action === "revoke") {
          expectedState.revokedAfter = now;
        }
      }

      if (registeredRequest) {
        return mod.exports.executeRegisteredGovernanceRequest(
          request,
          signal
        );
      }

      return mod.exports.changeSkipperStandingAuthority(
        request,
        signal
      );
    },

    calls,
    state
  };
}

test("grant commits mutation and audit together", async () => {
  const f = fixture();
  const result = await f.run(input);

  assert.equal(result.ok, true);
  assert.equal(f.state.committed, true);
  assert.equal(f.calls.length, 5);
  assert.match(f.calls[2].text, /INSERT INTO/);
  assert.match(f.calls[4].text, /executive_agent_audit_logs/);
});

test("human confirmation is mandatory", async () => {
  const f = fixture();

  await assert.rejects(
    f.run({ ...input, humanConfirmed: false }),
    /HUMAN_CONFIRMATION_REQUIRED/
  );

  assert.equal(f.calls.length, 0);
});

test("invalid administrator is rejected", async () => {
  const f = fixture();

  await assert.rejects(
    f.run({ ...input, adminUserId: 0 }),
    /INVALID_ADMINISTRATOR/
  );

  assert.equal(f.calls.length, 0);
});

test("unsupported workflow is rejected", async () => {
  const f = fixture();

  await assert.rejects(
    f.run({ ...input, workflow: "deployment" }),
    /INVALID_WORKFLOW/
  );

  assert.equal(f.calls.length, 0);
});

test("unsupported action is rejected", async () => {
  const f = fixture();

  await assert.rejects(
    f.run({ ...input, action: "override" }),
    /INVALID_ACTION/
  );
});

test("invalid rationale is rejected", async () => {
  const f = fixture();

  await assert.rejects(
    f.run({ ...input, rationale: "yes" }),
    /INVALID_RATIONALE/
  );
});

test("grant duration cannot exceed 30 days", async () => {
  const f = fixture();

  await assert.rejects(
    f.run({ ...input, durationHours: 721 }),
    /INVALID_DURATION/
  );
});

test("missing executive identity denies governance", async () => {
  const f = fixture({
    env: { ADMIN_USERNAME: "" }
  });

  await assert.rejects(
    f.run(input),
    /EXECUTIVE_IDENTITY_UNAVAILABLE/
  );

  assert.equal(f.calls.length, 0);
});

test("database must confirm executive authority", async () => {
  const f = fixture({ admins: [] });

  await assert.rejects(
    f.run(input),
    /EXECUTIVE_AUTHORITY_REQUIRED/
  );

  assert.equal(f.state.rolledBack, true);
  assert.equal(f.calls.length, 1);
});

test("executive identity is locked and revalidated", async () => {
  const f = fixture();
  await f.run(input);

  assert.match(f.calls[0].text, /FOR UPDATE/);
  assert.match(f.calls[0].text, /isActive = 1/);
  assert.match(f.calls[0].text, /isApproved = 1/);
  assert.match(f.calls[0].text, /BINARY username/);
});

test("ambiguous grants fail closed", async () => {
  const f = fixture({
    previous: [active, active]
  });

  await assert.rejects(
    f.run(input),
    /AMBIGUOUS_AUTHORIZATION/
  );

  assert.equal(f.state.rolledBack, true);
});

test("unconfirmed mutation rolls back", async () => {
  const f = fixture({ mutationRows: 0 });

  await assert.rejects(
    f.run(input),
    /UNCONFIRMED_MUTATION/
  );

  assert.equal(f.state.rolledBack, true);
  assert.equal(f.state.committed, false);
});

test("audit failure rolls back governance mutation", async () => {
  const f = fixture({ failAt: 4 });

  await assert.rejects(
    f.run(input),
    /Simulated database failure/
  );

  assert.equal(f.state.rolledBack, true);
  assert.equal(f.state.committed, false);
});

test("unconfirmed audit rolls back governance mutation", async () => {
  const f = fixture({ auditRows: 0 });

  await assert.rejects(
    f.run(input),
    /UNCONFIRMED_MUTATION/
  );

  assert.equal(f.state.rolledBack, true);
});

test("missing updated state prevents commit", async () => {
  const f = fixture({ updated: [] });

  await assert.rejects(
    f.run(input),
    /UNCONFIRMED_AUTHORIZATION_STATE/
  );

  assert.equal(f.state.rolledBack, true);
});

test("active grant replacement is SQL restricted", async () => {
  const f = fixture({
    previous: [active],
    mutationRows: 0
  });

  await assert.rejects(
    f.run(input),
    /UNCONFIRMED_MUTATION/
  );

  assert.match(f.calls[2].text, /revokedAt IS NOT NULL/);
  assert.match(f.calls[2].text, /expiresAt <= UTC_TIMESTAMP/);
});

test("suspension preserves original expiration", async () => {
  const f = fixture({ previous: [active] });

  await f.run({
    ...input,
    action: "suspend",
    durationHours: undefined
  });

  assert.match(f.calls[2].text, /SET suspendedAt/);
  assert.doesNotMatch(f.calls[2].text, /SET expiresAt/);
  assert.match(f.calls[2].text, /revokedAt IS NULL/);
});

test("resume requires unrevoked unexpired authority", async () => {
  const f = fixture({
    previous: [{
      ...active,
      suspendedAfter: now - 10
    }]
  });

  await f.run({
    ...input,
    action: "resume",
    durationHours: undefined
  });

  assert.match(f.calls[2].text, /revokedAt IS NULL/);
  assert.match(f.calls[2].text, /suspendedAt IS NOT NULL/);
  assert.match(f.calls[2].text, /expiresAt > UTC_TIMESTAMP/);
});

test("revocation records persistent termination", async () => {
  const f = fixture({ previous: [active] });

  await f.run({
    ...input,
    action: "revoke",
    durationHours: undefined
  });

  assert.match(f.calls[2].text, /SET revokedAt/);
  assert.equal(f.state.committed, true);
});

test("cancelled request performs no database operations", async () => {
  const f = fixture();
  const controller = new AbortController();
  controller.abort();

  await assert.rejects(
    f.run(input, controller.signal)
  );

  assert.equal(f.calls.length, 0);
});


test("incorrect grant owner prevents commit", async () => {
  const f = fixture({
    updated: [{
      ...active,
      authorizedBy: 99,
      authorizedAfter: now,
      expiresAfter: now + 86400
    }]
  });

  await assert.rejects(
    f.run(input),
    /INVALID_AUTHORIZATION_READBACK/
  );

  assert.equal(f.state.rolledBack, true);
  assert.equal(f.calls.length, 4);
});

test("incorrect grant duration prevents commit", async () => {
  const f = fixture({
    updated: [active]
  });

  await assert.rejects(
    f.run(input),
    /INVALID_AUTHORIZATION_READBACK/
  );

  assert.equal(f.state.rolledBack, true);
});

test("unconfirmed suspension prevents commit", async () => {
  const f = fixture({
    previous: [active],
    updated: [active]
  });

  await assert.rejects(
    f.run({
      ...input,
      action: "suspend",
      durationHours: undefined
    }),
    /INVALID_AUTHORIZATION_READBACK/
  );

  assert.equal(f.state.rolledBack, true);
});

test("unconfirmed revocation prevents commit", async () => {
  const f = fixture({
    previous: [active],
    updated: [active]
  });

  await assert.rejects(
    f.run({
      ...input,
      action: "revoke",
      durationHours: undefined
    }),
    /INVALID_AUTHORIZATION_READBACK/
  );

  assert.equal(f.state.rolledBack, true);
});

test("malformed authorization readback prevents commit", async () => {
  const f = fixture({
    updated: [{ authorityKind: "legacy",}]
  });

  await assert.rejects(
    f.run(input),
    /INVALID_AUTHORIZATION_READBACK/
  );

  assert.equal(f.state.rolledBack, true);
});


test("grant persists and audits replacement generation", async () => {
  const f = fixture();
  const result = await f.run(input);

  assert.equal(
    result.authorization.authorityGeneration,
    replacementGeneration
  );

  assert.match(
    f.calls[2].text,
    /authorityGeneration/
  );

  assert.ok(
    f.calls[2].values.includes(replacementGeneration)
  );

  const evidence = f.calls[4].values
    .filter(value => typeof value === "string")
    .map(value => {
      try {
        return JSON.parse(value);
      } catch {
        return null;
      }
    })
    .find(value => value && value.current);

  assert.ok(evidence);
  assert.equal(evidence.previous, null);
  assert.equal(
    evidence.current.authorityGeneration,
    replacementGeneration
  );
});

test("invalid previous generation prevents mutation", async () => {
  const f = fixture({
    previous: [{
      ...active,
      authorityGeneration: null
    }]
  });

  await assert.rejects(
    f.run(input),
    /INVALID_AUTHORIZATION_STATE/
  );

  assert.equal(f.calls.length, 2);
  assert.equal(f.state.rolledBack, true);
});

test("generation collision prevents mutation", async () => {
  const f = fixture({
    previous: [active],
    generatedGeneration: previousGeneration
  });

  await assert.rejects(
    f.run(input),
    /AUTHORITY_GENERATION_COLLISION/
  );

  assert.equal(f.calls.length, 2);
  assert.equal(f.state.rolledBack, true);
});

test("stale generation readback prevents commit", async () => {
  const f = fixture({
    previous: [active],
    readbackGeneration: previousGeneration
  });

  await assert.rejects(
    f.run({
      ...input,
      action: "suspend",
      durationHours: undefined
    }),
    /INVALID_AUTHORIZATION_READBACK/
  );

  assert.equal(f.calls.length, 4);
  assert.equal(f.state.rolledBack, true);
  assert.equal(f.state.committed, false);
});

for (const action of ["suspend", "resume", "revoke"]) {
  test(action + " rotates authority generation", async () => {
    const previous = {
      ...active,
      suspendedAfter:
        action === "resume" ? now - 10 : null
    };

    const f = fixture({ previous: [previous] });

    const result = await f.run({
      ...input,
      action,
      durationHours: undefined
    });

    assert.equal(
      result.authorization.authorityGeneration,
      replacementGeneration
    );

    assert.match(
      f.calls[2].text,
      /SET[\s\S]*authorityGeneration = \?/
    );

    assert.match(
      f.calls[2].text,
      /WHERE[\s\S]*authorityGeneration = \?/
    );

    assert.ok(
      f.calls[2].values.includes(previousGeneration)
    );

    assert.ok(
      f.calls[2].values.includes(replacementGeneration)
    );

    assert.equal(f.state.committed, true);
  });
}


test("missing generation readback prevents commit", async () => {
  for (const value of [undefined, null]) {
    const f = fixture({
      readbackGeneration: value
    });

    await assert.rejects(
      f.run(input),
      /INVALID_AUTHORIZATION_READBACK/
    );

    assert.equal(f.calls.length, 4);
    assert.equal(f.state.rolledBack, true);
    assert.equal(f.state.committed, false);
  }
});

test("noncanonical generation readback prevents commit", async () => {
  for (const suffix of ["\\n", "\\r\\n", " "]) {
    const f = fixture({
      readbackGeneration:
        replacementGeneration + suffix
    });

    await assert.rejects(
      f.run(input),
      /INVALID_AUTHORIZATION_READBACK/
    );

    assert.equal(f.state.rolledBack, true);
    assert.equal(f.state.committed, false);
  }
});

test("renewed grant replaces revoked generation and audits continuity", async () => {
  const previous = {
    ...active,
    revokedAfter: now - 10
  };

  const f = fixture({
    previous: [previous]
  });

  const result = await f.run(input);

  assert.equal(
    result.authorization.authorityGeneration,
    replacementGeneration
  );

  assert.notEqual(
    result.authorization.authorityGeneration,
    previousGeneration
  );

  assert.match(
    f.calls[2].text,
    /UPDATE\s+skipper_autonomous_correspondence_authorizations/
  );

  assert.ok(
    f.calls[2].values.includes(previousGeneration)
  );

  assert.ok(
    f.calls[2].values.includes(replacementGeneration)
  );

  const evidence = f.calls[4].values
    .filter(value => typeof value === "string")
    .map(value => {
      try {
        return JSON.parse(value);
      } catch {
        return null;
      }
    })
    .find(value =>
      value && value.previous && value.current
    );

  assert.ok(evidence);

  assert.equal(
    evidence.previous.authorityGeneration,
    previousGeneration
  );

  assert.equal(
    evidence.current.authorityGeneration,
    replacementGeneration
  );

  assert.equal(
    evidence.current.revokedAfter,
    null
  );

  assert.equal(f.state.committed, true);
});

test("renewed grant audit failure prevents commit", async () => {
  const f = fixture({
    previous: [{
      ...active,
      revokedAfter: now - 10
    }],
    failAt: 4
  });

  await assert.rejects(f.run(input));

  assert.equal(f.calls.length, 5);
  assert.equal(f.state.rolledBack, true);
  assert.equal(f.state.committed, false);
});


test("malformed previous owner prevents mutation", async () => {
  for (const value of [
    true, false, null, undefined,
    "01", " 1", "1e0", "0x1",
    "1\n", [1], 2147483648
  ]) {
    const f = fixture({
      previous: [{
        ...active,
        authorizedBy: value
      }]
    });

    await assert.rejects(
      f.run(input)
    );

    assert.equal(f.calls.length, 2);
    assert.equal(f.state.committed, false);
    assert.equal(f.state.rolledBack, true);
  }
});

test("malformed previous timestamps prevent mutation", async () => {
  for (const field of [
    "authorizedAfter",
    "expiresAfter",
    "databaseNow",
    "suspendedAfter",
    "revokedAfter"
  ]) {
    for (const value of [
      true, false, undefined,
      "01", "1e3", " 123",
      "123\n", [123], 1.5
    ]) {
      const f = fixture({
        previous: [{
          ...active,
          [field]: value
        }]
      });

      await assert.rejects(
        f.run(input)
      );

      assert.equal(f.calls.length, 2);
      assert.equal(f.state.committed, false);
      assert.equal(f.state.rolledBack, true);
    }
  }
});

test("malformed grant owner readback prevents commit", async () => {
  for (const value of [
    true, false, null, undefined,
    "01", " 1", "1e0",
    "0x1", "1\n", [1]
  ]) {
    const f = fixture({
      updated: [{
        ...active,
        authorizedBy: value,
        authorizedAfter: now,
        expiresAfter: now + 86400,
        suspendedAfter: null,
        revokedAfter: null
      }]
    });

    await assert.rejects(
      f.run(input),
      /INVALID_AUTHORIZATION_READBACK/
    );

    assert.equal(f.calls.length, 4);
    assert.equal(f.state.committed, false);
    assert.equal(f.state.rolledBack, true);
  }
});

test("canonical decimal grant evidence preserves valid governance", async () => {
  const f = fixture({
    updated: [{
      ...active,
      authorizedBy: "1",
      authorizedAfter: String(now),
      expiresAfter: String(now + 86400),
      suspendedAfter: null,
      revokedAfter: null
    }]
  });

  const result = await f.run(input);

  assert.equal(result.ok, true);
  assert.equal(f.state.committed, true);
  assert.equal(f.calls.length, 5);

  assert.equal(
    result.authorization.authorityGeneration,
    replacementGeneration
  );
});

test("missing expected generation fails before storage", async () => {
  const f = fixture();

  const {
    expectedAuthorityGeneration,
    ...request
  } = input;

  await assert.rejects(
    f.runRaw(request),
    /INVALID_EXPECTED_GENERATION/
  );

  assert.equal(f.calls.length, 0);
});

test("malformed expected generation fails before storage", async () => {
  for (const value of [
    undefined,
    false,
    123,
    {},
    [],
    "",
    previousGeneration.toUpperCase() + "A",
    previousGeneration + "\n",
    previousGeneration + "\r\n",
    previousGeneration + " "
  ]) {
    const f = fixture();

    await assert.rejects(
      f.runRaw({
        ...input,
        expectedAuthorityGeneration: value
      }),
      /INVALID_EXPECTED_GENERATION/
    );

    assert.equal(f.calls.length, 0);
  }
});

test("null generation cannot authorize existing lifecycle changes", async () => {
  for (const action of ["suspend", "resume", "revoke"]) {
    const f = fixture({ previous: [active] });

    await assert.rejects(
      f.runRaw({
        ...input,
        action,
        durationHours: undefined,
        expectedAuthorityGeneration: null
      }),
      /EXPECTED_GENERATION_REQUIRED/
    );

    assert.equal(f.calls.length, 0);
  }
});

for (const action of ["grant", "suspend", "resume", "revoke"]) {
  test("obsolete reviewed generation denies " + action, async () => {
    const f = fixture({
      previous: [{
        ...active,
        suspendedAfter:
          action === "resume" ? now - 10 : null,
        revokedAfter:
          action === "grant" ? now - 10 : null
      }]
    });

    await assert.rejects(
      f.runRaw({
        ...input,
        action,
        durationHours:
          action === "grant" ? 24 : undefined,
        expectedAuthorityGeneration: replacementGeneration
      }),
      /AUTHORITY_GENERATION_CONFLICT/
    );

    assert.equal(f.calls.length, 2);
    assert.equal(f.state.rolledBack, true);
    assert.equal(f.state.committed, false);
  });
}

test("initial grant cannot replace an existing revoked generation", async () => {
  const f = fixture({
    previous: [{
      ...active,
      revokedAfter: now - 10
    }]
  });

  await assert.rejects(
    f.runRaw({
      ...input,
      expectedAuthorityGeneration: null
    }),
    /AUTHORITY_GENERATION_CONFLICT/
  );

  assert.equal(f.calls.length, 2);
  assert.equal(f.state.rolledBack, true);
  assert.equal(f.state.committed, false);
});

test("existing generation cannot create an absent authority", async () => {
  const f = fixture({ previous: [] });

  await assert.rejects(
    f.runRaw({
      ...input,
      expectedAuthorityGeneration: previousGeneration
    }),
    /AUTHORITY_GENERATION_CONFLICT/
  );

  assert.equal(f.calls.length, 2);
  assert.equal(f.state.rolledBack, true);
});

test("null persisted row cannot become an initial grant", async () => {
  const f = fixture({ previous: [null] });

  await assert.rejects(
    f.runRaw(input),
    /INVALID_AUTHORIZATION_STATE/
  );

  assert.equal(f.calls.length, 2);
  assert.equal(f.state.rolledBack, true);
});

for (const action of ["suspend", "resume"]) {
  test("historical ownership denies " + action, async () => {
    const f = fixture({
      previous: [{
        ...active,
        authorizedBy: 99,
        suspendedAfter:
          action === "resume" ? now - 10 : null
      }]
    });

    await assert.rejects(
      f.runRaw({
        ...input,
        action,
        durationHours: undefined,
        expectedAuthorityGeneration: previousGeneration
      }),
      /AUTHORITY_OWNERSHIP_REQUIRED/
    );

    assert.equal(f.calls.length, 2);
    assert.equal(f.state.rolledBack, true);
  });
}

test("current executive can revoke historical authority", async () => {
  const f = fixture({
    previous: [{
      ...active,
      authorizedBy: 99
    }]
  });

  const result = await f.runRaw({
    ...input,
    action: "revoke",
    durationHours: undefined,
    expectedAuthorityGeneration: previousGeneration
  });

  assert.equal(result.ok, true);
  assert.equal(f.state.committed, true);
  assert.equal(result.authorization.authorizedBy, 99);
});

test("audit records executive reviewed generation", async () => {
  const f = fixture({ previous: [active] });

  await f.runRaw({
    ...input,
    action: "suspend",
    durationHours: undefined,
    expectedAuthorityGeneration: previousGeneration
  });

  const evidence = f.calls[4].values
    .filter(value => typeof value === "string")
    .map(value => {
      try {
        return JSON.parse(value);
      } catch {
        return null;
      }
    })
    .find(value =>
      value &&
      value.expectedAuthorityGeneration === previousGeneration
    );

  assert.ok(evidence);
  assert.equal(evidence.humanConfirmed, true);
  assert.equal(f.state.committed, true);
});


const registeredInput = Object.freeze({
  ...input,
  requestId: "33333333-3333-4333-8333-333333333333"
});

test("registered governance commits all three records", async () => {
  const f = fixture();
  const result = await f.runRegistered(registeredInput);

  assert.equal(f.state.committed, true);
  assert.equal(f.state.rolledBack, false);
  assert.equal(f.calls.length, 8);

  assert.equal(result.journal.status, "committed");
  assert.equal(
    result.journal.requestId,
    registeredInput.requestId
  );
  assert.equal(result.journal.auditId, result.auditId);
  assert.equal(
    result.journal.resultingAuthorityGeneration,
    result.authorization.authorityGeneration
  );

  assert.match(f.calls[0].text, /marketplace_users/);
  assert.match(f.calls[1].text, /skipper_governance_requests/);
  assert.match(f.calls[2].text, /skipper_autonomous_correspondence_authorizations/);
  assert.match(f.calls[5].text, /executive_agent_audit_logs/);
  assert.match(f.calls[6].text, /UPDATE skipper_governance_requests/);
  assert.match(f.calls[7].text, /FOR UPDATE/);

  const auditInput = f.calls[5].values
    .filter(value => typeof value === "string")
    .map(value => {
      try { return JSON.parse(value); }
      catch { return null; }
    })
    .find(value => value?.requestId);

  assert.ok(auditInput);
  assert.equal(
    auditInput.requestId,
    registeredInput.requestId
  );
  assert.equal(
    auditInput.requestFingerprint,
    result.journal.requestFingerprint
  );
});

for (const [label, options] of [
  ["missing journal", { journalRows: [] }],
  ["committed journal", {
    journalOverrides: { status: "committed" }
  }],
  ["rejected journal", {
    journalOverrides: { status: "rejected" }
  }],
  ["substituted fingerprint", {
    journalOverrides: {
      requestFingerprint: "a".repeat(64)
    }
  }],
  ["substituted administrator", {
    journalOverrides: { adminUserId: 2 }
  }],
  ["substituted workflow", {
    journalOverrides: { workflow: "incoming_reply" }
  }],
  ["substituted action", {
    journalOverrides: { action: "revoke" }
  }],
  ["substituted request", {
    journalOverrides: {
      requestId: "44444444-4444-4444-8444-444444444444"
    }
  }],
  ["substituted generation", {
    journalOverrides: {
      expectedAuthorityGeneration: previousGeneration
    }
  }]
]) {
  test(label + " prevents registered authority mutation", async () => {
    const f = fixture(options);

    await assert.rejects(
      f.runRegistered(registeredInput)
    );

    assert.equal(f.state.committed, false);
    assert.equal(f.state.rolledBack, true);
    assert.equal(f.calls.length, 2);
  });
}

for (const [label, options] of [
  ["unconfirmed authority mutation", {
    mutationRows: 0
  }],
  ["unconfirmed audit", {
    auditRows: 0
  }],
  ["unconfirmed journal finalization", {
    finalizationRows: 0
  }],
  ["ambiguous journal finalization", {
    finalizationRows: 2
  }],
  ["substituted final audit", {
    finalizedOverrides: {
      auditId: "55555555-5555-4555-8555-555555555555"
    }
  }],
  ["substituted final generation", {
    finalizedOverrides: {
      resultingAuthorityGeneration: previousGeneration
    }
  }],
  ["unresolved final journal", {
    finalizedOverrides: {
      status: "pending"
    }
  }]
]) {
  test(label + " rolls back registered execution", async () => {
    const f = fixture(options);

    await assert.rejects(
      f.runRegistered(registeredInput)
    );

    assert.equal(f.state.committed, false);
    assert.equal(f.state.rolledBack, true);
  });
}

for (let index = 0; index < 8; index++) {
  test("registered storage failure at stage " + index +
    " prevents commit", async () => {
    const f = fixture({ failAt: index });

    await assert.rejects(
      f.runRegistered(registeredInput)
    );

    assert.equal(f.state.committed, false);
    assert.equal(f.state.rolledBack, true);
    assert.equal(f.calls.length, index + 1);
  });
}

test("pre-cancelled registered execution never accesses storage", async () => {
  const f = fixture();
  const controller = new AbortController();

  controller.abort();

  await assert.rejects(
    f.runRegistered(
      registeredInput,
      controller.signal
    )
  );

  assert.equal(f.calls.length, 0);
  assert.equal(f.state.committed, false);
});



for (const [action, previous] of [
  ["suspend", { ...active }],
  ["resume", {
    ...active,
    suspendedAfter: now - 20
  }],
  ["revoke", { ...active }],
  ["grant", {
    ...active,
    revokedAfter: now - 20
  }]
]) {
  test("registered lifecycle commits: " + action, async () => {
    const f = fixture({
      previous: [previous]
    });

    const request = {
      ...registeredInput,
      action,
      expectedAuthorityGeneration:
        previous.authorityGeneration
    };

    if (action !== "grant") {
      delete request.durationHours;
    }

    const result = await f.runRegistered(request);

    assert.equal(f.state.committed, true);
    assert.equal(f.state.rolledBack, false);
    assert.equal(f.calls.length, 8);

    assert.equal(result.journal.status, "committed");
    assert.equal(result.journal.action, action);
    assert.equal(
      result.journal.requestId,
      request.requestId
    );

    assert.equal(
      result.journal.auditId,
      result.auditId
    );

    assert.equal(
      result.journal.resultingAuthorityGeneration,
      replacementGeneration
    );

    assert.notEqual(
      result.authorization.authorityGeneration,
      previous.authorityGeneration
    );

    if (action !== "grant") {
      assert.equal(
        result.authorization.expiresAfter,
        previous.expiresAfter
      );
    }

    if (action === "suspend") {
      assert.equal(
        result.authorization.suspendedAfter,
        now
      );
    }

    if (action === "resume") {
      assert.equal(
        result.authorization.suspendedAfter,
        null
      );
    }

    if (action === "revoke") {
      assert.equal(
        result.authorization.revokedAfter,
        now
      );
    }

    if (action === "grant") {
      assert.equal(
        result.authorization.revokedAfter,
        null
      );

      assert.equal(
        result.authorization.expiresAfter -
        result.authorization.authorizedAfter,
        86400
      );
    }
  });
}

for (let index = 0; index < 8; index++) {
  test(
    "registered cancellation at stage " + index +
    " prevents commit",
    async () => {
      const controller = new AbortController();

      const f = fixture({
        cancelAt: index,
        controller
      });

      await assert.rejects(
        f.runRegistered(
          registeredInput,
          controller.signal
        )
      );

      assert.equal(
        controller.signal.aborted,
        true
      );

      assert.equal(
        f.state.committed,
        false
      );

      assert.equal(
        f.state.rolledBack,
        true
      );

      assert.equal(
        f.calls.length,
        index + 1
      );
    }
  );
}



test("registered confirmed commit returns receipt", async () => {
  const f = fixture();

  const result = await f.runRegistered(
    registeredInput
  );

  assert.equal(result.governanceCommitted, true);
  assert.equal(Object.isFrozen(result), true);
  assert.equal(Object.isFrozen(result.journal), true);
  assert.equal(Object.isFrozen(result.authorization), true);
  assert.equal(f.state.committed, true);
  assert.equal(f.state.rolledBack, false);
  assert.equal(f.calls.length, 8);
});

test("registered commit failure returns no success", async () => {
  const f = fixture({
    commitFailure: true
  });

  await assert.rejects(
    f.runRegistered(registeredInput),
    /SIMULATED_COMMIT_FAILURE/
  );

  assert.equal(f.state.committed, false);
  assert.equal(f.state.rolledBack, true);
  assert.equal(f.calls.length, 8);
});

test("registered lost commit response never retries", async () => {
  const f = fixture({
    lostCommitResponse: true
  });

  await assert.rejects(
    f.runRegistered(registeredInput),
    /SIMULATED_LOST_COMMIT_RESPONSE/
  );

  assert.equal(f.state.committed, true);
  assert.equal(f.state.rolledBack, false);
  assert.equal(f.calls.length, 8);
});

test("registered cancellation after commit denies receipt", async () => {
  const controller = new AbortController();

  const f = fixture({
    afterCommit: () => controller.abort()
  });

  await assert.rejects(
    f.runRegistered(
      registeredInput,
      controller.signal
    )
  );

  assert.equal(controller.signal.aborted, true);
  assert.equal(f.state.committed, true);
  assert.equal(f.state.rolledBack, false);
  assert.equal(f.calls.length, 8);
});

for (const [label, alterCommitEvidence] of [
  ["missing result", () => null],

  ["missing success", result => ({
    ...result,
    ok: false
  })],

  ["missing journal", result => ({
    ...result,
    journal: null
  })],

  ["substituted workflow", result => ({
    ...result,
    workflow: "incoming_reply"
  })],

  ["substituted action", result => ({
    ...result,
    action: "revoke"
  })],

  ["invalid audit", result => ({
    ...result,
    auditId: "invalid"
  })],

  ["substituted request", result => ({
    ...result,
    journal: {
      ...result.journal,
      requestId: "44444444-4444-4444-8444-444444444444"
    }
  })],

  ["substituted administrator", result => ({
    ...result,
    journal: {
      ...result.journal,
      adminUserId: 2
    }
  })],

  ["substituted fingerprint", result => ({
    ...result,
    journal: {
      ...result.journal,
      requestFingerprint: "a".repeat(64)
    }
  })],

  ["unresolved journal", result => ({
    ...result,
    journal: {
      ...result.journal,
      status: "pending"
    }
  })],

  ["substituted journal workflow", result => ({
    ...result,
    journal: {
      ...result.journal,
      workflow: "incoming_reply"
    }
  })],

  ["substituted journal action", result => ({
    ...result,
    journal: {
      ...result.journal,
      action: "revoke"
    }
  })],

  ["substituted journal audit", result => ({
    ...result,
    journal: {
      ...result.journal,
      auditId: "55555555-5555-4555-8555-555555555555"
    }
  })],

  ["substituted resulting generation", result => ({
    ...result,
    journal: {
      ...result.journal,
      resultingAuthorityGeneration:
        "66666666-6666-4666-8666-666666666666"
    }
  })],

  ["missing authorization", result => ({
    ...result,
    authorization: null
  })]

]) {
  test(
    "registered post-commit evidence rejects " + label,
    async () => {
      const f = fixture({ alterCommitEvidence });

      await assert.rejects(
        f.runRegistered(registeredInput),
        /UNCONFIRMED_GOVERNANCE_OUTCOME/
      );

      assert.equal(f.state.committed, true);
      assert.equal(f.state.rolledBack, false);
      assert.equal(f.calls.length, 8);
    }
  );
}

for (const layer of ["Adapter", "Transaction"]) {
  for (const phase of ["concurrent", "afterCommit"]) {
    test("registered duplicate " + layer + " " + phase + " denies receipt", async () => {
      const f = fixture({ ["duplicate" + layer]: phase });

      await assert.rejects(
        f.runRegistered(registeredInput),
        /UNCONFIRMED_GOVERNANCE_OUTCOME/
      );

      // No second mutation or audit. A post-commit failure is uncertain,
      // not a rollback and not a signal to replay the decision.
      assert.equal(f.calls.length, 8);
      assert.equal(f.state.committed, phase === "afterCommit");
      assert.equal(f.state.rolledBack, phase === "concurrent");
    });
  }
}

for (const layer of ["Adapter", "Transaction"]) {
  test("registered bypassed " + layer + " rejects prior genuine receipt", async () => {
    const prior = await fixture().runRegistered(registeredInput);
    const f = fixture({ ["bypass" + layer]: prior });

    await assert.rejects(
      f.runRegistered(registeredInput),
      /UNCONFIRMED_GOVERNANCE_OUTCOME/
    );
    assert.equal(f.calls.length, 0);
    assert.equal(f.state.committed, false);
  });
}

for (const [label, options] of [
  ["transaction", { alterCommitEvidence: result => Object.freeze({ ...result }) }],
  ["adapter", { alterAdapterEvidence: result => Object.freeze({ ...result }) }]
]) {
  test("registered " + label + " rejects even an identical evidence copy", async () => {
    const f = fixture(options);

    await assert.rejects(
      f.runRegistered(registeredInput),
      /UNCONFIRMED_GOVERNANCE_OUTCOME/
    );
    assert.equal(f.calls.length, 8);
    assert.equal(f.state.committed, true);
    assert.equal(f.state.rolledBack, false);
  });
}

test("registered receipt cannot be modified after transaction readback", async () => {
  const f = fixture({
    alterCommitEvidence: result => {
      assert.equal(Reflect.set(result, "auditId", "forged"), false);
      assert.equal(Reflect.set(result.journal, "status", "pending"), false);
      assert.equal(Reflect.set(result.authorization, "authorizedBy", 99), false);
      return result;
    }
  });
  const result = await f.runRegistered(registeredInput);
  assert.equal(result.governanceCommitted, true);
  assert.equal(result.authorization.authorizedBy, 1);
  assert.equal(result.journal.status, "committed");
});


test("authority classification rejects unknown kind", async () => {
  const f = fixture({
    previous: [{
      ...active,
      authorityKind: "unknown"
    }]
  });

  await assert.rejects(
    f.run({
      ...input,
      action: "suspend",
      durationHours: undefined
    }),
    /INVALID_AUTHORITY_KIND/
  );

  assert.equal(f.state.committed, false);
  assert.equal(f.state.rolledBack, true);
  assert.equal(f.calls.length, 2);
});

test("authority classification rejects missing kind", async () => {
  const previous = { ...active };
  delete previous.authorityKind;

  const f = fixture({
    previous: [previous]
  });

  await assert.rejects(
    f.run({
      ...input,
      action: "suspend",
      durationHours: undefined
    }),
    /INVALID_AUTHORITY_KIND/
  );

  assert.equal(f.state.committed, false);
  assert.equal(f.state.rolledBack, true);
  assert.equal(f.calls.length, 2);
});

test("campaign authority cannot enter legacy mutation path", async () => {
  const f = fixture({
    previous: [{
      ...active,
      authorityKind: "campaign"
    }]
  });

  await assert.rejects(
    f.run({
      ...input,
      action: "suspend",
      durationHours: undefined
    }),
    /CAMPAIGN_EXECUTION_NOT_READY/
  );

  assert.equal(f.state.committed, false);
  assert.equal(f.state.rolledBack, true);
  assert.equal(f.calls.length, 2);
});

test("legacy grant explicitly persists authority classification", async () => {
  const f = fixture();

  const result = await f.run(input);

  assert.equal(result.ok, true);
  assert.equal(f.state.committed, true);
  assert.match(f.calls[2].text, /authorityKind/);
  assert.ok(
    f.calls[2].values.includes("legacy"),
    "Legacy authority classification must be bound."
  );

  assert.ok(
    !f.calls[2].values.includes("campaign"),
    "Legacy grants cannot persist campaign classification."
  );
  assert.match(f.calls[3].text, /authorityKind/);
});

test("substituted campaign classification prevents legacy commit", async () => {
  const f = fixture({
    updated: [{
      ...active,
      authorityKind: "campaign",
      authorizedAfter: now,
      expiresAfter: now + 86400
    }]
  });

  await assert.rejects(
    f.run(input),
    /INVALID_AUTHORITY_KIND_READBACK/
  );

  assert.equal(f.state.committed, false);
  assert.equal(f.state.rolledBack, true);
});

test("missing classification readback prevents legacy commit", async () => {
  const updated = {
    ...active,
    authorizedAfter: now,
    expiresAfter: now + 86400
  };

  delete updated.authorityKind;

  const f = fixture({
    updated: [updated]
  });

  await assert.rejects(
    f.run(input),
    /INVALID_AUTHORITY_KIND_READBACK/
  );

  assert.equal(f.state.committed, false);
  assert.equal(f.state.rolledBack, true);
});


const enabledCampaignRequest = {
  ...input,
  requestId: "33333333-3333-4333-8333-333333333333",
  durationHours: 72,
  campaignScope: Object.freeze({
    audience: "pending_accounts",
    durationHours: 72,
    replies: true,
    notify: true
  })
};

const campaignEnabledEnv = {
  SKIPPER_CAMPAIGN_GOVERNANCE_ENABLED: "true"
};

test("campaign governance remains disabled by default", async () => {
  const f = fixture();

  await assert.rejects(
    f.runRegistered(enabledCampaignRequest),
    /CAMPAIGN_EXECUTION_NOT_READY/
  );

  assert.equal(f.calls.length, 0);
  assert.equal(f.state.committed, false);
});

test("enabled campaign grant binds registered authority", async () => {
  const f = fixture({
    env: campaignEnabledEnv
  });

  const result = await f.runRegistered(
    enabledCampaignRequest
  );

  assert.equal(result.ok, true);
  assert.equal(f.state.committed, true);

  assert.ok(f.calls.some(query =>
    /INSERT INTO skipper_campaign_authority_bindings/
      .test(query.text)
  ));

  assert.ok(f.calls.some(query =>
    /FROM skipper_campaign_scopes/
      .test(query.text)
  ));
});

test("campaign scope substitution prevents commit", async () => {
  const f = fixture({
    env: campaignEnabledEnv,
    campaignScopeOverrides: {
      notificationsEnabled: 0
    }
  });

  await assert.rejects(
    f.runRegistered(enabledCampaignRequest),
    /CAMPAIGN_SCOPE_MISMATCH/
  );

  assert.equal(f.state.committed, false);
});

test("unconfirmed campaign binding prevents commit", async () => {
  const f = fixture({
    env: campaignEnabledEnv,
    bindingRows: 0
  });

  await assert.rejects(
    f.runRegistered(enabledCampaignRequest),
    /UNCONFIRMED_CAMPAIGN_BINDING/
  );

  assert.equal(f.state.committed, false);
  assert.equal(f.state.rolledBack, true);
});


 // CAMPAIGN_LIFECYCLE_INTEGRATION_TESTS

const existingCampaignAuthority = {
  ...active,
  authorityKind: "campaign"
};

const originalCampaignRequestId =
  "33333333-3333-4333-8333-333333333333";

const lifecycleCampaignRequestId =
  "44444444-4444-4444-8444-444444444444";

function campaignLifecycleRequest(action) {
  const { durationHours, ...base } = input;

  return {
    ...base,
    requestId: lifecycleCampaignRequestId,
    expectedAuthorityGeneration: previousGeneration,
    action
  };
}

for (const action of ["suspend", "resume", "revoke"]) {
  test(`enabled campaign lifecycle commits: ${action}`, async () => {
    const f = fixture({
      env: campaignEnabledEnv,
      originalCampaignRequestId,
      previous: [{
        ...existingCampaignAuthority,
        suspendedAfter:
          action === "resume" ? now - 30 : null
      }]
    });

    const result = await f.runRegistered(
      campaignLifecycleRequest(action)
    );

    assert.equal(result.ok, true);
    assert.equal(f.state.committed, true);

    const binding = f.calls.find(query =>
      /INSERT INTO skipper_campaign_authority_bindings/
        .test(query.text)
    );

    assert.ok(binding);
    assert.equal(
      binding.values[0],
      replacementGeneration
    );
    assert.equal(
      binding.values[1],
      originalCampaignRequestId
    );

    assert.notEqual(
      binding.values[1],
      lifecycleCampaignRequestId
    );
  });

  test(`disabled campaign lifecycle safely handles: ${action}`, async () => {
    const f = fixture({
      originalCampaignRequestId,
      previous: [{
        ...existingCampaignAuthority,
        suspendedAfter:
          action === "resume" ? now - 30 : null
      }]
    });

    if (action === "resume") {
      await assert.rejects(
        f.runRegistered(
          campaignLifecycleRequest(action)
        ),
        /CAMPAIGN_EXECUTION_NOT_READY/
      );

      assert.equal(f.state.committed, false);
    } else {
      const result = await f.runRegistered(
        campaignLifecycleRequest(action)
      );

      assert.equal(result.ok, true);
      assert.equal(f.state.committed, true);

      const binding = f.calls.find(query =>
        /INSERT INTO skipper_campaign_authority_bindings/
          .test(query.text)
      );

      assert.ok(binding);
      assert.equal(
        binding.values[1],
        originalCampaignRequestId
      );
    }
  });

  test(`legacy caller cannot modify enabled campaign: ${action}`, async () => {
    const f = fixture({
      env: campaignEnabledEnv,
      previous: [{
        ...existingCampaignAuthority,
        suspendedAfter:
          action === "resume" ? now - 30 : null
      }]
    });

    await assert.rejects(
      f.runRaw(
        campaignLifecycleRequest(action)
      ),
      /CAMPAIGN_EXECUTION_NOT_READY/
    );

    assert.equal(f.state.committed, false);
  });
}

test("missing campaign continuity prevents lifecycle commit", async () => {
  const f = fixture({
    env: campaignEnabledEnv,
    previous: [existingCampaignAuthority],
    continuityRows: []
  });

  await assert.rejects(
    f.runRegistered(
      campaignLifecycleRequest("suspend")
    ),
    /CAMPAIGN_CONTINUITY_UNAVAILABLE/
  );

  assert.equal(f.state.committed, false);
  assert.equal(f.state.rolledBack, true);
});

test("substituted campaign binding prevents commit", async () => {
  const f = fixture({
    env: campaignEnabledEnv,
    bindingReadback: [{
      authorityGeneration: replacementGeneration,
      requestId: lifecycleCampaignRequestId
    }]
  });

  await assert.rejects(
    f.runRegistered(enabledCampaignRequest),
    /CAMPAIGN_BINDING_MISMATCH/
  );

  assert.equal(f.state.committed, false);
  assert.equal(f.state.rolledBack, true);
});

test("campaign governance rejects pre-cancelled authorization", async () => {
  const controller = new AbortController();
  controller.abort();

  const f = fixture({
    env: campaignEnabledEnv
  });

  await assert.rejects(
    f.runRegistered(
      enabledCampaignRequest,
      controller.signal
    )
  );

  assert.equal(f.calls.length, 0);
  assert.equal(f.state.committed, false);
});


// CAMPAIGN_FLAG_CHANGE_TESTS

for (const stage of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
  test(`campaign flag disabled at stage ${stage} prevents grant commit`, async () => {
    const f = fixture({
      env: campaignEnabledEnv,
      disableCampaignAt: stage
    });

    await assert.rejects(
      f.runRegistered(enabledCampaignRequest),
      /CAMPAIGN_EXECUTION_NOT_READY|CAMPAIGN_GOVERNANCE_NOT_AVAILABLE/
    );

    assert.equal(f.state.committed, false);
    assert.equal(f.state.rolledBack, true);
  });
}

for (const value of ["false", "TRUE", "1", ""]) {
  test(`campaign governance requires exact true: ${JSON.stringify(value)}`, async () => {
    const f = fixture({
      env: {
        SKIPPER_CAMPAIGN_GOVERNANCE_ENABLED: value
      }
    });

    await assert.rejects(
      f.runRegistered(enabledCampaignRequest),
      /CAMPAIGN_EXECUTION_NOT_READY/
    );

    assert.equal(f.calls.length, 0);
    assert.equal(f.state.committed, false);
  });
}


// Emergency suspension and revocation remain available
// when the campaign activation flag changes during execution.

for (const action of ["suspend", "revoke"]) {
  test(`campaign emergency ${action} survives flag disable`, async () => {
    const f = fixture({
      env: campaignEnabledEnv,
      disableCampaignAt: 3,
      originalCampaignRequestId,
      previous: [existingCampaignAuthority]
    });

    const result = await f.runRegistered(
      campaignLifecycleRequest(action)
    );

    assert.equal(result.ok, true);
    assert.equal(f.state.committed, true);
  });
}

// CAMPAIGN_QUEUE_ACTIVATION_TESTS

function queueReceipt(requestId, authorityGeneration, count = 12) {
  return Object.freeze({
    requestId,
    authorityGeneration,
    recipientCount: count,
    preparedCount: count
  });
}

function assertQueueRollback(f) {
  assert.equal(f.state.committed, false);
  assert.equal(f.state.rolledBack, true);

  assert.equal(
    f.calls.some(query =>
      /INSERT INTO executive_agent_audit_logs/.test(query.text)
    ),
    false
  );
}

for (const count of [0, 12]) {
  test(`campaign prepares ${count} recipients before commit`, async () => {
    let invocations = 0;

    const f = fixture({
      env: campaignEnabledEnv,

      async prepareCampaignQueue(tx, requestId, generation) {
        invocations++;

        assert.equal(typeof tx.execute, "function");
        assert.equal(requestId, enabledCampaignRequest.requestId);
        assert.equal(generation, replacementGeneration);
        assert.equal(f.state.committed, false);

        assert.ok(f.calls.some(query =>
          /INSERT INTO skipper_campaign_authority_bindings/
            .test(query.text)
        ));

        assert.equal(
          f.calls.some(query =>
            /INSERT INTO executive_agent_audit_logs/.test(query.text)
          ),
          false
        );

        return queueReceipt(requestId, generation, count);
      }
    });

    const result = await f.runRegistered(enabledCampaignRequest);

    assert.equal(result.ok, true);
    assert.equal(invocations, 1);
    assert.equal(f.state.committed, true);

    assert.ok(f.calls.some(query =>
      /INSERT INTO executive_agent_audit_logs/.test(query.text)
    ));
  });
}

test("campaign queue preparation failure rolls back authorization", async () => {
  let invocations = 0;

  const f = fixture({
    env: campaignEnabledEnv,

    async prepareCampaignQueue() {
      invocations++;
      throw new Error("TEST_CAMPAIGN_QUEUE_FAILURE");
    }
  });

  await assert.rejects(
    f.runRegistered(enabledCampaignRequest)
  );

  assert.equal(invocations, 1);
  assertQueueRollback(f);
});

const invalidQueueReceipts = [
  ["missing receipt", () => null],
  ["undefined receipt", () => undefined],
  ["incorrect request", r => ({
    ...r,
    requestId: "wrong"
  })],
  ["incorrect generation", r => ({
    ...r,
    authorityGeneration: "wrong"
  })],
  ["negative count", r => ({
    ...r,
    recipientCount: -1,
    preparedCount: -1
  })],
  ["fractional count", r => ({
    ...r,
    recipientCount: 1.5,
    preparedCount: 1.5
  })],
  ["nonfinite count", r => ({
    ...r,
    recipientCount: Infinity,
    preparedCount: Infinity
  })],
  ["unsafe integer count", r => ({
    ...r,
    recipientCount: Number.MAX_SAFE_INTEGER + 1,
    preparedCount: Number.MAX_SAFE_INTEGER + 1
  })],
  ["string recipient count", r => ({
    ...r,
    recipientCount: "12"
  })],
  ["string prepared count", r => ({
    ...r,
    preparedCount: "12"
  })],
  ["incomplete preparation", r => ({
    ...r,
    preparedCount: 11
  })],
  ["excess preparation", r => ({
    ...r,
    preparedCount: 13
  })]
];

for (const [description, alter] of invalidQueueReceipts) {
  test(`campaign rejects ${description}`, async () => {
    const f = fixture({
      env: campaignEnabledEnv,

      async prepareCampaignQueue(tx, requestId, generation) {
        return alter(queueReceipt(requestId, generation));
      }
    });

    await assert.rejects(
      f.runRegistered(enabledCampaignRequest),
      /CAMPAIGN_QUEUE_PREPARATION_UNCONFIRMED/
    );

    assertQueueRollback(f);
  });
}

test("disabled campaign never prepares recipient queue", async () => {
  let invocations = 0;

  const f = fixture({
    async prepareCampaignQueue() {
      invocations++;
      throw new Error("Unexpected queue preparation.");
    }
  });

  await assert.rejects(
    f.runRegistered(enabledCampaignRequest),
    /CAMPAIGN_EXECUTION_NOT_READY/
  );

  assert.equal(invocations, 0);
  assert.equal(f.state.committed, false);
});

test("legacy registered grant never prepares campaign queue", async () => {
  let invocations = 0;

  const f = fixture({
    async prepareCampaignQueue() {
      invocations++;
      throw new Error("Unexpected queue preparation.");
    }
  });

  const legacyRequest = {
    ...input,
    requestId: enabledCampaignRequest.requestId
  };

  const result = await f.runRegistered(legacyRequest);

  assert.equal(result.ok, true);
  assert.equal(invocations, 0);
  assert.equal(f.state.committed, true);
});

test("cancellation during queue preparation prevents commit", async () => {
  const controller = new AbortController();

  let cancellationObserved = false;

  const f = fixture({
    env: campaignEnabledEnv,

    async prepareCampaignQueue(tx, requestId, generation, signal) {
      controller.abort();

      cancellationObserved = signal?.aborted === true;

      return queueReceipt(requestId, generation);
    }
  });

  await assert.rejects(
    f.runRegistered(
      enabledCampaignRequest,
      controller.signal
    )
  );

  assert.equal(cancellationObserved, true);
  assertQueueRollback(f);
});

const v3CampaignRequest = {
  ...enabledCampaignRequest,
  campaignScope: { ...enabledCampaignRequest.campaignScope, specialistConsultation: true }
};
const v3CampaignEnv = {
  ...campaignEnabledEnv,
  SKIPPER_CAMPAIGN_SPECIALIST_GOVERNANCE_ENABLED: "true"
};

test("V3 campaign requires independently enabled specialist governance", async () => {
  const f = fixture({ env: campaignEnabledEnv });
  await assert.rejects(f.runRegistered(v3CampaignRequest), /CAMPAIGN_CONSULTATION_PERSISTENCE_NOT_READY/);
  assert.equal(f.calls.length, 0);
});

test("V3 grant commits exact specialist permission and audit without transmission", async () => {
  const f = fixture({ env: v3CampaignEnv });
  const result = await f.runRegistered(v3CampaignRequest);
  assert.equal(result.ok, true);
  assert.equal(result.governanceCommitted, true);
  assert.equal(f.state.committed, true);
  const audit = f.calls.find(query => /INSERT INTO executive_agent_audit_logs/.test(query.text));
  const json = audit.values.map(value => {
    try { return JSON.parse(value); } catch { return null; }
  }).find(value => value?.campaignScope);
  assert.equal(json.campaignScope.specialistConsultation, true);
  assert.ok(f.calls.some(query => /INSERT INTO skipper_campaign_authority_bindings/.test(query.text)));
});

for (const patch of [
  { fingerprintVersion: 2 }, { specialistConsultationEnabled: null },
  { specialistConsultationEnabled: 0 }, { specialistConsultationEnabled: "01" }
]) {
  test("V3 altered storage rolls back authority: " + JSON.stringify(patch), async () => {
    const f = fixture({ env: v3CampaignEnv, campaignScopeOverrides: patch });
    await assert.rejects(f.runRegistered(v3CampaignRequest), /CAMPAIGN_SCOPE_MISMATCH/);
    assert.equal(f.state.committed, false);
    assert.equal(f.state.rolledBack, true);
  });
}
