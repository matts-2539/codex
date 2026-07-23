export interface CategoryChip {
  key: string;
  label: string;
}

export function CategoryFilterChips({
  chips,
  selectedKey,
  allLabel,
  onChange,
}: {
  chips: CategoryChip[];
  selectedKey: string;
  allLabel: string;
  onChange: (key: string) => void;
}) {
  return (
    <div className="category-chip-row" aria-label="Album category filters">
      <button className={!selectedKey ? "active" : ""} type="button" onClick={() => onChange("")}>
        {allLabel}
      </button>
      {chips.map((chip) => (
        <button
          className={selectedKey === chip.key ? "active" : ""}
          type="button"
          key={chip.key}
          onClick={() => onChange(chip.key)}
        >
          {chip.label}
        </button>
      ))}
    </div>
  );
}
