/**
 * SequenceViewer Domain Types
 *
 * Types for the unified SequenceViewer component that works in both
 * Create (preview mode) and Browse (full mode) contexts.
 */

import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";

/**
 * Viewer mode determines which features are available
 */
export type ViewerMode = "preview" | "full";

/**
 * Media type tabs available in the viewer
 */
export type MediaType = "image" | "animation" | "video";

/**
 * Animation controls configuration
 */
export type ControlsLevel = "minimal" | "standard" | "full";


export interface ExportProgress {
	stage: "capturing" | "encoding" | "complete" | "error";
	progress: number;
	currentFrame?: number;
	totalFrames?: number;
}


/**
 * Creator information for full mode
 */
export interface CreatorInfo {
	id: string;
	displayName: string;
	avatarUrl?: string;
}

/**
 * Media format for export
 */
export type MediaFormat = "animation" | "static" | "performance";

export interface ExportSettings {
	format: MediaFormat;
	animationSettings?: {
		fps: number;
		loopCount: number;
		showOverlays: boolean;
	};
	staticSettings?: {
		width: number;
		height: number;
		quality: number;
		background: "transparent" | "white" | "black";
	};
}
