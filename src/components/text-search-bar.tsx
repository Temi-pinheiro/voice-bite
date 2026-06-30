import { useState } from "react";
import { ArrowUp, Search } from "lucide-react";
import { cn } from "@/lib/utils";

interface TextSearchBarProps {
  onSubmit: (text: string) => void;
  placeholder?: string;
  className?: string;
}

export function TextSearchBar({ onSubmit, placeholder, className }: TextSearchBarProps) {
  const [value, setValue] = useState("");

  const submit = () => {
    const t = value.trim();
    if (!t) return;
    onSubmit(t);
    setValue("");
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className={cn(
        "flex items-center gap-2 rounded-full border border-border bg-card px-4 py-2 shadow-sm focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/15",
        className,
      )}
    >
      <Search className="h-5 w-5 shrink-0 text-muted-foreground" />
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder ?? "Type what you're craving…"}
        className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        enterKeyHint="search"
      />
      <button
        type="submit"
        disabled={!value.trim()}
        aria-label="Search"
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-opacity disabled:opacity-40"
      >
        <ArrowUp className="h-4 w-4" />
      </button>
    </form>
  );
}
