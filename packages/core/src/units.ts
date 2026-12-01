/**
 * Canonical coordinates are table-plane millimetres (see CLAUDE.md).
 * These helpers convert to and from the inch-based units D&D players think in.
 */
export const MM_PER_INCH = 25.4;

export function inchesToMm(inches: number): number {
  return inches * MM_PER_INCH;
}

export function mmToInches(mm: number): number {
  return mm / MM_PER_INCH;
}
