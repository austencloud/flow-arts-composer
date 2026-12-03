/**
 * The printed book's sheet order and page numbers (2026-12-01).
 *
 * The manifest (`guide-manifest.ts`) stays the single source for the website,
 * the reader and the book view. The printed book adds four kinds of sheets the
 * website does not have, all from the original book:
 *   - a chapter divider before each chapter (originals 6, 18, 30), which takes
 *     a page number but prints none, as the original's did;
 *   - Compound Words after Compound Letters (original 24);
 *   - the back cover (original 47), unnumbered, after the last page.
 *
 * Numbers count every sheet from the first divider on, so the Contents and
 * each sheet's corner number always agree.
 */
import {
  GUIDE_BODY_PAGES,
  GROUP_TITLES,
  type GuideGroup,
  type GuidePageEntry,
} from "./guide-manifest";

export type PrintSheet =
  | { kind: "divider"; group: GuideGroup; page: number }
  | { kind: "body"; entry: GuidePageEntry; page: number }
  | { kind: "compound-words"; page: number };

/** The print-only page that follows a manifest page. */
const EXTRA_AFTER: Record<string, "compound-words"> = {
  "lt1-dj-ek-fl": "compound-words",
};

export const COMPOUND_WORDS_TITLE = "Compound Words";

/** Every numbered sheet of the printed book, in order. */
export function printSheets(): PrintSheet[] {
  const out: PrintSheet[] = [];
  let page = 0;
  let group: GuideGroup | null = null;
  for (const entry of GUIDE_BODY_PAGES) {
    if (entry.group !== group) {
      group = entry.group;
      out.push({ kind: "divider", group, page: ++page });
    }
    out.push({ kind: "body", entry, page: ++page });
    if (EXTRA_AFTER[entry.id] === "compound-words") {
      out.push({ kind: "compound-words", page: ++page });
    }
  }
  return out;
}

export type TocRow = { title: string; level: 0 | 1; page: number };
export type TocGroup = { group: GuideGroup; title: string; rows: TocRow[] };

/** Contents rows for the printed book (dividers are not listed). */
export function printTocGroups(): TocGroup[] {
  const groups: TocGroup[] = [];
  for (const sheet of printSheets()) {
    if (sheet.kind === "divider") {
      groups.push({ group: sheet.group, title: GROUP_TITLES[sheet.group], rows: [] });
      continue;
    }
    const row: TocRow =
      sheet.kind === "body"
        ? { title: sheet.entry.title, level: sheet.entry.level, page: sheet.page }
        : { title: COMPOUND_WORDS_TITLE, level: 1, page: sheet.page };
    groups.at(-1)?.rows.push(row);
  }
  return groups;
}
