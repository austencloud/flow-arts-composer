<script lang="ts">
  import GuideSection from "../../_components/GuideSection.svelte";
  import GuideDiagram from "../../_components/GuideDiagram.svelte";
</script>

<GuideSection id="acac-bcbc" title="ACAC / BCBC">
  <p>
    When combining a hybrid like C with a non-hybrid like A or B, a prop-reversal is necessary.
    Take the word ACAC. In this variation, the left hand does a reversal on every step.
    Give it a try.
  </p>
  <GuideDiagram
    src="/guide/level-1/images/abc-examples/AC_prop_rev.png"
    alt="ACAC with prop-reversals"
    caption="ACAC with prop-reversals"
  />

  <p>
    It would be impossible to execute ACAC without using a prop-reversal. The previous example shows
    the hands moving in a continuous path. The next example breaks it with a full-reversal in the middle. In this example, the reversals alternate between left (R) and right
    (R). This example uses every type of reversal: hand, prop, and full. Challenge yourself to
    identify where each one occurs.
  </p>
  <GuideDiagram
    src="/guide/level-1/images/abc-examples/AC_triple_rev.png"
    alt="ACAC with alternating reversals including hand, prop, and full"
    caption="ACAC with hand, prop, and full reversals"
  />

  <p>
    Prop-reversals are also required with BCBC, as shown in this example. Here, the right hand is
    prop-reversing after every step. Eventually, it returns to home.
  </p>
  <GuideDiagram
    src="/guide/level-1/images/abc-examples/BC.png"
    alt="BCBC with prop-reversals"
    caption="BCBC with prop-reversals"
  />
</GuideSection>
