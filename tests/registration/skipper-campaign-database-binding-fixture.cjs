"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const ts = require("typescript");

const root = path.resolve(
  __dirname,
  "../../src/lib/executive-agent"
);

const compiled = new Map();

const allowed = new Set([
  "./skipper-campaign-validation-config",
  "./skipper-campaign-database-binding"
]);

module.exports = function loadCampaignDatabaseBinding(env) {
  if (!env || typeof env !== "object") {
    throw new Error("Isolated test environment required");
  }

  const modules = new Map();

  function load(name) {
    if (name === "node:crypto") return crypto;

    if (!allowed.has(name)) {
      throw new Error("Unexpected binding dependency " + name);
    }

    if (modules.has(name)) return modules.get(name);

    if (!compiled.has(name)) {
      const filename = path.join(root, name + ".ts");

      compiled.set(
        name,
        ts.transpileModule(
          fs.readFileSync(filename, "utf8"),
          {
            compilerOptions: {
              module: ts.ModuleKind.CommonJS,
              target: ts.ScriptTarget.ES2022,
              strict: true
            }
          }
        ).outputText
      );
    }

    const module = { exports: {} };

    new Function(
      "require",
      "module",
      "exports",
      "process",
      compiled.get(name)
    )(load, module, module.exports, { env });

    modules.set(name, module.exports);

    return module.exports;
  }

  return load("./skipper-campaign-database-binding");
};
