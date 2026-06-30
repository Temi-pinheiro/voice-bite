import { useEffect, useRef } from "react";
import type { TranscriptTurn, VoiceStatus } from "@/hooks/use-voice-session";
import { cn } from "@/lib/utils";

interface TranscriptProps {
  turns: TranscriptTurn[];
  liveUserText: string;
  liveAssistantText: string;
  status: VoiceStatus;
}

function Bubble({ role, text, pending }: { role: "user" | "assistant"; text: string; pending?: boolean }) {
  return (
    <div className={cn("flex", role === "user" ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[85%] rounded-2xl px-3.5 py-2 text-sm leading-snug",
          role === "user"
            ? "rounded-br-sm bg-primary text-primary-foreground"
            : "rounded-bl-sm bg-muted text-foreground",
          pending && "opacity-70",
        )}
      >
        {text}
        {pending && <span className="ml-0.5 inline-block h-3.5 w-[2px] animate-pulse bg-current align-middle" />}
      </div>
    </div>
  );
}

export function Transcript({ turns, liveUserText, liveAssistantText, status }: TranscriptProps) {
  const endRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns, liveUserText, liveAssistantText]);

  const showThinking = status === "thinking" && !liveAssistantText;

  return (
    <div className="flex max-h-56 flex-col gap-2 overflow-y-auto rounded-2xl border border-border bg-background/60 p-3">
      {turns.map((t) => (
        <Bubble key={t.id} role={t.role} text={t.text} />
      ))}
      {liveUserText && <Bubble role="user" text={liveUserText} pending />}
      {liveAssistantText && <Bubble role="assistant" text={liveAssistantText} pending />}
      {showThinking && (
        <div className="flex justify-start">
          <div className="rounded-2xl rounded-bl-sm bg-muted px-3.5 py-2.5">
            <span className="flex gap-1">
              <Dot delay="0ms" />
              <Dot delay="150ms" />
              <Dot delay="300ms" />
            </span>
          </div>
        </div>
      )}
      <div ref={endRef} />
    </div>
  );
}

function Dot({ delay }: { delay: string }) {
  return (
    <span
      className="h-1.5 w-1.5 rounded-full bg-muted-foreground/60"
      style={{ animation: "vb-bar 1s ease-in-out infinite", animationDelay: delay }}
    />
  );
}
