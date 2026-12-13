<!--
  GuestNoteCard.svelte

  The one-time note for a guest who comes back on a later day: one plain
  line saying their work lives on this device only, and one button to make
  a free account. The close button is the "not now". Same spot and look as
  the install card (BottomNoteCard, in its plain one-button form), never
  blocking, gone for good after the close button or Escape. Either of those,
  and Create account, also start the app's one-day "not now".

  Austen picked this form (A, small and plain) on 2026-12-12; it replaced
  the signed note with his photo from 2026-11-14.

  guestNote (guest-note-state.svelte.ts) owns when it shows and the events.
-->
<script lang="ts">
  import BottomNoteCard from "#lib/shared/components/BottomNoteCard.svelte";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { onMount } from "svelte";
  import { guestNote } from "./guest-note-state.svelte";

  const heading = $derived(t("guest_note_heading"));
  const line = $derived(t("guest_note_line"));

  // Counts today as a visit day once the page is up.
  onMount(() => guestNote.init());
</script>

<BottomNoteCard
  open={guestNote.open}
  class="guest-note"
  titleId="guest-note-title"
  title={heading}
  announce={`${heading}. ${line}`}
  closeLabel={t("action_close")}
  onClose={() => guestNote.close("close")}
  onEscape={() => guestNote.close("escape")}
  primaryLabel={t("auth_nudge_create_account")}
  onPrimary={() => guestNote.makeAccount()}
>
  <p class="card-text">{line}</p>
</BottomNoteCard>
