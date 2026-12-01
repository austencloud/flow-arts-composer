<script lang="ts">
  import GuideSection from "../../_components/GuideSection.svelte";
  import GuideDiagram from "../../_components/GuideDiagram.svelte";
</script>

<GuideSection id="aabb-examples" title="Examples: AABB">
  <p>
    Practice reversals and permutations. AABB is the example for exploring different reversal placements. These start from the same alpha start position. Interpret it from the first
    motions.
  </p>

  <p>
    Here's an AABB in which both staves execute prop-reversals after steps 2 and 4, notated by an
    "R/R" in between the pictographs. This requires negative space or a body turn to execute.
  </p>
  <GuideDiagram
    src="/guide/level-1/images/abc-examples/AABB_prop_revs.png"
    alt="AABB with prop-reversals after steps 2 and 4"
    caption="AABB with prop-reversals after steps 2 and 4"
  />

  <p>
    This time the reversals go after step 1. This puts the left hand on top after step 4, so the sequence repeats again mirrored (with a reversal after step 5) to return to the original home position. This is a Mirrored LOOP.
  </p>
  <GuideDiagram
    src="/guide/level-1/images/abc-examples/AABB_mir_perm.png"
    alt="AABB Mirrored LOOP with reversals after step 1"
    caption="AABB Mirrored LOOP"
  />

  <p>Another variation of AABB×2, with reversals after steps 3 & 7.</p>
  <GuideDiagram
    src="/guide/level-1/images/abc-examples/AABB_mir_perm_2.png"
    alt="AABB×2 with reversals after steps 3 and 7"
    caption="AABB×2 with reversals after steps 3 & 7"
  />

  <p>
    As demonstrated with these examples, a reversal in different locations in the word can lead to a
    notably different outcome. The word AABB is not limited to one presentation, it is a broad
    category of sequences that includes those letters with variations on reversals and thumb
    orientation.
  </p>
</GuideSection>
