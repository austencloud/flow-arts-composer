# Pride lakeside

The Pride (`rainbow`) environment is a lakeside festival stage at blue hour,
under six lit sails. `pride-lakeside.glb` holds what does not change with the
cast's size: the six masts with their cribs, up-light fixtures and rigging, the
six sails, the steps and the landing at the deck end of the boardwalk (lantern
posts, bunting, two benches), the reed beds, the bank and its trees and reeds,
the far tree line and three hill layers, and four templates the runtime places
(key lamp stand and head, rim post, floating lantern). Nothing is textured.

The runtime (`src/lib/shared/3d/environments/worlds/rainbow/`) lays the round
deck and the boardwalk for the cast, places the edge items, hangs the festoon
strings, lights the lamps, draws the sky and the lake, and moves everything.

To rebuild from the repository root (Blender headless only):

```powershell
& 'C:/Program Files/Blender Foundation/Blender 5.0/blender.exe' -b --factory-startup --python scripts/build-pride-lakeside.py
node scripts/optimize-pride-lakeside-glb.mjs
```

The build writes `pride-lakeside_raw.glb` (ignored) and the Blender file under
`blender/rainbow/` (ignored); the optimiser writes the shipped model. Node
extras carry each node's role: `push` nodes move straight out with the rim
along `pushX`/`pushZ`, `mast` and `sail` nodes scale with the canopy about the
stage centre, `fixed` and `far` nodes never move and stay clear of a 16 m
deck, and `template` nodes are placed by the runtime. Sails, reeds and bunting
carry a `_sway` attribute (0 where tied, 1 where free).

`spectrum-commons.glb` is the previous Rainbow venue. Nothing loads it any
more; it stays until its removal is decided.
