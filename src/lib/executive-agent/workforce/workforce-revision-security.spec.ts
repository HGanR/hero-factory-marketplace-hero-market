import assert from "node:assert/strict";
import { test } from "node:test";
import { randomBytes, randomUUID } from "node:crypto";
import { SignJWT } from "jose";

import {
  resolveWorkforceAuthConfig,
} from "./workforce-auth-config";

import {
  verifyWorkforceToken,
  WORKFORCE_TOKEN_TYPE,
} from "./workforce-auth-token";

import {
  evaluateWorkforcePrincipalBinding,
} from "./workforce-principal-binding";

const MAX_REVISION = 4294967295;

function fixture() {
  const env = {
    VERCEL_ENV: "development",
    SKIPPER_WORKFORCE_JWT_SECRET:
      randomBytes(32).toString("hex"),
  };

  const config =
    resolveWorkforceAuthConfig(env);

  const principalId = randomUUID();

  const record = {
    principalId,
    adminUserId: 1,
    environment: config.environment,
    status: "active",
    revision: 1,
  };

  async function issue(revision: unknown) {
    const now = Math.floor(Date.now() / 1000);

    return new SignJWT({
      iss: config.issuer,
      aud: config.audience,
      sub: principalId,
      jti: randomUUID(),
      iat: now,
      exp: now + 300,
      environment: config.environment,
      scope: "workforce-request",
      adminUserId: 1,
      principalRevision: revision,
    })
      .setProtectedHeader({
        alg: "HS256",
        typ: WORKFORCE_TOKEN_TYPE,
      })
      .sign(config.signingKey);
  }

  async function verify(revision: unknown) {
    return verifyWorkforceToken(
      await issue(revision),
      env
    );
  }

  return {
    env,
    record,
    issue,
    verify,
  };
}

const malformedRevisions: unknown[] = [
  undefined,
  null,
  "1",
  "",
  true,
  false,
  0,
  -1,
  1.5,
  MAX_REVISION + 1,
  Number.MAX_SAFE_INTEGER,
  [],
  {},
  [1],
  { revision: 1 },
];

for (const [index, revision] of
  malformedRevisions.entries()
) {
  test(
    `malformed signed revision denied: ${index + 1}`,
    async () => {
      const f = fixture();

      assert.deepEqual(
        await f.verify(revision),
        {
          verified: false,
          reason: "workforce-token-invalid",
        }
      );
    }
  );
}

for (const revision of [1, 2, MAX_REVISION]) {
  test(
    `valid revision boundary accepted: ${revision}`,
    async () => {
      const f = fixture();
      const identity = await f.verify(revision);

      if (!identity.verified) {
        throw new Error("Valid revision rejected.");
      }

      assert.equal(
        identity.principalRevision,
        revision
      );

      const result =
        evaluateWorkforcePrincipalBinding(
          identity,
          [{ ...f.record, revision }]
        );

      assert.equal(result.bound, true);

      if (result.bound) {
        assert.equal(result.revision, revision);
        assert.equal(
          result.operationalAuthority,
          false
        );
      }
    }
  );
}

for (const [signed, stored] of [
  [1, 2],
  [2, 1],
  [1, MAX_REVISION],
  [MAX_REVISION, 1],
  [MAX_REVISION - 1, MAX_REVISION],
]) {
  test(
    `revision mismatch denied: ${signed} vs ${stored}`,
    async () => {
      const f = fixture();

      assert.deepEqual(
        evaluateWorkforcePrincipalBinding(
          await f.verify(signed),
          [{ ...f.record, revision: stored }]
        ),
        {
          bound: false,
          reason: "principal-revision-mismatch",
        }
      );
    }
  );
}

test("suspension and reactivation invalidate old token",
  async () => {
    const f = fixture();

    const originalToken = await f.issue(1);

    const originalIdentity =
      await verifyWorkforceToken(
        originalToken,
        f.env
      );

    assert.equal(
      evaluateWorkforcePrincipalBinding(
        originalIdentity,
        [f.record]
      ).bound,
      true
    );

    assert.deepEqual(
      evaluateWorkforcePrincipalBinding(
        originalIdentity,
        [{
          ...f.record,
          status: "suspended",
          revision: 2,
        }]
      ),
      {
        bound: false,
        reason: "principal-inactive",
      }
    );

    const reactivated = {
      ...f.record,
      status: "active",
      revision: 3,
    };

    assert.deepEqual(
      evaluateWorkforcePrincipalBinding(
        originalIdentity,
        [reactivated]
      ),
      {
        bound: false,
        reason: "principal-revision-mismatch",
      }
    );

    const newIdentity = await f.verify(3);

    const newBinding =
      evaluateWorkforcePrincipalBinding(
        newIdentity,
        [reactivated]
      );

    assert.equal(newBinding.bound, true);

    if (newBinding.bound) {
      assert.equal(newBinding.revision, 3);
      assert.equal(
        newBinding.operationalAuthority,
        false
      );
    }
  }
);

test("matching revision cannot override revocation",
  async () => {
    const f = fixture();

    assert.deepEqual(
      evaluateWorkforcePrincipalBinding(
        await f.verify(3),
        [{
          ...f.record,
          status: "revoked",
          revision: 3,
        }]
      ),
      {
        bound: false,
        reason: "principal-inactive",
      }
    );
  }
);

test("matching revision cannot override suspension",
  async () => {
    const f = fixture();

    assert.deepEqual(
      evaluateWorkforcePrincipalBinding(
        await f.verify(3),
        [{
          ...f.record,
          status: "suspended",
          revision: 3,
        }]
      ),
      {
        bound: false,
        reason: "principal-inactive",
      }
    );
  }
);

test("matching revision cannot override account binding",
  async () => {
    const f = fixture();

    assert.deepEqual(
      evaluateWorkforcePrincipalBinding(
        await f.verify(1),
        [{
          ...f.record,
          adminUserId: 2,
        }]
      ),
      {
        bound: false,
        reason: "principal-account-mismatch",
      }
    );
  }
);

test("matching revision cannot override principal identity",
  async () => {
    const f = fixture();

    assert.deepEqual(
      evaluateWorkforcePrincipalBinding(
        await f.verify(1),
        [{
          ...f.record,
          principalId: randomUUID(),
        }]
      ),
      {
        bound: false,
        reason: "principal-identity-mismatch",
      }
    );
  }
);

test("revision modification invalidates token signature",
  async () => {
    const f = fixture();

    const token = await f.issue(1);

    const [header, payload, signature] =
      token.split(".");

    const decoded = JSON.parse(
      Buffer.from(payload, "base64url")
        .toString("utf8")
    );

    decoded.principalRevision = 2;

    const modified = Buffer.from(
      JSON.stringify(decoded)
    ).toString("base64url");

    const tampered =
      `${header}.${modified}.${signature}`;

    assert.deepEqual(
      await verifyWorkforceToken(
        tampered,
        f.env
      ),
      {
        verified: false,
        reason: "workforce-token-invalid",
      }
    );
  }
);
