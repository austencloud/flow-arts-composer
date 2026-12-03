<script lang="ts">
  /**
   * Back cover of the printed book (original page 47, restored 2026-12-01):
   * site address, one emblem, social handle, centred on white. The original's
   * flaming-staff drawing is not in the repo, so the brand emblem stands in;
   * its old TheKineticAlphabet handles are replaced by the current ones.
   */
  const SITE = "tkaflowarts.com";
  const HANDLE = "@tkaflowarts";
</script>

<div class="back">
  <p class="site" style="font-size:32px">{SITE}</p>
  <img class="emblem" src="/branding/logo.jpg" alt="" />
  <p class="handle" style="font-size:28px">{HANDLE}</p>
</div>

<style>
  .back {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.45in;
    padding-bottom: 1.2in;
    color: #1a1a1a;
  }
  .site {
    margin: 0;
    font-family: "Cormorant Garamond", Georgia, serif;
    font-style: italic;
    font-weight: 700;
    color: #2e3192;
  }
  .emblem {
    width: 2.2in;
    height: 2.2in;
    object-fit: contain;
  }
  .handle {
    margin: 0;
    font-family: "Cormorant Garamond", Georgia, serif;
  }
</style>
