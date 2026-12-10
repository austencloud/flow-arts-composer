/**
 * Remembers the option picker's "Continuous" switch between visits.
 */
export interface IFilterPersister {
  saveContinuousOnly(value: boolean): void;
  loadContinuousOnly(): boolean;
}

export class FilterPersister implements IFilterPersister {
  private readonly CONTINUOUS_KEY = "tka-option-picker-continuous";

  saveContinuousOnly(value: boolean): void {
    try {
      localStorage.setItem(this.CONTINUOUS_KEY, JSON.stringify(value));
    } catch (error) {
      console.warn(
        "⚠️ FilterPersister: Failed to save continuous filter:",
        error
      );
    }
  }

  loadContinuousOnly(): boolean {
    try {
      const stored = localStorage.getItem(this.CONTINUOUS_KEY);
      if (!stored) {
        return false;
      }
      return JSON.parse(stored) === true;
    } catch (error) {
      console.warn(
        "⚠️ FilterPersister: Failed to load continuous filter:",
        error
      );
      return false;
    }
  }
}
