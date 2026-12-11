# Agent character validation
Use Node 20 and a dedicated test database and private Blob store. Never enable the feature against production data for testing.
Run `node --import tsx --test src/lib/agents/character-glb.spec.ts` and `npm run typecheck:tsc` before preview deployment.
Apply drizzle/agent-character-staged.sql only to the isolated database after confirming migration tooling does not automatically apply staged SQL to production.
Set AGENT_CHARACTER_UPLOAD_ENABLED=true only in the isolated environment.
## Acceptance matrix
- Disabled flag: all storage endpoints return 503.
- Anonymous and second-member sessions: cannot obtain upload scope, authorize upload, finalize or restore another member's model.
- Owner: upload a self-contained animated Blender GLB, finalize, reload, restore; compare SHA-256 and byte length to original.
- Reject cross-agent paths, malformed GLB, external resources and invalid animation indices.
- Test near 50 MiB; verify platform response limits and memory usage.
- Verify existing 2D avatar, voice, knowledge and building binding behavior.
- Verify default animation selection survives reload (currently not wired in client).
- Verify failed finalization and replacement cleanup; no public URLs or storage credentials exposed.
Record actual HTTP statuses, build output and browser results. Do not promote until all gates pass.
