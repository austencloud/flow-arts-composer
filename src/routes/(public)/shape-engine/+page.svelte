<script lang="ts">
  import { onMount } from "svelte";
  import Seo from "#lib/shared/components/Seo.svelte";
  import AuthModalHost from "#lib/shared/auth/components/AuthModalHost.svelte";
  import {
    hasSavedFirebaseUser,
    signInWhenIdle,
  } from "#lib/shared/auth/services/deferred-sign-in.js";
  import { mutateCurrentUrl } from "#lib/shared/navigation/services/url-state.js";
  import ShapeMatrixApp from "@tka/shape-engine/app/ShapeMatrixApp.svelte";
  import { createShapeEngineRecord } from "#lib/features/create/shape-engine/shape-engine-record.js";
  import type { ShapeMatrixAppSnapshot } from "@tka/shape-engine/app/state/shape-matrix-app-state.svelte.js";
  import {
    readShapeMatrixRouteState,
    writeShapeMatrixRouteState,
  } from "./_state/shape-matrix-url";
  import {
    KINETIC_SHAPE_ENGINE_DESCRIPTION,
    KINETIC_SHAPE_ENGINE_NAME,
    ORIGINAL_SHAPE_MATRIX_NAME,
    ORIGINAL_SHAPE_MATRIX_URL,
    ORIGINAL_SHAPE_MATRIX_VTG_RATIOS,
    KINETIC_SHAPE_ENGINE_LEGACY_NAME,
    SHAPE_MATRIX_EXPLORER_LEGACY_NAME,
  } from "@tka/shape-engine/app/shape-engine-identity.js";

  const TITLE = `${KINETIC_SHAPE_ENGINE_NAME} | Flow Arts Composer`;
  const DESCRIPTION = KINETIC_SHAPE_ENGINE_DESCRIPTION;
  const CANONICAL_URL = "https://tkaflowarts.com/shape-engine";
  const record = createShapeEngineRecord("standalone");
  const ROUTE_STATE_PARAMS = [
    "level",
    "turn",
    "blueTurn",
    "redTurn",
    "axis",
    "labels",
    "prop",
    "rp",
    "driver",
    "size",
    "blue",
    "red",
    "mode",
    "propMode",
    "theory",
    "ratio",
    "spin",
  ];
  const persistence = {
    restore: (): ShapeMatrixAppSnapshot | null => {
      const params = new URLSearchParams(window.location.search);
      return ROUTE_STATE_PARAMS.some((name) => params.has(name))
        ? readShapeMatrixRouteState(params.toString())
        : null;
    },
    persist: (snapshot: ShapeMatrixAppSnapshot): void => {
      mutateCurrentUrl((url) => writeShapeMatrixRouteState(url, snapshot));
    },
    // The share link is the same address the app keeps current, written for
    // the snapshot the app asks for (its notation may differ from the bar).
    link: (snapshot: ShapeMatrixAppSnapshot): string => {
      const url = new URL(window.location.href);
      writeShapeMatrixRouteState(url, snapshot);
      return url.href;
    },
  };

  // The other public pages sign a returning visitor in through their site
  // header. This page has no header, so a signed-in visitor's prop, color and
  // grip changes stayed on this device and were replaced by their account's
  // copy on their next app visit. It uses the stricter check because this page
  // creates Firebase's sign-in database for signed-out visitors too; only a
  // saved user record means someone is signed in, so signed-out visitors load
  // nothing new. It lives on the route, not in ShapeMatrixApp, because the
  // Create module's Shape Engine tab reuses that component inside the app,
  // which signs in on its own.
  onMount(() =>
    signInWhenIdle({ hasSession: hasSavedFirebaseUser, label: "ShapeEngine" })
  );
</script>

<Seo title={TITLE} description={DESCRIPTION} canonical={CANONICAL_URL} ogType="website">
  {@html `<script type="application/ld+json">
  {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    "name": "${KINETIC_SHAPE_ENGINE_NAME}",
    "alternateName": ["${KINETIC_SHAPE_ENGINE_LEGACY_NAME}", "${SHAPE_MATRIX_EXPLORER_LEGACY_NAME}"],
    "url": "${CANONICAL_URL}",
    "description": "${DESCRIPTION}",
    "applicationCategory": "EducationalApplication",
    "operatingSystem": "Web",
    "isBasedOn": {
      "@type": "CreativeWork",
      "name": "${ORIGINAL_SHAPE_MATRIX_NAME}",
      "url": "${ORIGINAL_SHAPE_MATRIX_URL}",
      "description": "A 12-by-12 matrix built from VTG ${ORIGINAL_SHAPE_MATRIX_VTG_RATIOS} driving-style ratios.",
      "creator": {
        "@type": "Person",
        "name": "Lorq Nichols",
        "alternateName": "Spin Science"
      }
    },
    "provider": {
      "@type": "Organization",
      "name": "The Kinetic Alphabet",
      "url": "https://tkaflowarts.com/"
    }
  }
  </script>`}
  {@html `<script type="application/ld+json">
  {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": [
      { "@type": "ListItem", "position": 1, "name": "Home", "item": "https://tkaflowarts.com/" },
      { "@type": "ListItem", "position": 2, "name": "${KINETIC_SHAPE_ENGINE_NAME}", "item": "${CANONICAL_URL}" }
    ]
  }
  </script>`}
</Seo>

<div class="shape-matrix-page">
  <ShapeMatrixApp {persistence} {record} />
</div>

<!--
  A guest who reaches the save limit here gets the usual sign-up window. It
  sits on the route, not in ShapeMatrixApp, because the Create module reuses
  that component inside the app, which already shows the window.
-->
<AuthModalHost />

<style>
  .shape-matrix-page {
    position: fixed;
    inset: 0;
    z-index: 2;
    padding-top: var(--safe-top);
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }
</style>
