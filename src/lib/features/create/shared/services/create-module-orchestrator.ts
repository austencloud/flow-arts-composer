/**
 * Create Module Service Implementation
 *
 * Orchestrates complex business workflows for the Create module.
 * Coordinates multiple microservices and manages cross-cutting concerns.
 *
 * This service handles the business logic that was previously scattered
 * across components, providing a clean separation of concerns.
 */

import type { PictographData } from "#lib/shared/pictograph/shared/domain/models/pictograph-data.js";
import { constructTabEventService } from "./create-module-event-handler";

export class CreateModuleOrchestrator {
  /**
   * Orchestrates the complete option selection workflow
   */
  async selectOption(option: PictographData): Promise<void> {
    try {
      // Business logic: Use the construct tab event service to handle option selection
      const eventService = constructTabEventService();
      await eventService.handleOptionSelected(option);
    } catch (error) {
      console.error(
        "❌ CreateModuleOrchestrator: Error selecting option:",
        error
      );
      throw error; // Re-throw to let caller handle UI error states
    }
  }

  /**
   * Initializes the Create module and sets up component coordination
   */
  initialize(): void {
    try {
      // Setup component coordination
      const eventService = constructTabEventService();
      eventService.setupComponentCoordination(); // Not async, no await needed
    } catch (error) {
      console.error(
        "❌ CreateModuleOrchestrator: Error initializing Create module:",
        error
      );
      throw error; // Re-throw to let caller handle UI error states
    }
  }
}
