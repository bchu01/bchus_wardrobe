import { swatchFor } from '../core/models/clothing';
import type { ChipOption } from './ChipGroup';

function isCssColor(value: string): boolean {
  return typeof CSS !== 'undefined' && CSS.supports('color', value);
}

/** Chip options for color names, each with a swatch dot. */
export function colorOptions(colors: readonly string[]): ChipOption<string>[] {
  return colors.map((color) => ({
    value: color,
    label: color.charAt(0).toUpperCase() + color.slice(1),
    swatch: swatchFor(color, isCssColor),
  }));
}
