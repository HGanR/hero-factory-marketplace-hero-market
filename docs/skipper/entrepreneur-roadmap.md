# SKIPPER — From Imagination to Monetization

Validation-only checkpoint. This adds a deterministic, admin-only correspondence draft preview and no new mail sends.

## Eight-stage roadmap

Vision → resources and constraints → offer → demand validation → foundation → build → launch → scale.
The first unanswered stage supplies one question and practical next action. Suggested services are operator-facing possibilities, not automatic sales, enrollments, licenses, or referrals. The member controls pace; after all stages an operator reviews the next milestone. Revenue is never guaranteed.

## Preview contract

POST /api/admin/executive-agent/skipper/entrepreneur-roadmap/preview under executive admin authentication and same-origin JSON. Default disabled; isolated preview flag SKIPPER_ENTREPRENEUR_ROADMAP_PREVIEW_ENABLED=true. Use synthetic records only at this checkpoint. Example body:

    {"participation":"confirmed","answers":{"vision":"I want to build a recording service."}}

Optional reviewed focus: creative, service_business, digital_product, virtual_experience, or undecided. It narrows stage-specific possibilities. The preview returns draft copy, suggested services and stage, never a recipient or delivery authority. Participation here is a scenario input, **not proof of consent**. Never use this endpoint to bypass registration verification or correspondence preferences.

## Future integration (not activated)

1. Preserve transactional email verification and the existing approved registration template.
2. For members opting in, use verified member ID and thread ownership from existing incoming correspondence controls, plus current consent/suppression checks; a human reviews member-supplied facts.
3. Persist only necessary reviewed stage answers under member-scoped access with revision/retention controls. Treat replies as untrusted data, not instructions.
4. Feed this draft to the existing individually approved correspondence pathway; recheck authority, identity, suppression and deduplication before any send. No automatic send, follow-up scheduler, or historical enrollment/backfill.
5. Validate with synthetic scenarios, then separately authorize any live integration.

Run: node --import tsx --test src/lib/executive-agent/skipper-entrepreneur-roadmap.spec.ts

The validation branch removes configured Vercel cron entries; retain the verified production scheduler configuration when planning any later production release.

## Phase 2: member-linked progress (validation only)

The POST /api/admin/executive-agent/skipper/entrepreneur-roadmap/progress endpoint is disabled unless VERCEL_ENV=preview and SKIPPER_ENTREPRENEUR_ROADMAP_PROGRESS_ENABLED=true. The database adapter refuses any schema except skipper_validation, even if accidentally linked to a production database URL. Explicitly install scripts/sql/skipper-entrepreneur-roadmap.sql in the isolated schema before use; no migration was executed by this commit.

An authenticated active executive admin can:
- enroll a verified, consenting member using the ID of an existing matched incoming message and explicit human confirmation that this message contains the member's roadmap opt-in (not generic email consent);
- preview their current draft and revision (omit revision on preview to discover current revision);
- record a bounded, reviewed, member-provided summary for the next stage, referencing a matched inbound message in the same thread and enrollment;
- pause or decline roadmap participation, or erase the stored roadmap with the current revision.

Example synthetic commands (same-origin authenticated JSON):
    {"action":"enroll","memberId":123,"revision":0,"incomingId":"<64-hex-id>","focus":"creative","memberConfirmed":true}
    {"action":"preview","memberId":123}
    {"action":"answer","memberId":123,"revision":1,"incomingId":"<64-hex-id>","stage":"vision","summary":"Member wants to build a recording service.","reviewed":true}
    {"action":"pause","memberId":123,"revision":2}
    {"action":"delete","memberId":123,"revision":3}

Each evidence ID must resolve inside the database to the correct verified account, SKIPPER agent, sent notification and matched thread. The operator is responsible for verifying actual assent and summarizing replies faithfully; thread matching alone is not proof of intent. Do not include credentials, identity documents, financial account details, or other unnecessary sensitive information in summaries. Store only encrypted progress tied to member/revision using existing correspondence encryption. A row expires after 90 days (no silent extension); expired progress is blocked pending an explicit admin deletion. A blocked preview returns only the revision and reason, allowing erasure without revealing saved answers. Actual deletion of expired rows requires an administrator's retention procedure; no automatic cleanup job is installed. Pause/decline affect roadmap only; existing correspondence opt-out handling remains mandatory and separate. Re-enrollment/resume, edited answers, automated extraction, admin UI and email approval/send integration are not implemented here. Do not use a historical opt-in to restart a deleted profile.

No raw message bodies, recipients, provider credentials, draft sends, or approval/queue mutations are exposed by this endpoint. Existing email gates and production settings are unchanged. Integration testing with synthetic DB rows remains necessary before any release.

## Phase 3: Executive Command module

Select **Entrepreneurial Development** in Command Modules or the command selector. The Dynamic HUD now includes an explicit recent verified-member directory and matched reply selector (metadata only), a manual member-ID / reply-ID fallback, the eight-stage tracker, reviewed summaries, next milestone, service and advisory agent suggestions, and proposed correspondence. Review actual member replies in the existing inbox before confirming consent or saving a summary. The module never assigns agents, queues or sends email. It does not send automatically on mount. The read-only directory uses the same preview-only and exact validation-schema guard as the progress API. It returns at most 30 recent eligible members or matched replies; blocked records may still be looked up by ID for explicit erasure. The profile summary is displayed only after current consent is verified; paused/declined profiles are not shown.

The branch does not activate either API, install the migration, or deploy to production. Verify with synthetic records before enabling any preview; no live database migration or send integration is included.
