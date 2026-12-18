import { useState } from 'react';
import { OutfitsScreen } from '../features/outfits/OutfitsScreen';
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
      </AppShell>
      <UpdatePrompt />
    </>
  );
}
