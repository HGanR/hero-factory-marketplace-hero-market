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
