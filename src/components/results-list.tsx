import { Sparkles } from "lucide-react";
import type { FoodResult, SearchResponse } from "@shared/types";
import { ResultCard } from "@/components/result-card";
import { Skeleton } from "@/components/ui/skeleton";

interface ResultsListProps {
  data: SearchResponse | null;
  loading: boolean;
  onOrder: (result: FoodResult) => void;
}

export function ResultsList({ data, loading, onOrder }: ResultsListProps) {
  if (loading) {
    return (
      <div className="space-y-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="rounded-2xl border border-border bg-card p-4">
            <div className="flex gap-3">
              <Skeleton className="h-14 w-14 rounded-2xl" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-3 w-1/2" />
                <Skeleton className="h-3 w-1/3" />
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (!data) return null;

  if (data.results.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center">
        <p className="text-3xl">🤔</p>
        <p className="mt-2 font-semibold">No matches</p>
        <p className="mt-1 text-sm text-muted-foreground">{data.summary}</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-start gap-2 rounded-2xl bg-accent/60 p-3 text-sm">
        <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <p className="text-accent-foreground">{data.summary}</p>
      </div>
      <div className="flex items-center justify-between px-1">
        <h2 className="text-sm font-bold text-muted-foreground">
          {data.results.length} best matches
        </h2>
        <span className="text-xs text-muted-foreground">across 3 platforms</span>
      </div>
      {data.results.map((r, i) => (
        <ResultCard key={r.id} result={r} rank={i} onOrder={onOrder} />
      ))}
    </div>
  );
}
