/**
 * Primary app destinations. Planned: wardrobe, outfits, packing, insights.
 * A destination is only listed here once its feature actually works — no placeholder tabs.
 */
export const DESTINATIONS = [
  { id: 'wardrobe', label: 'Wardrobe' },
  { id: 'outfits', label: 'Outfits' },
  { id: 'insights', label: 'Insights' },
] as const;

export type DestinationId = (typeof DESTINATIONS)[number]['id'];
