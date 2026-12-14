# Ocean reef: sources

`ocean-reef-rim.glb`, `ocean-reef-near.glb` and `ocean-reef-far.glb` are built
by `scripts/build-ocean-reef.py` (Blender, headless) and packed by
`scripts/optimize-ocean-reef-glb.mjs`, which splits the near set into the rim
file (the sand and the plaza's broken stone) and the rest. Every piece in them
comes from one of
the sources below. Unoptimised copies for the Unreal twin are kept outside the
repository in `E:/tka-studio/build/ocean-reef/`.

## Poly Haven (CC0, no attribution required)

From polyhaven.com, already in this folder under `polyhaven/`:

- `boulder_01`: reef rock, and the surface of the rock arch
- `coast_rocks_05`: the reef wall's base and the outcrops
- `sand_rocks_small_01`: low rock patches
- `stone_01`: rubble
- The seabed sand (colour, normal, roughness), as packed in
  `ocean-environment.glb` (material `Seabed_Sand_PBR`), carried in the near
  file as `OR_Sand`

## Meshy (AI-generated on the project's Meshy account)

Generated earlier and kept in `meshy/`; no third-party rights:

- `brain_coral`, `staghorn_coral`, `table_coral`, `fan_coral`
- `photorealistic_coral_0` (branching coral), `photorealistic_coral_1` (tube coral)
- `sea_grass`
- `coral_encrusted_rock`, `underwater_rock_table`

## Sketchfab (CC Attribution 4.0: credit required)

- **Leafy Kelp** by JosephWPugsley,
  https://sketchfab.com/3d-models/animated-kelp-74c400fd4d81469199268ac27451d03f
  (the tall kelp stand; see also `kelp/CREDITS.md`)

## Already in the repository, origin not recorded

The 2026-05-29 delivery design lists these as "CC0 or AI-generated"; the
commits that added them (1703d98895, 697949d79d) do not name a source:

- `anemone.glb`, `starfish.glb`
- `structures/coral-bommie.glb`

## Made in Blender by the build script

- The two broken fluted column drums and the fallen column
- The rock arch in the reef wall
