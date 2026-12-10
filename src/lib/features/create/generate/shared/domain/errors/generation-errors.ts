/**
 * Custom Error Classes for Generation Module
 *
 * Provides structured error types for better error handling and debugging
 */

/**
 * Base class for all generation-related errors
 */
export class GenerationError extends Error {
  constructor(
    message: string,
    public readonly code?: string,
    public readonly context?: Record<string, unknown>
  ) {
    super(message);
    this.name = "GenerationError";
    // Maintains proper stack trace for where our error was thrown (only available on V8)
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, GenerationError);
    }
  }
}

/**
 * Thrown when filtering produces no valid options
 */
export class FilteringError extends GenerationError {
  constructor(
    message: string,
    public readonly filterType?: string,
    context?: Record<string, unknown>
  ) {
    super(message, "FILTERING_ERROR", { ...context, filterType });
    this.name = "FilteringError";
  }
}
