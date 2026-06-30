import { useEffect, useRef } from "react";
import { Loader2, Mic, Square } from "lucide-react";
import type { VoiceStatus } from "@/hooks/use-voice-session";
import { cn } from "@/lib/utils";

interface VoiceOrbProps {
  status: VoiceStatus;
  isLive: boolean;
  amplitudeRef: React.MutableRefObject<number>;
  onToggle: () => void;
}

export function VoiceOrb({ status, isLive, amplitudeRef, onToggle }: VoiceOrbProps) {
  const glowRef = useRef<HTMLDivElement | null>(null);

  // Read amplitude every frame and drive the glow scale via direct DOM writes.
  useEffect(() => {
    if (!isLive) {
      if (glowRef.current) glowRef.current.style.transform = "scale(1)";
      return;
    }
    let raf = 0;
    const tick = () => {
      const amp = amplitudeRef.current;
      if (glowRef.current) {
        glowRef.current.style.transform = `scale(${1 + amp * 0.55})`;
        glowRef.current.style.opacity = String(0.35 + amp * 0.5);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isLive, amplitudeRef]);

  const ringsVisible = status === "listening" || status === "speaking";

  return (
    <div className="relative flex h-44 w-44 items-center justify-center">
      {/* amplitude glow */}
      <div
        ref={glowRef}
        className="pointer-events-none absolute h-40 w-40 rounded-full bg-primary/30 blur-2xl transition-opacity"
        aria-hidden
      />

      {/* pulse rings when actively listening / speaking */}
      {ringsVisible && (
        <>
          <span
            className="pointer-events-none absolute h-36 w-36 rounded-full border-2 border-primary/40"
            style={{ animation: "vb-pulse-ring 2.4s ease-out infinite" }}
            aria-hidden
          />
          <span
            className="pointer-events-none absolute h-36 w-36 rounded-full border-2 border-primary/30"
            style={{ animation: "vb-pulse-ring 2.4s ease-out 1.2s infinite" }}
            aria-hidden
          />
        </>
      )}

      <button
        type="button"
        onClick={onToggle}
        aria-label={isLive ? "End voice session" : "Start voice session"}
        aria-pressed={isLive}
        className={cn(
          "relative z-10 flex h-28 w-28 items-center justify-center rounded-full text-primary-foreground shadow-lg transition-all active:scale-95",
          "bg-gradient-to-br from-[oklch(0.72_0.18_45)] to-[oklch(0.62_0.2_32)]",
          "focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/30",
          isLive && "from-[oklch(0.62_0.2_30)] to-[oklch(0.52_0.2_28)]",
        )}
      >
        {status === "connecting" ? (
          <Loader2 className="h-10 w-10 animate-spin" />
        ) : isLive ? (
          <Square className="h-9 w-9 fill-current" />
        ) : (
          <Mic className="h-11 w-11" />
        )}
      </button>
    </div>
  );
}
