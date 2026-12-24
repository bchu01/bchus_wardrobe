import styles from './ChipGroup.module.css';

export interface ChipOption<T extends string> {
  value: T;
  label: string;
  /** Optional CSS color shown as a dot before the label (e.g. for color chips). */
  swatch?: string | null;
}

interface ChipFieldsetProps<T extends string> {
  legend: string;
  options: readonly ChipOption<T>[];
  isSelected: (value: T) => boolean;
  onToggle: (value: T) => void;
}

function ChipFieldset<T extends string>({ legend, options, isSelected, onToggle }: ChipFieldsetProps<T>) {
  return (
    <fieldset className={styles.group}>
      <legend className={styles.legend}>{legend}</legend>
      <div className={styles.chips}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            className={styles.chip}
            aria-pressed={isSelected(option.value)}
            onClick={() => onToggle(option.value)}
          >
            {option.swatch !== undefined && (
              <span
                className={styles.swatch}
                style={option.swatch ? { background: option.swatch } : undefined}
                data-unknown={option.swatch ? undefined : 'true'}
                aria-hidden="true"
              />
            )}
            {option.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

interface SingleChoiceProps<T extends string> {
  legend: string;
  options: readonly ChipOption<T>[];
  value: T | null;
  onChange: (value: T | null) => void;
  /** When true, tapping the selected chip clears the selection. */
  allowNone?: boolean;
}

/** Touch-friendly toggle chips for picking one value. */
export function SingleChoiceChips<T extends string>({ legend, options, value, onChange, allowNone }: SingleChoiceProps<T>) {
  return (
    <ChipFieldset
      legend={legend}
      options={options}
      isSelected={(v) => v === value}
      onToggle={(v) => {
        if (v !== value) onChange(v);
        else if (allowNone) onChange(null);
      }}
    />
  );
}

interface MultiChoiceProps<T extends string> {
  legend: string;
  options: readonly ChipOption<T>[];
  value: readonly T[];
  onChange: (value: T[]) => void;
}

/** Touch-friendly toggle chips for picking any number of values. */
export function MultiChoiceChips<T extends string>({ legend, options, value, onChange }: MultiChoiceProps<T>) {
  return (
    <ChipFieldset
      legend={legend}
      options={options}
      isSelected={(v) => value.includes(v)}
      onToggle={(v) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v])}
    />
  );
}

export function toOptions<T extends string>(values: readonly T[], labels?: Record<T, string>): ChipOption<T>[] {
  return values.map((value) => ({ value, label: labels?.[value] ?? value.charAt(0).toUpperCase() + value.slice(1) }));
}
