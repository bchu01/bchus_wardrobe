import { useState } from 'react';
import { InsightsScreen } from '../features/insights/InsightsScreen';
import { OutfitsScreen } from '../features/outfits/OutfitsScreen';
import { PlanScreen } from '../features/plan/PlanScreen';
import { WardrobeScreen } from '../features/wardrobe/WardrobeScreen';
import { AppShell } from './AppShell';
import type { DestinationId } from './destinations';
import { UpdatePrompt } from './UpdatePrompt';

export function App() {
  const [destination, setDestination] = useState<DestinationId>('wardrobe');

  return (
    <>
      <AppShell current={destination} onNavigate={setDestination}>
        {destination === 'wardrobe' && <WardrobeScreen />}
        {destination === 'outfits' && <OutfitsScreen onGoToWardrobe={() => setDestination('wardrobe')} />}
        {destination === 'plan' && <PlanScreen onGoToOutfits={() => setDestination('outfits')} />}
        {destination === 'insights' && <InsightsScreen onGoToWardrobe={() => setDestination('wardrobe')} />}
      </AppShell>
      <UpdatePrompt />
    </>
  );
}
