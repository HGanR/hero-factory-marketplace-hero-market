# CIV-004A — Expandable waterfront property prototype
Scope: isolated validation, no production deployment, publishing, minting or DB migration.

The Civil Mode contract optionally accepts paired integer width/depth 12–60 m
per commercial building; defaults remain 24×20. Both web and desktop versions
must be upgraded together. One building produces exactly one native building.
The deterministic site planner reserves 30 usable non-overlapping envelopes
with construction margin, 29 vacant. Multiple buildings reserve 12 envelopes,
up to eight actual structures, sized using the maximum requested footprint.
A private manifest retains plots, dimensions and occupancy. Existing old
layout-v1 infrastructure remains supported as an archive; jobs are not replayed
after restart.

Natural-waterfront-v1 generates curved horizontal roads, west/east collectors,
far-bank road and pond access, sidewalks, lane markings, entrance paths, a
raised bridge with ramps, rails, fascia, foundations and accent trim, a
recessed variable-width meandering river and elliptic pond with sloping banks.
Water has an embedded locally generated normal map and PBR metallic/roughness
settings; EL Z precision pavement is applied to the road material. Trees are
procedural smooth foliage clusters rather than cubes and placed outside
reserved footprints; lamp posts carry emissive fixtures. No external assets.
The GLB has static materials only; no animated flow, true runtime lights,
sky/reflection probes, terrain relief beyond water depressions, lake/stream
presets, high-fidelity tree assets, full traffic, or browser navigation tested.
Render camera and sun/sky are preview settings, not included in the GLB.

Actual native Blender test: one 30×40 m two-floor commercial GLB, EL Z
finish, combined site 362×354 m; 30 plots (1 occupied plus 29 vacant);
8 road/collector meshes, 16 sidewalk runs, 120 marks, 2 walkways, 80
lamp fixtures, 95 trees, one bridge, river and pond, five HUD records.
Combined 3,825,168 bytes. Owner artifact retrieval succeeded. Native
build initially failed in the isolated scratch copy because the existing
material schema was omitted; restored the schema and rebuilt successfully.
14 Python tests and 9 Node contract tests passed. Full Next build,
authenticated site/desktop handshake, browser traversal and multi-building
native benchmark not yet run. This is an infrastructure geometry milestone,
not the professional metropolis aesthetic or finished world editor.
