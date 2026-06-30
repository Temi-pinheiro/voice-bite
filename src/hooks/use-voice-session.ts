import { useCallback, useEffect, useRef, useState } from "react";
import type { SearchQuery, SearchResponse, VendorProfile } from "@shared/types";
import { createVoiceSession, searchFood } from "@/lib/api";

export type VoiceMode = "customer" | "vendor";

export type VoiceStatus =
  | "idle"
  | "connecting"
  | "listening"
  | "thinking"
  | "speaking"
  | "error";

export interface TranscriptTurn {
  id: string;
  role: "user" | "assistant";
  text: string;
}

interface UseVoiceOptions {
  /** Realtime voice name (coral, marin, alloy, …). */
  voice?: string;
  /** "customer" (search_food) or "vendor" (submit_vendor onboarding). */
  mode?: VoiceMode;
  /** Optional user-supplied OpenAI key (sent to the server, which prefers it). */
  apiKey?: string;
  /** Called whenever the agent runs a food search via the search_food tool. */
  onResults?: (res: SearchResponse) => void;
  /** Called when the vendor agent captures a profile via the submit_vendor tool. */
  onVendorSubmit?: (profile: VendorProfile) => void;
  /** Fetch a Clerk session token to authorize the voice session (null when ungated). */
  getToken?: () => Promise<string | null>;
}

let turnSeq = 0;
const nextId = () => `t${++turnSeq}`;

export function useVoiceSession(opts: UseVoiceOptions = {}) {
  const { voice = "coral", mode = "customer", apiKey, onResults, onVendorSubmit, getToken } = opts;

  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [turns, setTurns] = useState<TranscriptTurn[]>([]);
  const [liveUserText, setLiveUserText] = useState("");
  const [liveAssistantText, setLiveAssistantText] = useState("");

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const dcRef = useRef<RTCDataChannel | null>(null);
  const micRef = useRef<MediaStream | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analysersRef = useRef<{ user?: AnalyserNode; ai?: AnalyserNode }>({});
  const rafRef = useRef<number | null>(null);

  // Amplitude is updated every animation frame; we expose it via a ref so the
  // visualiser can read it without forcing a React re-render each frame.
  const amplitudeRef = useRef(0);

  // keep callbacks fresh without re-opening the connection
  const onResultsRef = useRef(onResults);
  useEffect(() => {
    onResultsRef.current = onResults;
  }, [onResults]);

  const onVendorSubmitRef = useRef(onVendorSubmit);
  useEffect(() => {
    onVendorSubmitRef.current = onVendorSubmit;
  }, [onVendorSubmit]);

  const getTokenRef = useRef(getToken);
  useEffect(() => {
    getTokenRef.current = getToken;
  }, [getToken]);

  const liveUserRef = useRef("");
  const liveAiRef = useRef("");

  const send = useCallback((msg: unknown) => {
    const dc = dcRef.current;
    if (dc && dc.readyState === "open") dc.send(JSON.stringify(msg));
  }, []);

  const attachAnalyser = useCallback((stream: MediaStream, which: "user" | "ai") => {
    try {
      const ctx =
        audioCtxRef.current ??
        new (window.AudioContext || (window as any).webkitAudioContext)();
      audioCtxRef.current = ctx;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(analyser);
      analysersRef.current[which] = analyser;
    } catch {
      /* analyser is best-effort */
    }
  }, []);

  const pumpAmplitude = useCallback(() => {
    const read = (a?: AnalyserNode) => {
      if (!a) return 0;
      const buf = new Uint8Array(a.fftSize);
      a.getByteTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) {
        const x = (buf[i] - 128) / 128;
        sum += x * x;
      }
      return Math.min(1, Math.sqrt(sum / buf.length) * 4);
    };
    amplitudeRef.current = Math.max(
      read(analysersRef.current.user),
      read(analysersRef.current.ai),
    );
    rafRef.current = requestAnimationFrame(pumpAmplitude);
  }, []);

  const cleanup = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    amplitudeRef.current = 0;
    try {
      dcRef.current?.close();
    } catch { /* noop */ }
    try {
      pcRef.current?.close();
    } catch { /* noop */ }
    try {
      micRef.current?.getTracks().forEach((t) => t.stop());
    } catch { /* noop */ }
    try {
      audioCtxRef.current?.close();
    } catch { /* noop */ }
    dcRef.current = null;
    pcRef.current = null;
    micRef.current = null;
    audioCtxRef.current = null;
    analysersRef.current = {};
  }, []);

  const handleFunctionCall = useCallback(async (callId: string, name: string, argsJson: string) => {
    let args: any = {};
    try {
      args = JSON.parse(argsJson || "{}");
    } catch {
      args = {};
    }

    let outputForModel: string;

    if (name === "submit_vendor") {
      // Fill the on-screen profile; the vendor reviews and taps "Go live" to persist.
      const profile = args as VendorProfile;
      onVendorSubmitRef.current?.(profile);
      const n = Array.isArray(profile?.dishes) ? profile.dishes.length : 0;
      outputForModel = JSON.stringify({
        ok: true,
        message: `Captured "${profile?.name ?? "the restaurant"}" with ${n} dish(es). Tell the user it's filled in on screen — ask them to review and tap "Go live".`,
      });
    } else if (name === "search_food") {
      setStatus("thinking");
      try {
        const res = await searchFood(args as SearchQuery);
        onResultsRef.current?.(res);
        // Give the model a compact, speakable result set (not the whole payload).
        outputForModel = JSON.stringify({
          summary: res.summary,
          results: res.results.slice(0, 3).map((r) => ({
            dish: r.dish,
            restaurant: r.restaurant,
            platform: r.platform,
            price: r.price,
            rating: r.rating,
            etaMinutes: r.etaMinutes,
            tags: r.tags,
          })),
        });
      } catch (e) {
        outputForModel = JSON.stringify({
          error: "search_failed",
          message: e instanceof Error ? e.message : String(e),
        });
      }
    } else {
      return; // unknown tool
    }

    send({
      type: "conversation.item.create",
      item: { type: "function_call_output", call_id: callId, output: outputForModel },
    });
    send({ type: "response.create" });
  }, [send]);

  const onEvent = useCallback(
    (ev: MessageEvent) => {
      let m: any;
      try {
        m = JSON.parse(ev.data);
      } catch {
        return;
      }
      switch (m.type) {
        case "input_audio_buffer.speech_started":
          liveUserRef.current = "";
          setLiveUserText("");
          setStatus("listening");
          break;
        case "conversation.item.input_audio_transcription.delta":
          liveUserRef.current += m.delta || "";
          setLiveUserText(liveUserRef.current);
          break;
        case "conversation.item.input_audio_transcription.completed": {
          const text = (m.transcript || liveUserRef.current || "").trim();
          if (text) setTurns((t) => [...t, { id: nextId(), role: "user", text }]);
          liveUserRef.current = "";
          setLiveUserText("");
          setStatus("thinking");
          break;
        }
        case "input_audio_buffer.speech_stopped":
          setStatus("thinking");
          break;
        case "response.created":
          liveAiRef.current = "";
          setLiveAssistantText("");
          break;
        case "response.output_audio_transcript.delta":
        case "response.audio_transcript.delta":
          liveAiRef.current += m.delta || "";
          setLiveAssistantText(liveAiRef.current);
          setStatus("speaking");
          break;
        case "response.output_item.added":
          // a function call is starting — show the thinking state
          if (m.item?.type === "function_call") setStatus("thinking");
          break;
        case "response.function_call_arguments.done":
          void handleFunctionCall(m.call_id, m.name, m.arguments);
          break;
        case "response.done": {
          const text = liveAiRef.current.trim();
          if (text) setTurns((t) => [...t, { id: nextId(), role: "assistant", text }]);
          liveAiRef.current = "";
          setLiveAssistantText("");
          if (dcRef.current?.readyState === "open") setStatus("listening");
          break;
        }
        case "error":
          setError(m.error?.message || m.error?.code || "Realtime error");
          break;
      }
    },
    [handleFunctionCall],
  );

  const start = useCallback(async () => {
    if (pcRef.current) return; // already connected/connecting
    setError(null);
    setTurns([]);
    setStatus("connecting");
    try {
      const authToken = getTokenRef.current ? await getTokenRef.current() : undefined;
      const session = await createVoiceSession({ voice, mode, key: apiKey, token: authToken });
      if (!session.value) throw new Error("No voice token returned.");
      const { value: token, model, base } = session;

      const pc = new RTCPeerConnection();
      pcRef.current = pc;

      const audioEl = document.createElement("audio");
      audioEl.autoplay = true;
      (audioEl as any).playsInline = true;
      audioElRef.current = audioEl;
      pc.ontrack = (e) => {
        audioEl.srcObject = e.streams[0];
        audioEl.play().catch(() => {});
        attachAnalyser(e.streams[0], "ai");
      };

      const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      micRef.current = mic;
      pc.addTrack(mic.getAudioTracks()[0], mic);
      attachAnalyser(mic, "user");

      const dc = pc.createDataChannel("oai-events");
      dcRef.current = dc;
      dc.onopen = () => {
        setStatus("listening");
        pumpAmplitude();
      };
      dc.onmessage = onEvent;

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      const answer = await fetch(`${base}/v1/realtime/calls?model=${encodeURIComponent(model)}`, {
        method: "POST",
        body: offer.sdp,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/sdp" },
      });
      if (!answer.ok) {
        throw new Error(`Voice handshake failed (${answer.status}): ${(await answer.text()).slice(0, 140)}`);
      }
      await pc.setRemoteDescription({ type: "answer", sdp: await answer.text() });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStatus("error");
      cleanup();
    }
  }, [voice, mode, apiKey, attachAnalyser, pumpAmplitude, onEvent, cleanup]);

  const stop = useCallback(() => {
    cleanup();
    setStatus("idle");
    setLiveUserText("");
    setLiveAssistantText("");
  }, [cleanup]);

  /** Type a message into the live voice session (the agent will reply by voice). */
  const sendText = useCallback(
    (text: string) => {
      const t = text.trim();
      if (!t || dcRef.current?.readyState !== "open") return;
      setTurns((prev) => [...prev, { id: nextId(), role: "user", text: t }]);
      send({
        type: "conversation.item.create",
        item: { type: "message", role: "user", content: [{ type: "input_text", text: t }] },
      });
      send({ type: "response.create" });
    },
    [send],
  );

  // Tear down on unmount
  useEffect(() => () => cleanup(), [cleanup]);

  const isLive = status !== "idle" && status !== "connecting" && status !== "error";

  return {
    status,
    isLive,
    error,
    turns,
    liveUserText,
    liveAssistantText,
    amplitudeRef,
    start,
    stop,
    sendText,
  };
}
