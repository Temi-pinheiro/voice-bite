interface ExampleChipsProps {
  onPick: (text: string) => void;
  disabled?: boolean;
}

const EXAMPLES = [
  "Spicy fried chicken under Rp50k",
  "Korean fried chicken",
  "Cheapest pizza",
  "Something vegetarian",
  "Ramen, fastest",
  "Bubble tea",
];

export function ExampleChips({ onPick, disabled }: ExampleChipsProps) {
  return (
    <div className="flex flex-wrap justify-center gap-2">
      {EXAMPLES.map((ex) => (
        <button
          key={ex}
          type="button"
          disabled={disabled}
          onClick={() => onPick(ex)}
          className="rounded-full border border-border bg-card px-3.5 py-1.5 text-sm text-muted-foreground shadow-sm transition-colors hover:border-primary/40 hover:text-foreground disabled:opacity-50"
        >
          {ex}
        </button>
      ))}
    </div>
  );
}
