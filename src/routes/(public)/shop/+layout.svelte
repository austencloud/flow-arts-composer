<script lang="ts">
  // The cosmic background, SiteHeader, and cosmic theme tokens for every /shop
  // route come from the persistent MarketingChrome (root layout). This layout
  // adds the shop-scoped cart affordance (button + drawer) — deliberately NOT
  // in the app-wide nav.
  import CartButton from "#lib/features/store/components/CartButton.svelte";
  import CartDrawer from "#lib/features/store/components/CartDrawer.svelte";
  import { getShopCart } from "#lib/features/store/state/shop-cart.svelte.js";

  let { children } = $props();
  const cart = getShopCart();
  let cartOpen = $state(false);
</script>

<div class="shop-cart-affordance">
  <CartButton {cart} onOpen={() => (cartOpen = true)} />
</div>

{@render children()}

<CartDrawer {cart} open={cartOpen} onClose={() => (cartOpen = false)} />

<style>
  /* Floats over the shop content, clear of the fixed SiteHeader. Shop-scoped.
     It sits at the end of the reading line: on the right in English, on the
     left in Arabic, where the page's back pill has moved to the right and a
     right-hand bag covered its end on a phone. */
  .shop-cart-affordance {
    position: fixed;
    top: calc(64px + var(--safe-top) + 8px);
    inset-inline-end: calc(16px + env(safe-area-inset-right, 0px));
    z-index: 40;
  }

  .shop-cart-affordance:dir(rtl) {
    inset-inline-end: calc(16px + env(safe-area-inset-left, 0px));
  }
</style>
