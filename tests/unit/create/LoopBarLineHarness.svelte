<!--
  The real LOOP bar over a stand-in for the LOOP state. Only the stage moves,
  through the exported setter, so a test can change the bar's line between
  frames and catch a line while it is still fading out.
-->
<script lang="ts">
  import LoopBar from "#lib/features/create/loop/components/LoopBar.svelte";
  import { setLoopBuilderContext } from "#lib/features/create/loop/context/loop-builder-context";
  import type { LoopStepWorkshop } from "#lib/features/create/loop/services/loop-step-workshop";
  import type { LoopGoalState } from "#lib/features/create/loop/state/loop-goal-state.svelte";

  let stage = $state<"start" | "steps">("steps");

  export function setStage(next: "start" | "steps"): void {
    stage = next;
  }

  // A Rewound-first kind from a start every step closes from: once the
  // start is picked the bar says "Add steps. Any steps can run backwards."
  const loop = {
    recipe: {
      changes: ["rotated", "swapped", "rewound"],
      timing: "with",
      rewound: "first",
    },
    form: null,
    view: "tools",
    made: null,
    broken: false,
    get stage() {
      return stage;
    },
    needs: null,
    marks: false,
    closing: false,
    closers: null,
    noneClose: false,
    setAside: false,
    changeStart: () => {},
    backToMade: () => {},
    backToTools: () => {},
  };

  setLoopBuilderContext({
    state: loop as unknown as LoopGoalState,
    workshop: {} as LoopStepWorkshop,
  });
</script>

<LoopBar
  menuOpen={false}
  menuId="loop-kinds"
  quiet={false}
  onToggleMenu={() => {}}
  onReplay={() => {}}
/>
