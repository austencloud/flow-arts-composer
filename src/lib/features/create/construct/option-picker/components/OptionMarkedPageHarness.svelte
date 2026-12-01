<!-- Stands in for the step list: a row of plain tiles, with the page of marked
     steps over it, as the LOOP tab uses it. -->
<script lang="ts">
  import type { PictographData } from "#lib/shared/pictograph/shared/domain/models/pictograph-data.js";
  import OptionMarkedPage from "./OptionMarkedPage.svelte";

  const {
    steps,
    markedIds,
    asked = false,
    titled = true,
    onSelect = () => {},
    onShowAll = () => {},
  }: {
    steps: PictographData[];
    markedIds: string[];
    asked?: boolean;
    titled?: boolean;
    onSelect?: (option: PictographData) => void;
    onShowAll?: () => void;
  } = $props();

  let list = $state<HTMLElement | null>(null);
  let cover = $state<"none" | "over" | "returning">("none");

  const marked = $derived(steps.filter((step) => markedIds.includes(step.id)));
  const marks = {
    mark: { icon: "fas fa-check", color: "#000", on: "#fff", label: "Closes" },
    get onlyMarked() {
      return asked;
    },
    title: (count: number) => (titled ? `${count} close it` : null),
    showAll: { label: "Show all steps", press: () => onShowAll() },
    isMarked: (step: PictographData) => markedIds.includes(step.id),
    onListed: () => {},
  };
</script>

<div class="stage" data-cover={cover}>
  <div class="list" inert={cover === "over"} bind:this={list}>
    {#each steps as step (step.id)}
      <div class="tile" data-option-key={step.id}></div>
    {/each}
  </div>
  <OptionMarkedPage
    {marks}
    {marked}
    {list}
    bind:cover
    compact={false}
    currentSequence={[]}
    {onSelect}
  />
</div>

<style>
  .stage {
    position: relative;
    width: 600px;
    height: 500px;
    color: #ffffff;
    background: #111827;
  }

  .list {
    position: absolute;
    inset: 0;
    display: flex;
    gap: 10px;
    overflow: hidden;
  }

  .tile {
    flex: none;
    width: 60px;
    height: 60px;
  }
</style>
