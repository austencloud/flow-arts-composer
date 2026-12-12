/** Props a plain `.test.ts` file can change after `mount`. */
export function reactiveProps<T extends Record<string, unknown>>(
  initial: T
): T {
  const props = $state(initial);
  return props;
}
