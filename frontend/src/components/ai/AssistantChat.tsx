import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Mic, Send, Sparkles, Square, X } from "lucide-react";
import { Empty, Panel } from "@/components/common/ui-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiGet, apiStream, apiUpload, errorMessage } from "@/lib/api";
import type { AiMessage, AiInputMode, TranscriptOut } from "@/lib/types";
import { cn } from "@/lib/utils";

export const ASSISTANT_QUESTIONS = ["Quanto vendi esta semana?", "Quanto tenho para receber?", "Quais clientes estão devendo?", "Qual foi meu faturamento esta semana?",
  "Quanto recebi este mês?", "Quanto gastei com despesas este mês?", "Qual o resultado do mês?", "Quais produtos vendem mais?",
  "Quanto foi recuperado em cobranças?", "Qual funcionário vendeu mais?"];

const MAX_RECORD_MS = 120_000;
const MIME_CANDIDATES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
const EXT: Record<string, string> = { "audio/webm": "webm", "audio/mp4": "mp4", "audio/ogg": "ogg" };

/** Minimal, safe rendering of the model's markdown: **bold** and "- " bullets. */
export function RichText({ text }: { text: string }) {
  return (
    <div className="space-y-1">
      {text.split("\n").map((line, i) => {
        const bullet = /^\s*[-*•]\s+/.test(line);
        const parts = line.replace(/^\s*[-*•]\s+/, "").split(/(\*\*[^*]+\*\*)/g);
        const body = parts.map((p, k) => (p.startsWith("**") && p.endsWith("**") ? <strong key={k} className="text-white">{p.slice(2, -2)}</strong> : <Fragment key={k}>{p.replace(/^#+\s*/, "")}</Fragment>));
        return line.trim() === "" ? <div key={i} className="h-1" /> : <p key={i} className={cn(bullet && "flex gap-2 pl-1")}>{bullet && <span className="mt-2 size-1.5 shrink-0 rounded-full bg-cyan-400" />}<span>{body}</span></p>;
      })}
    </div>
  );
}

function Bubble({ role, text, pending, voice }: { role: "user" | "assistant"; text: string; pending?: boolean; voice?: boolean }) {
  return (
    <div className={cn("flex gap-3 nx-rise", role === "user" && "justify-end")} data-testid={`bubble-${role}`}>
      {role === "assistant" && <div className="grid size-8 shrink-0 place-items-center rounded-lg bg-cyan-500/15 text-cyan-300"><Sparkles className="size-4" /></div>}
      <div className={cn("max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed", role === "user" ? "bg-blue-600 text-white" : "border border-[#1E2E48] bg-[#101827] text-slate-300")}>
        {voice && <span className="mb-1 flex items-center gap-1 text-[11px] font-medium uppercase tracking-wide text-blue-100/80" data-testid="bubble-voice-tag"><Mic className="size-3" /> Mensagem de voz</span>}
        {text ? <RichText text={text} /> : pending && <Loader2 className="size-4 animate-spin text-cyan-300" />}
      </div>
    </div>
  );
}

/** Browser microphone recorder (MediaRecorder). Delivers one Blob per finished recording. */
export function useVoiceRecorder(onAudio: (blob: Blob) => void) {
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const rec = useRef<MediaRecorder | null>(null);
  const discard = useRef(false);
  const timer = useRef<number | null>(null);
  const supported = typeof window !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia) && typeof MediaRecorder !== "undefined";

  const clearTimer = () => { if (timer.current) window.clearInterval(timer.current); timer.current = null; };
  useEffect(() => () => { clearTimer(); discard.current = true; rec.current?.state === "recording" && rec.current.stop(); }, []);

  const stop = useCallback(() => { if (rec.current?.state === "recording") rec.current.stop(); }, []);
  const cancel = useCallback(() => { discard.current = true; stop(); }, [stop]);

  const start = useCallback(async () => {
    if (!supported) { toast.error("Seu navegador não permite gravar áudio"); return; }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      toast.error("Permita o acesso ao microfone para enviar mensagens de voz");
      return;
    }
    const mime = MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported(m));
    const r = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks: Blob[] = [];
    discard.current = false;
    r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    r.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      clearTimer(); setRecording(false);
      if (!discard.current && chunks.length) onAudio(new Blob(chunks, { type: r.mimeType || mime || "audio/webm" }));
    };
    rec.current = r;
    r.start();
    const t0 = Date.now();
    setElapsed(0); setRecording(true);
    timer.current = window.setInterval(() => {
      const ms = Date.now() - t0;
      setElapsed(Math.floor(ms / 1000));
      if (ms >= MAX_RECORD_MS) r.state === "recording" && r.stop();
    }, 250);
  }, [onAudio, supported]);

  return { supported, recording, elapsed, start, stop, cancel };
}

export async function transcribeAudio(blob: Blob): Promise<string> {
  const base = blob.type.split(";")[0];
  const form = new FormData();
  form.append("audio", blob, `voz.${EXT[base] ?? "webm"}`);
  const r = await apiUpload<TranscriptOut>("/ai/assistant/transcribe", form);
  return r.text;
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** Mic control: idle → recording (stop / cancel) → hands the audio to the parent. */
export function VoiceControls({ rec, disabled, testId }: { rec: ReturnType<typeof useVoiceRecorder>; disabled?: boolean; testId: string }) {
  if (!rec.supported) return null;
  if (!rec.recording) {
    return <Button type="button" variant="outline" size="icon" aria-label="Gravar mensagem de voz" data-testid={`${testId}-mic-btn`} disabled={disabled} onClick={() => void rec.start()}><Mic className="size-4" /></Button>;
  }
  return (
    <div className="flex items-center gap-1.5" data-testid={`${testId}-recording`}>
      <span className="flex items-center gap-1.5 rounded-lg border border-rose-400/40 bg-rose-500/10 px-2 py-1 font-mono text-xs text-rose-200" data-testid={`${testId}-rec-timer`}>
        <span className="size-2 animate-pulse rounded-full bg-rose-400" /> {mmss(rec.elapsed)}
      </span>
      <Button type="button" variant="ghost" size="icon" aria-label="Descartar gravação" data-testid={`${testId}-rec-cancel`} onClick={rec.cancel}><X className="size-4" /></Button>
      <Button type="button" size="icon" aria-label="Parar e enviar" data-testid={`${testId}-rec-stop`} className="bg-rose-600 hover:bg-rose-500" onClick={rec.stop}><Square className="size-3.5 fill-current" /></Button>
    </div>
  );
}

/** The management assistant conversation (shared by the AI page and the floating chat). */
export function AssistantThread({ compact = false }: { compact?: boolean }) {
  const qc = useQueryClient();
  const hist = useQuery({ queryKey: ["ai", "assistant"], queryFn: () => apiGet<AiMessage[]>("/ai/assistant/history") });
  const [text, setText] = useState("");
  const [live, setLive] = useState<{ q: string; a: string; voice: boolean; transcribing?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const scroll = () => end.current?.scrollIntoView({ behavior: "smooth", block: "end" });

  useEffect(() => { scroll(); }, [hist.data?.length]);

  const ask = async (q: string, mode: AiInputMode = "text") => {
    if (q.trim().length < 2) return;
    setBusy(true); setText(""); setLive({ q, a: "", voice: mode === "voice" });
    try {
      await apiStream("/ai/assistant/ask", { text: q, input_mode: mode }, (e) => {
        if (e.delta) setLive((l) => (l ? { ...l, a: l.a + e.delta } : l));
        if (e.error) toast.error(e.error);
        scroll();
      });
    } catch (e) { toast.error(errorMessage(e)); }
    await qc.invalidateQueries({ queryKey: ["ai", "assistant"] });
    setLive(null); setBusy(false);
  };

  const onAudio = useCallback(async (blob: Blob) => {
    setBusy(true); setLive({ q: "", a: "", voice: true, transcribing: true });
    try {
      const transcript = await transcribeAudio(blob);
      await ask(transcript, "voice");
    } catch (e) {
      toast.error(errorMessage(e, "Não foi possível transcrever o áudio"));
      setLive(null); setBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const rec = useVoiceRecorder(onAudio);

  const msgs = hist.data ?? [];
  const thread = (
    <div className={cn("flex-1 space-y-4 overflow-y-auto", compact ? "p-4" : "p-5")} data-testid="assistant-thread">
      {msgs.length === 0 && !live && (
        <Empty title="Pergunte sobre sua empresa" hint="Escreva ou grave um áudio. Respostas geradas apenas com os dados reais registrados: vendas, pagamentos, despesas, dívidas e cobranças." />
      )}
      {compact && msgs.length === 0 && !live && (
        <div className="flex flex-wrap gap-1.5" data-testid="assistant-quick-suggestions">
          {ASSISTANT_QUESTIONS.slice(0, 4).map((q, i) => <button key={q} data-testid={`chat-suggestion-${i}`} disabled={busy} onClick={() => void ask(q)} className="rounded-full border border-[#26354F] px-3 py-1 text-xs text-slate-300 transition-colors duration-150 hover:border-cyan-400/50 hover:text-white disabled:opacity-50">{q}</button>)}
        </div>
      )}
      {msgs.map((m) => <Bubble key={m.id} role={m.role} text={m.content} voice={m.input_mode === "voice"} />)}
      {live && (
        <>
          {live.transcribing
            ? <div className="flex justify-end nx-rise" data-testid="assistant-transcribing"><span className="flex items-center gap-2 rounded-2xl bg-blue-600/60 px-4 py-2.5 text-sm text-white"><Loader2 className="size-4 animate-spin" /> Transcrevendo áudio…</span></div>
            : <><Bubble role="user" text={live.q} voice={live.voice} /><Bubble role="assistant" text={live.a} pending /></>}
        </>
      )}
      <div ref={end} />
    </div>
  );
  const form = (
    <form className="flex items-center gap-2 border-t border-[#1E2E48] p-3" onSubmit={(e) => { e.preventDefault(); if (!busy) void ask(text); }}>
      {!rec.recording && <Input data-testid="assistant-input" placeholder="Ex.: Quanto tenho para receber?" value={text} onChange={(e) => setText(e.target.value)} disabled={busy} maxLength={1000} />}
      {rec.recording && <p className="flex-1 text-sm text-rose-200" data-testid="assistant-recording-hint">Gravando… toque em ■ para enviar</p>}
      <VoiceControls rec={rec} disabled={busy} testId="assistant" />
      {!rec.recording && <Button data-testid="assistant-send-btn" type="submit" size="icon" aria-label="Enviar" disabled={busy || text.trim().length < 2}>{busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}</Button>}
    </form>
  );

  if (compact) return <div className="flex min-h-0 flex-1 flex-col">{thread}{form}</div>;
  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_300px]">
      <Panel className="flex min-h-[520px] flex-col p-0">{thread}{form}</Panel>
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Sugestões</p>
        {ASSISTANT_QUESTIONS.map((q, i) => <button key={q} data-testid={`assistant-suggestion-${i}`} disabled={busy} onClick={() => void ask(q)} className="block w-full rounded-lg border border-[#1E2E48] bg-[#131D2E] px-3 py-2 text-left text-sm text-slate-300 transition-colors duration-150 hover:border-cyan-400/50 hover:text-white disabled:opacity-50">{q}</button>)}
        <p className="pt-2 text-xs text-slate-500">O assistente responde por texto e não altera dados. Use o microfone para perguntar por voz.</p>
      </div>
    </div>
  );
}
