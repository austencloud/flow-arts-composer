<!-- Mounts the Create front door closed, as CreateModule does, and lets a
     test open and close it. -->
<script lang="ts">
  import type { Section } from "#lib/shared/navigation/domain/types.js";
  import CreateFrontDoor from "#lib/features/create/shared/components/CreateFrontDoor.svelte";

  let {
    methods,
    lastUsedMode: firstLastUsedMode = null,
    onSelect,
  }: {
    methods: Section[];
    lastUsedMode?: string | null;
    onSelect: (methodId: string) => void;
  } = $props();

  let active = $state(false);
  // svelte-ignore state_referenced_locally
  let lastUsedMode = $state(firstLastUsedMode);
  let enteringMethodId = $state<string | null>(null);

  export function setActive(value: boolean): void {
    active = value;
  }

  export function setLastUsed(value: string | null): void {
    lastUsedMode = value;
  }

  export function setEntering(value: string | null): void {
    enteringMethodId = value;
  }
</script>

<CreateFrontDoor
  {methods}
  {active}
  source="direct"
  {lastUsedMode}
  {enteringMethodId}
  {onSelect}
/>
