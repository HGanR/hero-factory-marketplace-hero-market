# City V2: independent worlds and realistic human avatars

Baseline: live TROO Town commit a34dc3b26025980481a16e617f44710f3bdfec3a.
This branch is a development checkpoint, not a production release.

## World manager

- Open Green Terrain → Worlds → Manage independent cities.
- New cities start with empty placements, a distinct identity and a rigged-human avatar requirement.
- Drafts and published preview snapshots are distinct. A single revision-checked catalog selects exactly one active preview. Only server-confirmed changes populate the manager.
- The original layout, existing buildings, property assignments, studio reservations, agent settings and presence are untouched.
- City V2 uses a separate additive SQL table (`scripts/sql/troo-city-catalog.sql`), with preview rows scoped to the Vercel Git branch. Apply SQL only after verifying the intended validation database. No automatic schema creation or repair.
- In preview, publish a nonempty saved layout, activate the preview, and open /troo-town. Restore the original preview to switch back. If the additive table is missing, the original preview remains accessible.
- Production activation and preview publication are intentionally prohibited; the production /troo-town route renders the original client. No public production switch until a playable new-city runtime has been independently reviewed. Deployment alone does not enable this.
- The placement map is safe by default. Optional 3D review loads only up to 12 models at a time; it is a placement proof, not a pedestrian simulator. Asset URLs are restricted to the existing catalog. No arbitrary URLs or inherited legacy placements.

## Realistic human avatar standard

No sphere heads, box bodies, circular portrait-only substitutes, or primitive fallbacks in City V2.
Use an original or appropriately licensed continuous human mesh with PBR materials, skin weights, full body skeletal rig and retargetable animation clips. Preserve source/license metadata and a visual quality approval for each asset. Facial proportions, complexion, clothing, hairstyles and accessories should be plausible and customizable, preferably with compatible morph targets and clothing meshes. Visual quality, deformation and device performance require human review; rig presence alone does not certify realism.

Minimum walking runtime: idle, walk, run, turning, and seated animations; ground contact, camera occlusion, capsule collision, floor/stair traversal, no fall-through, safe respawn. Later: dance/emotes, enter/exit vehicle, conversation poses, NPC navigation, world-scoped multiplayer identity and voice. Use device-appropriate LOD meshes; do not mount WebGL automatically on the legacy Mac GPU. No model is shipped or approved yet.

Next checkpoint: produce original/authorized city block assets and rigged human base characters; implement player controller and animation mixer before production activation. Park existing recording/NFT studios and preserve current live deployment.

## Browser-only preview bridge — 2026-12-30

The City V2 preview inherited the shared application DATABASE_URL and dedicated storage was not provisioned. The exact City V2 preview branch now uses browser-only saved planning drafts (no server city-catalog reads or writes), with validated JSON backup export/import into an empty catalog. Drafts stay on the browser origin; use the branch alias consistently, keep a backup, and avoid simultaneous editing in browsers that lack Web Locks. Shared publication and city switching remain disabled, and the preview town continues using the original route. No database migration, credentials change, or production promotion is part of this checkpoint. Dedicated persistent storage and actual playable City V2 runtime remain follow-up work.

## Troo-Verse architectural walkthrough — 2026-12-30

The exact admin-only City V2 preview now exposes a separate **Explore new district** entry at `/green-terrain/worlds/district`. Meridian Boulevard is an original architectural study, not a mutation of any saved draft or the existing TROO Town. It includes eight detailed modular storefront/building exteriors, road and sidewalks, markings, lighting, landscaping and benches, parked car studies, and one physically walk-in reception lobby (TROO Exchange). Other doors are exterior studies only. The first-person controller has swept pedestrian collision, restricted boundaries, open entry geometry, keyboard and drag-look controls, touch walking controls, reset, and exit. No placeholder human avatars are instantiated. No shared state or database writes. No production activation.

Performance approach: no auto-mount of WebGL; map remains available before launching. Explicit low-power renderer, 1x device pixel ratio with maximum 1280×720 render buffer, no shadows, no antialiasing, no imported meshes or remote textures, static material batches, rate-limited on-demand rendering (at most ~30fps during interaction), context-loss stop and cleanup. The scene-construction regression inspects actual Three scene geometry/materials with a stand-in canvas and verifies budget and disposal, not a GPU-rendered screenshot. This does not guarantee safety on a device that has previously experienced a GPU kernel panic. Use the map on that device. Human rig export, visual GPU testing, animated people, vehicles, detailed interiors, layout embedding and shared-world activation are separate milestones.

## Meridian Boulevard — material and street-level revision

Following visual rejection of the first geometric study, the district now uses eight original generated photographic material maps (512 × 512 JPEGs, approximately 526 KiB compressed in aggregate), meter-scaled material UVs, individually modeled leaf surfaces on branched trees, curved automobile lofts with wheel arches, glass cabins and detailed wheels, recessed glazing, contrasting façade systems and roof setbacks, street furnishings, a landmark tower and three walk-through ground-floor spaces (TROO Exchange, TROO Works, Oak & Ivy). Architectural geometry is original and procedural; photographic material maps are AI-generated rather than photos of real properties. Reflection maps are baked visual approximations, not dynamic screen-space reflections. Cars are static; no NPC/avatar stand-ins or animations are shipped. Upper floors remain exterior-only. Door height/clearance, walking camera and collisions use meter-scale shared layout constants.

Textures are same-origin, loaded only after opt-in and released with the scene. Static mesh batches, limited texture sizes, simple atmospheric lighting, baked ground shadows, disabled real-time shadows, bounded resolution, idle frame suppression and renderer context-loss handling remain in place. Scene construction and navigation tests assert geometry budgets, actual texture files, collision paths through each doorway, and cleanup. The district is still a reviewable intermediate asset pass, NOT the photorealistic final city; final vehicle/architecture/NPC asset quality and on-device GPU validation require subsequent work. The previous Intel GPU driver panic is still a material limitation: do not reopen WebGL on the affected machine simply because this build passes automated tests. No DB changes, production promotion, or saved-world mutation.
The first screen includes a GPU-free offline geometry render for visual review; it was rendered from the actual exported street meshes and texture maps with a CPU raytracer, not generated as a concept image. Offline lighting differs from the real-time renderer. The user still must explicitly start interactive first-person 3D on a capable device.
