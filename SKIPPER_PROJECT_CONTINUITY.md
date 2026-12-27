# SKIPPER project continuity — 2026-12-27

## Objective
Executive delegation to internal agents and automated outreach to eligible pending registrations, with scoped authorization, individualized responses, and executive notifications. Reuse existing workforce and correspondence infrastructure. Do not restart development when a chat changes.

## Verified baseline
- Branch: `feature/skipper-pending-campaign-activation-20261225`.
- Validated code checkpoint: b8e72194e12f8eeeae311097d52b889864d18ba9.
- User's local Node regression execution: 876 passed, 0 failed, 0 skipped; clean working tree; Vercel automatic deployment disabled.
- Neural command center branch is an ancestor (4a12a162); comparison at validated checkpoint: 116 ahead, 0 behind. No merge required.
- Existing delegation execution, delegated task coordination, recommendation engine, executive orchestrator, approval chain, commercial orchestrator, registration stage, incoming scan stage, reply scope/ownership/recipient/queue preparation/claim/candidates/mailbox modules must be reused.
- User reports TiDB migrations completed in another project thread. Do not repeat migrations; verify actual schema only if needed.

## Actual remaining integration
Commercial execution adapter currently returns zero reply results for campaign mode and defers with CAMPAIGN_CORRESPONDENCE_INTEGRATION_PENDING. Implement campaign reply execution using existing guards and lifecycle, not legacy pilot substitution. Verify committed claims, content binding, current authority, provider transmission reconciliation, notification permission and agent coordination. Audit existing workforce runtime and executive command wiring before changing them. Validate end-to-end with synthetic providers and no real email.

## Release safeguards
No production deployment, real email, scheduler activation, database mutation or removal of execution interlocks without explicit release authorization and verified readiness. Preserve current production landing page, studios and world services. Keep automatic deployment disabled. Do not store secrets in repository.

## Workflow
Use direct GitHub connector for inspection and edits on this branch. Local Mac is needed only for execution when remote testing unavailable. Existing SSH key works via ssh-add --apple-load-keychain; do not install gh or reset keys. Record exact commit and test results; distinguish implemented, tested and live. Update this document at material checkpoints.

## Verified checkpoint — 2026-12-27

- Local and remote code synchronized at `8ffa387e`; user terminal reports 978 tests passed, zero failures, cancellations or skips; clean working tree; automatic deployments disabled.
- New modules: transactional reply claim execution, authorized content recovery, guarded commercial AI drafting. Dedicated mocked integration tests: 35, 36 and 31 respectively.
- Remaining: TypeScript semantic validation, campaign-scoped conversation history, governed specialist consultation, persistent suppression, reply delivery and reconciliation, notifications, scheduler integration and isolated operational validation. Do not interpret mocked tests as live provider or TiDB validation.
- No production deployment, email transmission or database mutation authorized. Do not repeat previously completed migrations without evidence of need.


## Verified checkpoint — 2026-12-27 (current)

- User's last verified local checkpoint: `12755fef`, 1,005 passing campaign/reply/security tests (including specialist eligibility). Remote advanced through `653719ab` (scope/parser/fingerprint V3 proposal metadata and V3 persistence interlock) to `ed326d6e` (offline migration planner and command-boundary fix). Do not replay the earlier terminal steps.
- Direct GitHub edits verified against the tested source copies at `ed326d6e`. Node 24.24.0: the same 1,005-test campaign regression group passed; the existing 25 conversation-dispatch tests plus 30 new migration-plan/specialist-command tests passed. Total 1,060 distinct tests across those groups; zero failures, skips or cancellations. Strict TypeScript semantic check passed for the three edited conversation modules with TypeScript 5.9.3. These are offline/synthetic tests, not a complete app build or TiDB/provider validation.
- Critical fix: combined specialist consultation/outreach commands no longer silently become V2 outreach-only grants; recognized specialist requests are explicitly blocked/previewed pending V3 storage, unsupported agent instructions clarify, and a truncated V2 contextual plan is not persisted. Normal V2 commands retain their behavior.
- User reports prior TiDB foundation migrations completed. Cluster/account metadata shown in this conversation displays autonomous/workforce foundations in `skipper_validation` and existing Skipper tables in `hero-market`; the reported campaign-prefix searches returned no visible rows. Account visibility and exact cluster/schema definitions are not yet independently verified. Do not infer global absence or replay earlier migrations.
- Canonical eleven staged V2 SQL files are unchanged. `scripts/skipper-campaign-migration-plan.cjs`, `scripts/sql/skipper-campaign-validation-inventory.sql`, and `scripts/sql/SKIPPER_CAMPAIGN_VALIDATION_PLAN.md` consolidate offline review of ten table creations (including shared inbound ownership) and three alteration stages. No SQL/DDL has been executed, no data moved, and no migration authorized just by generating preview text. Do not run `db:migrate` or rerun a partial stage. Review final V2/V3 schema before applying to an isolated target.
- Next implementation: persist version-consistent specialist consultation scope and update all V2-only readers, journal/approval evidence, selection and recovery, with exact compatibility tests; then connect authorized specialist coordination and persistent suppression, campaign-specific reply finalization/transmission reconciliation, notifications and scheduler. The existing campaign reply adapter remains disconnected. No partial or silent authorization.
- Automatic Vercel deployment remains disabled, governance and provider interlocks remain untouched. No live deployment, no email transmission, no scheduling activation or production data change. Preserve production landing page/studios/world services. Continue work via the development branch; no user terminal needed for the above offline verification.
