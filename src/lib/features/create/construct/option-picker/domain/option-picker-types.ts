import type { PictographData } from "#lib/shared/pictograph/shared/domain/models/pictograph-data.js";

// "idle" is the pre-load state: no load has been attempted yet, so an empty
// option list means "nothing fetched", NOT "nothing matches". Consumers must
// not render an empty/no-results state until a load has actually resolved.
export type OptionPickerState = "idle" | "loading" | "ready" | "error";

export type SortMethod = "type";

// Type for reversal filter
export type ReversalFilter = {
  continuous: boolean;
  "1-reversal": boolean;
  "2-reversals": boolean;
};
export type OrganizedSection = {
  title: string;
  pictographs: PictographData[];
  type: "section" | "grouped";
};
