/**
 * Primary app destinations. Packing lists were dropped in favour of the week planner.
 * A destination is only listed here once its feature actually works — no placeholder tabs.
 */
export const DESTINATIONS = [
  { id: 'wardrobe', label: 'Wardrobe' },
  { id: 'outfits', label: 'Outfits' },
  { id: 'plan', label: 'Plan' },
  { id: 'insights', label: 'Insights' },
] as const;

export type DestinationId = (typeof DESTINATIONS)[number]['id'];
