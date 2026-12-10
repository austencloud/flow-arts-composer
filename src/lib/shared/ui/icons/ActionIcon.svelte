<!--
  An icon by what it does: <ActionIcon name="back" />. The picture comes
  from action-icons.ts, and back, forward, undo, redo and leave-the-app turn
  around in a right-to-left language. Decoration by default; give it a label
  when the icon is the only thing naming the button.
-->
<script lang="ts">
  import { actionIconClass, type ActionIconName } from "./action-icons";

  let {
    name,
    label,
    class: extraClass = "",
  }: {
    name: ActionIconName;
    /** Read aloud when the icon stands alone. */
    label?: string;
    class?: string;
  } = $props();
</script>

<i
  class="{actionIconClass(name)} {extraClass}"
  role={label ? "img" : undefined}
  aria-label={label || undefined}
  aria-hidden={label ? undefined : "true"}
></i>
