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
