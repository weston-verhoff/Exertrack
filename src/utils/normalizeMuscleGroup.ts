/** Canonical display and storage form for an exercise's primary muscle group. */
export function normalizeMuscleGroup(value: string): string {
  const lower = value.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
  return lower.charAt(0).toLocaleUpperCase() + lower.slice(1);
}
