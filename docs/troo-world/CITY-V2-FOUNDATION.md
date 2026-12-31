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

## Named survey, separate route and camera review

The independent, administrator-only branch preview now lives at `/troo-verse`; the prior district URL redirects there. This route redirects away in production and on other branches. The World Manager has a browser-only preview selector for TROO Town or TROO-VERSE, which opens the selected route. It does not activate or deactivate either public world, change the legacy route, touch shared databases, or publish a layout. Global activation still requires durable isolated catalog storage and release verification.

The existing eight buildings keep stable IDs and authoritative meter-scaled footprints. The interactive north-up survey reads exactly those footprints and shows actual visitor position, trees, parked vehicles, entrances, building names and floor counts. A directory supports editing display names, account-scoped local browser persistence, export of a survey snapshot, and validated name restoration. A name change does not replace building geometry, change coordinates, or create/modify business or agent bindings. It is applied to visual signs on the next 3D start. Backup files include the immutable footprints for reference; restoring them only restores validated display names. Local saves are not shared or production publication.

The opt-in single renderer supports first-person walking, orbit drag/zoom around the district, and a collision-constrained third-person follow camera. All camera modes share the walker position and the same scene; orbit mode pauses walking. The follow camera tracks the visitor but does not draw a substitute body: an approved rigged human model remains necessary for actual third-person avatar animation. The user may select a building and travel to its checked sidewalk arrival point once 3D is running. Closed structures remain closed. The safe map works without WebGL. Keep using that map rather than starting the 3D renderer on the computer that experienced a driver panic.

## Expansion mobility and geometry correction

The former expansion was an orbit-only model placement around Meridian, and the vehicle
road test stopped before its northern intersection. The refinish keeps the original
TROO Town and production route unchanged. The connected core and expansion asphalt
rectangles are now the shared vehicle collision network. A conservative full-footprint
coverage test checks the union of road rectangles, including intersection turns, not
just the vehicle center. Pedestrian collision uses the entire 410 × 443 m preview
area and actual placed building envelopes; the directory offers checked exterior
arrivals. Original service interiors are not migrated by this work. The existing
administrator-only route and signed-in driving restriction remain unchanged.

Six versioned static models use the original source geometry, preserving material
boundaries and simplifying by bounded geometric error rather than a fixed global
triangle count. TROO Center V6 is present for the first time. Smart Trust, AI Studios,
Sovereign ID, Seal Maker and Airport retain their source silhouettes and signage;
tower facade glazing is tinted opaque in this preview, and redundant neon glow
shells/occluded lighting detail are omitted to limit cost. Other seven prepared
placements remain as before. The original GLBs remain unchanged. The reviewed
SUV's new body shell has paired symmetric sides, rounded arches, a continuous roof
and rear hatch, with unchanged animation target nodes and matching parked LOD.
Speed, acceleration and steering constants are unchanged.

Static expansion geometry totals approximately 396,437 triangles, 251 draws and
9,173,460 bytes; the geometry cap was raised to 420,000 triangles to avoid destructive
simplification. Walking/driving culls distant expansion buildings behind distance
fog; orbit still shows all thirteen placements. Render resolution, frame-rate limit,
no shadows, opt-in WebGL, context-loss cleanup and map-only warning remain. CPU
renders of the revised SUV and four main building models and automated scene/road
tests are not a GPU compatibility guarantee. Do not start WebGL on the computer
that previously kernel-panicked. No production promotion or database writes.

## Green Terrain world editing and airport access

The original Green Terrain page now offers a TROO-VERSE editor selection on the
specific administrator-only preview branch. `/green-terrain?world=troo-verse`
opens the populated layout directly. The former World Manager redirects there
on that preview; its previous planning drafts can still be exported from
`/green-terrain/worlds?drafts=1`. No original town layout or storage APIs change.

The editor starts with 21 actual assets (eight Meridian buildings, thirteen
prepared original GLBs). Select a building on the site map or from the library,
apply X/Z placement or quarter-turn rotation, return it to the library, and
place it again. It validates real model envelopes, street/fixture clearance,
city bounds and overlapping structures. A single versioned, account-scoped
browser layout drives both the editor and `/troo-verse`: the renderer, walking
collision, directory arrivals and map use identical transforms. Core building
interiors and signs move with the model. Saved drafts export/import as JSON and
are not public or cross-device; use the same stable branch host and export a
backup before clearing storage. More GLBs require prepared, budgeted exports;
original member assignments and unported services are not copied here.

Expansion streets and sidewalks use the original Meridian asphalt and stone
textures at consistent meter-scaled UVs. The northern road network extends to a
new airport frontage at Z=-116, with connections to all outer avenues and the
central boulevard. The terminal south perimeter is reachable on foot; driving
onto the airport asset or sidewalks remains prohibited. The airside and its
static terminal are not made walk-in by this pass. Continuous drive integration
through the former dead end and airport turn, pedestrian travel from the spawn
to the terminal, rendering moved GLBs and core signage, validation and
save/reload are covered by the automated city tests. The old offline aerial is
no longer shown as a stand-in for the current saved map. WebGL remains opt-in,
with the existing warning for the machine that experienced an Intel GPU panic.

### Airport, connected streets and SUV navigation checkpoint
- Unified all playable road surfaces into one nonoverlapping, meter-scaled asphalt mesh using the Meridian texture, tint and roughness. Added a central east/west connection, airport perimeter loop, matching sidewalks, and pedestrian frontage connectors from saved building placements.
- Retained hard road-footprint, street-object and parked-car protection. Narrow turns use sharper low-speed steering. All 15 merged road axes are traversable across their full valid footprint (actual integrated vehicle steps).
- Added the supplied original luxury-helicopter GLB at the fixed airport helipad (172, -160 m). The exact uploaded model is retained; rotors animate and supplied door clip opens/closes. Signed-in preview pilot can lift with R, descend with F, move with W/S, turn with A/D, strafe with Q/E. A 60 m cruise floor clears all existing prepared roofs, with 110 m ceiling and 8 m world-edge clearance. Vertical takeoff and landing only at the marked pad; exits require landing. This is a bounded arcade flight test, not a realistic aviation simulator. Existing world editor protects the pad.
- Added SUV GPS with clickable four-item pages on the actual in-car display, previous/next controls, accessible destination selector, route line on the city map, turn guidance and distance, recalculation from current vehicle position, and safe pedestrian arrival. Routes use saved building placements and shared street centerlines; they guide manually driven vehicles, not autonomous steering. Interior access remains limited to implemented Meridian lobbies; existing legacy service interiors are not migrated.
- Same preview-only authorization, browser-local saved layouts, and production release guard. Existing social art is 1200 x 630 and linked in route metadata; public sharing awaits production activation.

### Driving and airport access audit corrections
- The TROO-VERSE-only SUV spawn now lies in a clear travel lane, while the four display/parked vehicles sit against the curbs. Rendered vehicle positions and walking/vehicle collisions use the same coordinates. The boarding shortcut chooses a near-door collision-free approach; guest driving and helicopter restrictions remain.
- Vehicle collision now uses the oriented 2.54 × 6.04 m body against the exact union of asphalt cells, street fixtures, parked cars and pedestrian safety radii. Short motion substeps retain the guard against driving on sidewalks/into buildings. Straight speed is unchanged (10 m/s); full steering decelerates toward 2.5 m/s, and two paved corner flares give the narrow cross street more clearance.
- The airport has signed, textured terminal and helipad pull-outs, terminal and control tower identification on the original airport model, and individually selectable cockpit/map GPS destinations. The helipad remains fixed and walkable from its drop-off. The terminal and tower are original static exterior geometry, not newly walk-in interiors. No user-provided GLB is replaced.
- Regression: both directions on all 15 through streets, 51 intersections, 296 legal turning approaches at two input speeds, continuous approximately 7 km drive from actual spawn, separate continuous terminal and helipad drives, stopped-vehicle exits and walking to the helicopter. Input uses binary keyboard-equivalent commands and controlled turn timing; arbitrary late steering can still contact a curb. These are engine/scene checks, not an interactive GPU compatibility guarantee. Original town, production, account permissions and deployments remain protected.

### Airport aircraft visibility and member access
- The earlier airport used the entire 294 × 70 m asset envelope as a walking
  collider. Airport walkable pavement is now distinct from the terminal, tower,
  jet bridge, truck and parked aircraft obstacle bounds. Visitors can walk around
  the buildings across the apron/runway in this static airport preview; interiors
  remain exterior-only. The road-only SUV restriction is unchanged.
- The original gate aircraft is retained. A second parked regional airliner on
  the eastern viewing apron reuses the original source airliner and landing gear
  with a uniform 0.62 transform: 24.49 m long, 21.08 m wingspan, 7.87 m high.
  It remains a static display, not a flyable aircraft. No new purchase or
  external asset. The original supplied helicopter is 11.1 m long, 9.1 m rotor
  span and 3.205 m high on the dedicated 20 m pad; no distortion or enlargement
  needed. Both aircraft have direct view controls and map landmarks. Airport
  signage and aircraft bounds follow the saved airport transform; helipad remains fixed.
- Within the exact preview branch, guests and members can walk the default
  layout (including the airport). Only the administrator sees their private
  browser draft and editor controls. Both transport boarding actions require
  an existing verified session and the current marketplace user row to be
  active AND approved, with a read-only server recheck on boarding and every
  30 seconds during operation. Missing/expired sessions, pending/suspended
  members and database failures fail closed. Vercel preview protection is
  unchanged. This single-player local simulation is not a server-authoritative
  multiplayer vehicle runtime. No production promotion or database writes.
- Tests decode actual original-derived GLBs, check size and close-view camera,
  traverse the airport continuously on foot, verify membership denial cases,
  and rerun the existing driving/flight and layout regression suites. The old
  device GPU-driver issue still requires map-only use on that device.
