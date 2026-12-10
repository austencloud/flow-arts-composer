/**
 * One line that names a Generate recipe: "L1 · Diamond · 8 steps · LOOP".
 * The Setups rows show it for each saved setup, and the folded settings row
 * shows it for the recipe that made the sequence on screen. A word replaces
 * the step count, since the word sets the length.
 */
import { t } from "#lib/shared/i18n/i18n.svelte.js";
import type { UIGenerationConfig } from "../state/generate-config.svelte";

export const SUMMARY_SEPARATOR = "·";

type SummaryConfig = Pick<
  UIGenerationConfig,
  "level" | "gridMode" | "length" | "loopEnabled"
>;

export function summarizeSetup(
  config: SummaryConfig,
  word?: string | null
): string {
  const parts = [
    `L${config.level}`,
    config.gridMode === "diamond"
      ? t("generator_grid_diamond")
      : t("generator_grid_box"),
  ];
  const spelled = word?.trim();
  if (spelled) {
    parts.unshift(spelled.toUpperCase());
  } else {
    parts.push(
      t(
        config.length === 1
          ? "create_deep_step_count_one"
          : "create_deep_step_count_many",
        { count: config.length }
      )
    );
  }
  if (config.loopEnabled) parts.push("LOOP");
  // A part never breaks inside itself ("8 / steps"); a wrapped summary breaks
  // only between parts.
  return parts
    .map((part) => part.replace(/ /g, " "))
    .join(` ${SUMMARY_SEPARATOR} `);
}
