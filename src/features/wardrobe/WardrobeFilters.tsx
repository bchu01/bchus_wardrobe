import { useState } from 'react';
import { Button } from '../../components/Button';
import { MultiChoiceChips, toOptions } from '../../components/ChipGroup';
import { Sheet } from '../../components/Sheet';
import { colorOptions } from '../../components/colorOptions';
import { CATEGORIES, CATEGORY_LABELS, type Category, type ClothingItem } from '../../core/models/clothing';
import {
  collectFacets,
  countByCategory,
  countRefinements,
  EMPTY_FILTER,
  type WardrobeFilter,
} from '../../core/services/wardrobeFilter';
import styles from './WardrobeFilters.module.css';

interface WardrobeFiltersProps {
  items: readonly ClothingItem[];
  filter: WardrobeFilter;
  onChange: (filter: WardrobeFilter) => void;
}

/** Search field, category row and a sheet with color/season/style refinements. */
export function WardrobeFilters({ items, filter, onChange }: WardrobeFiltersProps) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const counts = countByCategory(items);
  const presentCategories = CATEGORIES.filter((c) => counts[c]);
  const refinements = countRefinements(filter);

  const setCategory = (category: Category | null) => onChange({ ...filter, category });

  return (
    <div className={styles.filters}>
      <div className={styles.searchRow}>
        <input
          type="search"
          className={styles.search}
          placeholder="Search name, color, tag…"
          aria-label="Search wardrobe"
          value={filter.query}
          onChange={(e) => onChange({ ...filter, query: e.target.value })}
          autoComplete="off"
          enterKeyHint="search"
        />
        <Button variant="secondary" onClick={() => setSheetOpen(true)} aria-label={`Filters, ${refinements} active`}>
          Filters{refinements > 0 ? ` · ${refinements}` : ''}
        </Button>
      </div>

      {presentCategories.length > 1 && (
        <div className={styles.categoryRow} role="group" aria-label="Category">
          <button
            type="button"
            className={styles.categoryChip}
            aria-pressed={filter.category === null}
            onClick={() => setCategory(null)}
          >
            All <span className={styles.count}>{items.length}</span>
          </button>
          {presentCategories.map((c) => (
            <button
              key={c}
              type="button"
              className={styles.categoryChip}
              aria-pressed={filter.category === c}
              onClick={() => setCategory(filter.category === c ? null : c)}
            >
              {CATEGORY_LABELS[c]} <span className={styles.count}>{counts[c]}</span>
            </button>
          ))}
        </div>
      )}

      {sheetOpen && (
        <FilterSheet items={items} filter={filter} onChange={onChange} onClose={() => setSheetOpen(false)} />
      )}
    </div>
  );
}

function FilterSheet({ items, filter, onChange, onClose }: WardrobeFiltersProps & { onClose: () => void }) {
  const facets = collectFacets(items);
  const hasAny = facets.colors.length + facets.seasons.length + facets.styles.length > 0;

  return (
    <Sheet
      title="Filters"
      closeLabel="Done"
      onRequestClose={onClose}
      headerAction={
        <Button
          variant="ghost"
          disabled={countRefinements(filter) === 0}
          onClick={() => onChange({ ...EMPTY_FILTER, query: filter.query, category: filter.category })}
        >
          Clear
        </Button>
      }
    >
      <div className={styles.sheetBody}>
        {!hasAny && <p className={styles.note}>Add colors, seasons or styles to your items to filter by them.</p>}
        {facets.colors.length > 0 && (
          <MultiChoiceChips
            legend="Colors"
            options={colorOptions(facets.colors)}
            value={filter.colors}
            onChange={(colors) => onChange({ ...filter, colors })}
          />
        )}
        {facets.seasons.length > 0 && (
          <MultiChoiceChips
            legend="Seasons"
            options={toOptions(facets.seasons)}
            value={filter.seasons}
            onChange={(seasons) => onChange({ ...filter, seasons })}
          />
        )}
        {facets.styles.length > 0 && (
          <MultiChoiceChips
            legend="Style"
            options={toOptions(facets.styles)}
            value={filter.styles}
            onChange={(styles) => onChange({ ...filter, styles })}
          />
        )}
      </div>
    </Sheet>
  );
}
