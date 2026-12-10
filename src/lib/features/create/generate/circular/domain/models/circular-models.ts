/**
 * Generate reads its LOOP models from the shared foundation file. This module
 * used to be a line-for-line copy of it, two enums of the same name that the
 * compiler treated as different types; it now points at the one source.
 */
export * from "#lib/shared/foundation/domain/models/generation/circular-models.js";
