<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { page } from "$app/state";
  import {
    AVATAR_DEFINITIONS,
    getAvatarModelPath,
    type AvatarId,
  } from "@austencloud/scene-3d";
  import { AABB_CW } from "#lib/shared/combination/domain/demo-fixtures.js";
  import { createAnimationPanelState } from "#lib/shared/animation-engine/state/animation-panel-state.svelte.js";
  import { createPlaybackControllerFactory } from "#lib/shared/animation-engine/create-playback-controller-factory.js";
  import type { AnimationPlaybackController } from "#lib/shared/animation-engine/services/animation-playback-controller.js";
  import { AnimationVisibilityStateManager } from "#lib/shared/animation-engine/state/animation-visibility-state.svelte.js";
  import { setAnimationVisibilityContext } from "#lib/shared/animation-engine/state/animation-visibility-context.js";
  import { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
  import { INTAKE_MANIFEST_URL } from "../_lab-kit/local-character-candidates";
  import {
    FRAME,
    HUNT_MODES,
    MAX_STAGES,
    PRODUCTION_CHARACTER_ID,
    STRESS_POSE_IDS,
    STRESS_POSE_LABELS,
    buildHuntCandidates,
    formatSize,
    parseCandidateParam,
    parseHuntMode,
    parseStressPoseId,
    selectStageIds,
    type HuntCandidate,
    type HuntMode,
    type StressPoseId,
  } from "./avatar-hunt-data";
  import {
    BODY_BONE_TOTAL,
    EMPTY_PROBE,
    probeCandidate,
    type CandidateProbe,
  } from "./probe-candidate";
  import HuntPoseStage from "./HuntPoseStage.svelte";
  import HuntSequenceStage from "./HuntSequenceStage.svelte";

  // The fixed, verified sequence every stage plays. AABB, as on every test page: the all-A word crosses
  // the arms through each other at real staff length.
  const sequence = AABB_CW;

  const animation = createAnimationPanelState({ ephemeral: true });
  setAnimationVisibilityContext(
    new AnimationVisibilityStateManager({ ephemeral: true })
  );
  let playback = $state.raw<AnimationPlaybackController | null>(null);

  let candidates = $state<HuntCandidate[]>([]);
  let stageIds = $state<string[]>([]);
  let probes = $state<Record<string, CandidateProbe>>({});
  let handErrors = $state<
    Record<string, { left: number | null; right: number | null }>
  >({});
  let loadErrors = $state<Record<string, string>>({});
  let manifestState = $state<"loading" | "ready" | "missing">("loading");
  let mode = $state<HuntMode>("sequence");
  let pose = $state<StressPoseId>("neutral");
  let prop = $state<PropType>(PropType.FIRE_DOUBLE_STAFF);
  let halfSpeed = $state(false);
  let active = false;
  const startedProbes = new Set<string>();

  const stages = $derived(
    stageIds.flatMap((id) => {
      const candidate = candidates.find((entry) => entry.id === id);
      return candidate ? [candidate] : [];
    })
  );

  function registerCandidates(list: readonly HuntCandidate[]): void {
    for (const candidate of list) {
      if (candidate.id === PRODUCTION_CHARACTER_ID) continue;
      const existing = AVATAR_DEFINITIONS.find(({ id }) => id === candidate.id);
      if (existing) {
        existing.modelPath = candidate.modelUrl;
        continue;
      }
      AVATAR_DEFINITIONS.push({
        id: candidate.id as AvatarId,
        name: candidate.label,
        modelPath: candidate.modelUrl,
        description: candidate.note,
        icon: "fa-person",
        availability: "local-evaluation",
      });
    }
  }

  async function readManifest(): Promise<unknown> {
    try {
      const response = await fetch(INTAKE_MANIFEST_URL, { cache: "no-store" });
      if (!response.ok) return null;
      return await response.json();
    } catch {
      return null;
    }
  }

  async function loadCandidates(): Promise<void> {
    const manifest = await readManifest();
    if (!active) return;
    manifestState = manifest === null ? "missing" : "ready";
    const list = buildHuntCandidates(
      manifest,
      getAvatarModelPath(PRODUCTION_CHARACTER_ID as AvatarId)
    );
    registerCandidates(list);
    candidates = list;
    stageIds = selectStageIds(
      list,
      parseCandidateParam(page.url.searchParams.get("candidates"))
    );
  }

  // Probe each stage once, lazily; a stage's canvas mounts after its probe.
  $effect(() => {
    for (const candidate of stages) {
      if (startedProbes.has(candidate.id)) continue;
      startedProbes.add(candidate.id);
      probes[candidate.id] = { ...EMPTY_PROBE };
      void probeCandidate(candidate).then((result) => {
        if (!active) return;
        probes[candidate.id] = result;
        if (
          candidate.id === PRODUCTION_CHARACTER_ID &&
          result.status === "ready" &&
          result.url !== candidate.modelUrl
        ) {
          const definition = AVATAR_DEFINITIONS.find(
            ({ id }) => id === candidate.id
          );
          if (definition) definition.modelPath = result.url;
        }
      });
    }
  });

  function toggleStage(id: string): void {
    if (stageIds.includes(id)) {
      stageIds = stageIds.filter((entry) => entry !== id);
    } else if (stageIds.length < MAX_STAGES) {
      stageIds = [...stageIds, id];
    }
  }

  function setSpeed(half: boolean): void {
    halfSpeed = half;
    playback?.setSpeed(half ? 0.5 : 1);
  }

  function fingerText(probe: CandidateProbe): string {
    if (probe.status === "loading") return "checking";
    if (probe.status === "error") return "not loaded";
    return probe.fingerChains
      ? "30/30"
      : "incomplete (some of the 30 finger bones did not map)";
  }

  function centimeters(value: number | null | undefined): string {
    return value === null || value === undefined
      ? "-"
      : `${(value * 100).toFixed(1)} cm`;
  }

  onMount(() => {
    active = true;
    mode = parseHuntMode(page.url.searchParams.get("mode"));
    pose = parseStressPoseId(page.url.searchParams.get("pose"));
    playback = createPlaybackControllerFactory();
    playback.initialize(sequence, animation);
    animation.setShouldLoop(true);
    if (!animation.isPlaying) playback.togglePlayback();
    void loadCandidates();
    Object.assign(window, {
      __avatarHunt: () => ({
        mode,
        pose,
        stageIds,
        probes,
        handErrors,
        loadErrors,
      }),
    });
    return () => {
      active = false;
    };
  });

  onDestroy(() => {
    playback?.dispose(animation);
    animation.dispose();
  });
</script>

<svelte:head><title>Avatar hunt · Flow Arts Composer</title></svelte:head>

<main class="hunt">
  <header class="bar">
    <h1>Avatar hunt</h1>

    <div class="group" role="group" aria-label="Mode">
      {#each HUNT_MODES as option (option)}
        <button
          type="button"
          class:on={mode === option}
          aria-pressed={mode === option}
          onclick={() => (mode = option)}
        >
          {option === "sequence" ? "Sequence" : "Stress poses"}
        </button>
      {/each}
    </div>

    {#if mode === "poses"}
      <div class="group" role="group" aria-label="Stress pose">
        {#each STRESS_POSE_IDS as id (id)}
          <button
            type="button"
            class:on={pose === id}
            aria-pressed={pose === id}
            onclick={() => (pose = id)}
          >
            {STRESS_POSE_LABELS[id]}
          </button>
        {/each}
      </div>
    {:else}
      <div class="group" role="group" aria-label="Prop">
        <button
          type="button"
          class:on={prop === PropType.FIRE_DOUBLE_STAFF}
          aria-pressed={prop === PropType.FIRE_DOUBLE_STAFF}
          onclick={() => (prop = PropType.FIRE_DOUBLE_STAFF)}>Fire Staff</button
        >
        <button
          type="button"
          class:on={prop === PropType.POI}
          aria-pressed={prop === PropType.POI}
          onclick={() => (prop = PropType.POI)}>Poi</button
        >
      </div>
      <div class="group" role="group" aria-label="Playback">
        <button
          type="button"
          aria-pressed={animation.isPlaying}
          onclick={() => playback?.togglePlayback()}
        >
          {animation.isPlaying ? "Pause" : "Play"}
        </button>
        <button
          type="button"
          class:on={halfSpeed}
          aria-pressed={halfSpeed}
          onclick={() => setSpeed(!halfSpeed)}>0.5x</button
        >
      </div>
    {/if}
  </header>

  <nav class="chips" aria-label="Candidates on stage">
    {#each candidates as candidate (candidate.id)}
      <button
        type="button"
        class:on={stageIds.includes(candidate.id)}
        aria-pressed={stageIds.includes(candidate.id)}
        disabled={!stageIds.includes(candidate.id) &&
          stageIds.length >= MAX_STAGES}
        onclick={() => toggleStage(candidate.id)}>{candidate.label}</button
      >
    {/each}
    {#if manifestState === "missing"}
      <span class="note">No staged-candidate manifest found.</span>
    {/if}
  </nav>

  <section class="stages" style:--stage-count={Math.max(stages.length, 1)}>
    {#each stages as candidate (candidate.id)}
      {@const probe = probes[candidate.id] ?? EMPTY_PROBE}
      {@const loadError = loadErrors[candidate.id]}
      <article class="stage" data-candidate={candidate.id}>
        <header class="stage-head">
          <h2>{candidate.label}</h2>
          <p class="source">{candidate.source}</p>
          <dl>
            <div>
              <dt>Size</dt>
              <dd>{formatSize(candidate.bytes ?? probe.fileBytes)}</dd>
            </div>
            <div>
              <dt>Load</dt>
              <dd>
                {probe.loadMs === null ? "-" : `${probe.loadMs.toFixed(0)} ms`}
              </dd>
            </div>
            <div>
              <dt>Body bones</dt>
              <dd>
                {probe.status === "ready"
                  ? `${probe.bodyBones}/${BODY_BONE_TOTAL}`
                  : "-"}
              </dd>
            </div>
            <div>
              <dt>Fingers</dt>
              <dd class:bad={probe.status === "ready" && !probe.fingerChains}>
                {fingerText(probe)}
              </dd>
            </div>
            {#if mode === "poses" && handErrors[candidate.id]}
              <div>
                <dt>Palm error L / R</dt>
                <dd>
                  {centimeters(handErrors[candidate.id]?.left)} / {centimeters(
                    handErrors[candidate.id]?.right
                  )}
                </dd>
              </div>
            {/if}
          </dl>
          {#if candidate.license}
            <p class="license">{candidate.license}</p>
          {/if}
        </header>

        <div class="stage-body">
          {#if probe.status === "error" || loadError}
            <p class="error" role="alert">{loadError ?? probe.error}</p>
          {:else if probe.status === "loading"}
            <p class="loading" role="status">Loading…</p>
          {:else if mode === "poses"}
            <HuntPoseStage
              modelUrl={probe.url}
              {pose}
              heightMeters={FRAME.performerHeightMeters}
              onHandError={(errors) => (handErrors[candidate.id] = errors)}
              onLoadError={(message) => (loadErrors[candidate.id] = message)}
            />
          {:else}
            <HuntSequenceStage
              characterId={candidate.id}
              {sequence}
              {prop}
              currentStep={animation.currentStep}
              isPlaying={animation.isPlaying}
              bpm={animation.speed * 60}
            />
          {/if}
        </div>
      </article>
    {/each}
  </section>
</main>

<style>
  .hunt {
    position: fixed;
    inset: 0;
    top: var(--safe-top, 0px);
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 0.75rem;
    overflow: auto; /* scrolls: a lab page of up to eight bodies side by side and their measurements */
    color: #eef2f7;
    background: #0d0f13;
    font-family: var(--font-body, system-ui, sans-serif);
  }

  .bar,
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1rem;
    align-items: center;
  }

  h1 {
    margin: 0;
    font-size: var(--font-size-lg);
  }

  .group {
    display: flex;
    gap: 0.35rem;
  }

  button {
    min-height: 2.75rem;
    padding: 0.4rem 0.8rem;
    border: 1px solid rgb(255 255 255 / 18%);
    border-radius: 0.5rem;
    color: #c9d1dc;
    background: #1b2029;
    font-size: var(--font-size-sm);
    cursor: pointer;
  }

  button.on {
    border-color: #6498ff;
    color: #fff;
    background: #274a83;
  }

  button:disabled {
    opacity: 0.4;
    cursor: default;
  }

  button:focus-visible {
    outline: 3px solid #fbd38d;
    outline-offset: 2px;
  }

  .chips button {
    font-size: var(--font-size-xs);
  }

  .note {
    color: #aeb7c6;
    font-size: var(--font-size-xs);
  }

  .stages {
    display: grid;
    flex: 1 1 auto;
    grid-template-columns: repeat(var(--stage-count), minmax(0, 1fr));
    gap: 0.5rem;
    min-height: 32rem;
  }

  .stage {
    display: flex;
    flex-direction: column;
    min-width: 0;
    border: 1px solid rgb(255 255 255 / 10%);
    border-radius: 0.5rem;
    background: #12151b;
    overflow: hidden;
  }

  .stage-head {
    padding: 0.5rem 0.65rem;
    border-bottom: 1px solid rgb(255 255 255 / 8%);
  }

  .stage-head h2 {
    margin: 0;
    font-size: var(--font-size-sm);
  }

  .source {
    margin: 0.1rem 0 0.3rem;
    color: #9ba7b7;
    font-size: var(--font-size-xs);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  dl {
    display: grid;
    gap: 0.1rem;
    margin: 0;
  }

  dl div {
    display: flex;
    justify-content: space-between;
    gap: 0.5rem;
  }

  dt,
  dd {
    margin: 0;
    font-size: var(--font-size-xs);
  }

  dt {
    color: #9ba7b7;
  }

  dd {
    font-variant-numeric: tabular-nums;
    font-weight: 650;
    text-align: right;
  }

  dd.bad,
  .error {
    color: #fecdd3;
  }

  .license {
    margin: 0.3rem 0 0;
    color: #a7f3d0;
    font-size: var(--font-size-xs);
    line-height: 1.35;
  }

  .stage-body {
    position: relative;
    flex: 1 1 auto;
    min-height: 22rem;
  }

  .loading,
  .error {
    margin: 0;
    padding: 1rem;
    font-size: var(--font-size-xs);
  }

  @media (max-width: 1024px) {
    .stages {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 600px) {
    .stages {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
