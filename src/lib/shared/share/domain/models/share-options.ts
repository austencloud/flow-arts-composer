/**
 * Share Options Domain Model
 *
 * Configuration options for sharing/downloading sequence images.
 * Simplified from the over-engineered export options.
 */

export interface ShareOptions {
  // === IMAGE FORMAT ===
  format: "PNG" | "JPEG" | "WebP";
  quality: number; // 0-1 for JPEG/WebP

  includeStartPlacement: boolean;
  addStepNumbers: boolean;
  addUserInfo: boolean;
  addWord: boolean;
  addDifficultyLevel: boolean;
  customName?: string; // Optional custom name for header

  stepSize: number; // Size of each beat in pixels
  margin: number; // Margin around the sequence
  backgroundColor: string;
  darkMode: boolean; // Dark mode toggle (affects grid, text colors)

  notes: string;

  showNotes?: boolean;
  customNotesText?: string;
}

// Optimized default options for modern devices and sharing
export const DEFAULT_SHARE_OPTIONS: ShareOptions = {
  // Fixed sensible defaults - no user choice needed
  format: "PNG", // Best quality for clear images
  quality: 1.0, // Maximum quality
  stepSize: 950, // Always 1:1 scale - no user choice needed
  margin: 24, // Clean spacing
  backgroundColor: "#ffffff", // Clean white background
  darkMode: false, // Light mode by default

  // User-configurable content options
  includeStartPlacement: true,
  addStepNumbers: true,
  addUserInfo: false,
  addWord: true,
  addDifficultyLevel: false,
  notes: "",

  // Footer controls
  showNotes: true,
  customNotesText: "Created using Flow Arts Composer",
};
