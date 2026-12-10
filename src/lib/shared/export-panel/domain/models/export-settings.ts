/**
 * Export settings payload: the format-specific settings Create's sequence
 * drawer hands the export orchestrator.
 *
 * Domain: Export Panel - Export Types
 */

/** Settings for animation export */
export interface AnimationSettings {
  fps: number;
  loopCount: number;
  showOverlays: boolean;
  preset: string | null;
}

/** Settings for static image export */
export interface StaticSettings {
  width: number;
  height: number;
  quality: number; // 0-100
  background: "transparent" | "white" | "black";

  // Footer overrides (undefined = use persistent defaults)
  showNotes?: boolean;
  customNotesText?: string;
  // Track if user has customized settings for this export
  isUsingCustomFooter?: boolean;
}

/** Settings for performance video */
export interface PerformanceSettings {
  mode: "record" | "upload";
  cameraId: string | null;
  uploadedFile: File | null;
}

/** Export settings payload - contains format-specific settings */
export interface ExportSettings {
  format: "animation" | "static" | "performance";
  staticSettings?: StaticSettings;
  animationSettings?: AnimationSettings;
  performanceSettings?: PerformanceSettings;
}
