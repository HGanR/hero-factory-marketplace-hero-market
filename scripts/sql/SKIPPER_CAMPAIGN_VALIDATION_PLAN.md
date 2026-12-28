# Campaign schema validation — staged, not a release

Target: the intended isolated TiDB cluster and schema `skipper_validation`.
The branch has automatic Vercel deployments disabled. This package is offline:
it neither connects to a database nor runs DDL, DML, scheduling, or any provider.

## Why this exists

The executive reported completing earlier TiDB foundation migrations. Subsequent
metadata results displayed workforce and autonomous correspondence foundations in
`skipper_validation`, and other Skipper tables in `hero-market`. A campaign-prefix
query returned an empty result in both reported contexts. This establishes only
that the querying accounts did not see those campaign-prefix tables, not that
every cluster or account lacks them. The shared incoming-message ownership table
does not have the campaign prefix. Do not replay any earlier migration.

## One inventory, then select only missing stages

Use [skipper-campaign-validation-inventory.sql](skipper-campaign-validation-inventory.sql)
as the consolidated **read-only** metadata inventory when validation resumes.
It is generated from the pinned plan. It lists expected foundation and campaign
objects even if they are not visible; includes actual column definitions, ordered
indexes and constraint names for visible objects; and identifies the selected
database and authenticated account. It never selects participant or email data.
The foundation list is a minimum identified from the campaign and workforce code,
not proof that all runtime dependencies or privileges are ready.

With the database administrator, verify the intended cluster, schema, account
visibility and privileges. For each present object compare its actual
`SHOW CREATE TABLE` to the checked-in source, including check expressions,
nullability, lengths, defaults, collations and index order. A visible name alone
is not evidence of a compatible schema. If an object is incompatible, stop and
review a specific repair, not a destructive rebuild. If some but not all objects
of a stage exist, reconcile the partial stage explicitly. Never run a DDL stage
again simply because a later statement failed; TiDB DDL is not a single atomic
transaction across the package.

If foundations are missing, obtain the applicable canonical migrations, confirm
their shape in isolation, and do not copy production records into validation.
The campaign stages are intentionally separate from any numbered automatic
migration. Do not use `npm run db:migrate` for this package.

## Offline plan and review

```sh
node scripts/skipper-campaign-migration-plan.cjs --manifest
node scripts/skipper-campaign-migration-plan.cjs --inventory
node scripts/skipper-campaign-migration-plan.cjs --preview scope recipient-completion
```

The last command is only an example of generating review text; it does not
approve or execute SQL. Pass only stage IDs that an administrator confirmed
are completely absent and approves for the isolated schema. The program checks
every selected file against its pinned SHA-256, orders selected stages, requires
explicit stage IDs, rejects unknown or duplicate selections, and qualifies
every table target to `skipper_validation`. There is no execute switch, no
database connection, and no alternate schema switch. It removes CREATE TABLE
IF NOT EXISTS from emitted review DDL so an unexpected existing table generates
an error instead of hiding a mismatch. If a stage is partial, review individual
missing DDL against canonical sources instead. Even the qualified preview must
not be pasted into the wrong cluster or used without approval.

| Stage ID | Objects in original staged contract |
| --- | --- |
| scope | scopes, authority bindings, recipients |
| authority-classification | authorityKind column, named CHECK on autonomous authorizations |
| recipient-completion | recipient snapshots |
| queue-ownership | campaignRequestId column and campaign/status/dueAt index |
| execution-binding | campaignRunId column and campaign run/status index |
| transmission-attempt | transmission attempts |
| recovery-journal | recovery journal |
| message-ownership | shared incoming message ownership |
| incoming-correspondence | incoming correspondence |
| incoming-checkpoints | incoming scan checkpoints |
| reply-queue | reply queue |
| reply-attempt | reply-only single-use attempt journal |

The eleven original V2 staged files remain unchanged for historical comparison. The fresh-install plan now selects the separately pinned `skipper-campaign-scope-v3-fresh-staged.sql` in place of the original V2 scope source. The plan covers eleven table
creations and three alteration stages (four ALTER TABLE and two CREATE INDEX
statements). It does not install the foundations, seed any records, grant
authority, promote a preview or activate a worker.

## Specialist delegation: V2/V3 persistence

The fresh staged scope schema permits V2 with a NULL consultation field and V3
with an explicit 0 or 1. The original V2-only DDL remains unchanged for historical
comparison. The planner deliberately does **not** emit a conversion ALTER for an
existing V2 scope table: inspect its actual CHECK name and definitions and
validate a controlled additive conversion without backfilling or rewriting
historical V2 fingerprints. Do not drop or recreate a populated table.

Code now preserves the exact scope through fingerprinting, journal registration,
locked ownership, original audit and lifecycle reconciliation. V3 records require
the separately configured `SKIPPER_CAMPAIGN_SPECIALIST_GOVERNANCE_ENABLED=true`
in addition to existing live conversational and campaign governance restrictions.
That setting is **not enabled by this change**. Existing V2 fingerprints and
historical scope fields remain unchanged. Campaign SQL readers accept only
version-consistent NULL or explicit-bit fields. The incoming-scope receipt
reports a persisted specialist policy without authorizing invocation, customer
data access, decryption, notification, or transmission. The actual specialist
execution path still needs independently revalidated workforce activation and
per-campaign authorization; the campaign reply worker remains disconnected.

This code must be validated with the fresh V2/V3 schema or a verified compatible
conversion before deployment. Old V2-only schema deployments are not compatible
with the new column-dependent SQL. No DDL has been executed, no flag activated
and no production change authorized. Schema inventory and actual TiDB integration
tests remain necessary before operational release.

## Reply-only attempt journal

The separately staged `reply-attempt` table is additive and distinct from
the registration attempt journal. Do not replay the eleven earlier stages.
For a schema with the earlier stages verified, review only the missing
reply-attempt stage. It preserves one attempt per incoming message and claim,
exact mailbox and thread identity, original authority and digest evidence, and
positive provider acceptance. No plaintext message or recipient address is
duplicated into the journal. An intent or ambiguous/invalid acceptance holds
the scheduler regardless of feature flags. A sent queue entry without positive
reply-attempt evidence also holds the scheduler. Historical acceptance need not
retain current standing authorization, but send initiation still requires it.
No DDL has been executed. The runtime requires this table; verify the staged
definition and transaction behavior in isolation before deploying.

## Validation and release gates

Offline tests prove the deterministic reviewed manifest, read-only inventory,
schema-qualified preview and command no-partial-authorization behavior.
They cannot establish TiDB compatibility, effective privileges, real
transaction behavior, Gmail integration or production readiness. Preserve the
existing provider transmission and campaign governance locks, and keep
automated deployment, scheduler activation and real sending disabled until explicit
release authorization.

## Independent incoming suppression

The guarded incoming scan now also requires
`SKIPPER_CAMPAIGN_INCOMING_SUPPRESSION_ENABLED=true`; it is not enabled by
this change. The scan restricts explicit opt-out requests in each newly
persisted, ownership-verified campaign response, independently of whether
the campaign permits drafting/replies or executive notices. Authenticated
decryption confirms the stored envelope, not the sender's real-world
identity. The sender address is still unverified beyond the existing
conversation/address matching rules.

This stage uses the existing `skipper_correspondence_preferences` and
`executive_agent_audit_logs` tables, with no additional DDL. Exact preference
suppression, an immutable per-message screening marker (internal identifiers
and an encrypted-content digest, not plaintext), and the conversation
checkpoint advance must commit together. A bounded conversation is closed
when the recipient opts out; this is not a claim that every remaining
message was examined. The earlier incoming-persistence transaction is
separate; an interruption between persistence and screening retains the
durable scan hold and must not be automatically retried.

Before unattended operation, on the actual isolated TiDB target verify:
- the existing audit schema (including LONGTEXT payloads, timestamp
  precision and unique audit ID), preferences, registration attempt,
  ownership, incoming correspondence and checkpoint definitions;
- joined locking reads, the timestamp and exact digest/marker comparisons,
  the affected-row and readback checks, and the transaction's rollback on
  simulated preference, audit, checkpoint or commit failure;
- no reply permission / notification-only opt-out and bounded multi-message
  scans; continued suppression, no outbound reply, and no lost checkpoint;
- global historical screening coverage checks at incoming scan completion
  and no-active-campaign resolution, including legacy unscreened records,
  changed ciphertext or missing/changed suppression preferences. They
  must block progression, not automatically add a historical proof or
  initiate replays; review those records under separate authorization;
- query cost and lock scope of the historical coverage check on the
  isolated dataset. Do not weaken fail-closed coverage for performance.

The conservative existing text detector is not a language model or proof
of intent and may match quoted unsubscribe language. It deliberately
favors non-transmission over an unwanted message. Do not claim universal
opt-out recognition. No SQL or DDL was executed or operational flags enabled
in this development checkpoint. The previously staged reply-attempt schema
still needs actual inventory and isolated verification; do not repeat the
earlier migration stages.
