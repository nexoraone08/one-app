import { useCallback, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Loader2, Send, ShieldCheck, Undo2, X } from "lucide-react";
import { Empty, Panel, Pill } from "@/components/common/ui-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { VoiceControls, transcribeAudio, useVoiceRecorder } from "@/components/ai/AssistantChat";
import { apiGet, apiPost, errorMessage } from "@/lib/api";
import { fmtDateTime, type Tone } from "@/lib/format";
import type { AiCommand } from "@/lib/types";
import { useCtx } from "@/hooks/useCtx";
import { cn } from "@/lib/utils";

const COMMANDS = ["Cadastre um cliente chamado João", "Altere o telefone da Maria para 11999998888", "Cadastre um produto chamado Camisa por R$ 50",
  "Registre uma venda de 2 Camisas para João em duas parcelas", "Pause as cobranças do cliente Pedro", "Quais clientes estão devendo?",
  "Quanto tenho para receber?", "Mostre as parcelas da venda 12", "Pause todas as cobranças", "Desfaça a última alteração"];
const STATUS: Record<string, [string, Tone]> = {
  pending_confirmation: ["Aguardando confirmação", "warning"], executing: ["Executando", "info"], executed: ["Executado", "success"],
  failed: ["Não realizado", "danger"], rejected: ["Recusado", "danger"], cancelled: ["Cancelado", "muted"], stale: ["Expirado (estado mudou)", "muted"],
  clarify: ["Precisa de detalhes", "info"], redirect_assistant: ["Use o assistente gerencial", "ai"], answered: ["Consulta", "ai"],
};
// Every query key an AI operation can change: keep the open screens in sync after it runs.
const AFFECTED = [["ai", "commands"], ["collections"], ["context"], ["clients"], ["products"], ["sales"], ["dashboard"], ["finance"], ["client"], ["sale"]];

const LABELS: Record<string, string> = { comm_mode: "comunicação", send_time: "horário", start_date: "início", frequency: "frequência", max_messages: "máx. mensagens",
  custom_days: "intervalo (dias)", price: "preço", cost: "custo", phone: "telefone", whatsapp: "WhatsApp", name: "nome", document: "documento", address: "endereço",
  notes: "observações", category: "categoria", code: "código", unit: "unidade", description: "descrição", messaging_block: "bloqueio geral" };

function Value({ v }: { v: unknown }) {
  if (Array.isArray(v)) return <ul className="mt-0.5 space-y-0.5">{v.map((x, i) => <li key={i} className="flex gap-1.5"><span className="mt-1.5 size-1 shrink-0 rounded-full bg-current opacity-60" /><span><Value v={x} /></span></li>)}</ul>;
  if (v && typeof v === "object") return <span className="font-mono text-[11px]">{JSON.stringify(v)}</span>;
  if (v === null || v === undefined || v === "") return <span className="opacity-60">—</span>;
  if (typeof v === "boolean") return <>{v ? "sim" : "não"}</>;
  return <>{String(v)}</>;
}

function KeyValues({ data }: { data: unknown }) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return <Value v={data} />;
  return (
    <dl className="space-y-1">
      {Object.entries(data as Record<string, unknown>).map(([k, v]) => (
        <div key={k} className="grid grid-cols-[minmax(80px,auto)_1fr] gap-2"><dt className="text-[11px] uppercase tracking-wide opacity-70">{LABELS[k] ?? k.replace(/_/g, " ")}</dt><dd className="min-w-0 break-words"><Value v={v} /></dd></div>
      ))}
    </dl>
  );
}

function Diff({ before, after }: { before: unknown; after: unknown }) {
  return (
    <div className="grid gap-2 md:grid-cols-2">
      <div className="rounded-lg bg-[#0B0F19] p-3 text-xs text-rose-200/80"><p className="mb-1.5 font-semibold text-rose-300">Agora</p><KeyValues data={before} /></div>
      <div className="rounded-lg bg-[#0B0F19] p-3 text-xs text-cyan-200/80"><p className="mb-1.5 font-semibold text-cyan-300">Depois de confirmar</p><KeyValues data={after} /></div>
    </div>
  );
}

/** Natural-language administration: plan → confirm → execute → undo (shared by the AI page and the floating chat). */
export default function AdminAgent({ compact = false }: { compact?: boolean }) {
  const ctx = useCtx();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["ai", "commands"], queryFn: () => apiGet<AiCommand[]>("/ai/admin/commands") });
  const [text, setText] = useState("");
  const [confirmName, setConfirmName] = useState("");
  const refresh = () => { for (const k of AFFECTED) void qc.invalidateQueries({ queryKey: k }); };
  const onError = (e: unknown) => { toast.error(errorMessage(e)); refresh(); };
  const listRef = useRef<HTMLDivElement>(null);
  const send = useMutation({ mutationFn: (t: string) => apiPost<AiCommand>("/ai/admin/command", { text: t }), onSuccess: () => { setText(""); refresh(); listRef.current?.scrollTo({ top: 0, behavior: "smooth" }); }, onError });
  const confirm = useMutation({ mutationFn: (id: string) => apiPost<AiCommand>(`/ai/admin/commands/${id}/confirm`, { confirmation: confirmName || null }), onSuccess: (c) => { setConfirmName(""); toast.success(c.result?.confirmado ?? "Executado"); refresh(); }, onError });
  const cancel = useMutation({ mutationFn: (id: string) => apiPost(`/ai/admin/commands/${id}/cancel`), onSuccess: refresh, onError });
  const undo = useMutation({ mutationFn: (id: string) => apiPost<{ confirmado: string }>(`/ai/admin/commands/${id}/undo`), onSuccess: (r) => { toast.success(r.confirmado); refresh(); }, onError });
  const [transcribing, setTranscribing] = useState(false);
  const onAudio = useCallback(async (blob: Blob) => {
    setTranscribing(true);
    try { setText(await transcribeAudio(blob)); toast.success("Áudio transcrito. Revise o comando e toque em Enviar."); }
    catch (e) { toast.error(errorMessage(e, "Não foi possível transcrever o áudio")); }
    setTranscribing(false);
  }, []);
  const rec = useVoiceRecorder(onAudio);

  return (
    <div className={cn("space-y-4", compact && "flex min-h-0 flex-1 flex-col space-y-0")}>
      <Panel className={cn("p-4", compact && "rounded-none border-x-0 border-t-0 p-3")}>
        <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim().length >= 2) send.mutate(text); }}>
          <Input data-testid="admin-command-input" placeholder={transcribing ? "Transcrevendo áudio…" : "Ex.: Cadastre um cliente chamado João"} value={text} onChange={(e) => setText(e.target.value)} disabled={send.isPending || transcribing || rec.recording} maxLength={1000} />
          <VoiceControls rec={rec} disabled={send.isPending || transcribing} testId="admin-command" />
          <Button data-testid="admin-command-send-btn" type="submit" size={compact ? "icon" : "default"} aria-label="Enviar comando" disabled={send.isPending || text.trim().length < 2}>{send.isPending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}{!compact && " Enviar"}</Button>
        </form>
        <div className={cn("mt-3 flex gap-1.5", compact ? "overflow-x-auto pb-1" : "flex-wrap")}>
          {COMMANDS.map((c, i) => <button key={c} type="button" data-testid={`admin-example-${i}`} onClick={() => setText(c)} className="shrink-0 rounded-full border border-[#26354F] px-3 py-1 text-xs text-slate-400 transition-colors duration-150 hover:text-white">{c}</button>)}
        </div>
        <p className="mt-3 flex items-start gap-1.5 text-xs text-slate-500"><ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-cyan-300" /> Consultas respondem na hora. Alterações mostram antes → depois e só acontecem quando você confirma; exclusões e cancelamentos exigem digitar o nome da empresa. Tudo respeita suas permissões e fica na auditoria.</p>
      </Panel>

      <div ref={listRef} className={cn("space-y-4", compact && "flex-1 space-y-3 overflow-y-auto p-3")} data-testid="admin-command-list">
        {list.data?.length === 0 && <Empty title="Nenhum comando ainda" hint="Peça para cadastrar, alterar, consultar ou pausar — por texto ou voz." />}
        {list.data?.map((c) => (
          <Panel key={c.id} className={cn("space-y-3 p-4", c.status === "pending_confirmation" && "border-amber-400/40")} testId={`admin-command-${c.id}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0"><p className="text-sm font-medium text-slate-100">“{c.command}”</p><p className="text-xs text-slate-500">{c.title} · {c.user_name} · {fmtDateTime(c.created_at)}</p></div>
              <div className="flex items-center gap-2">
                {c.critical && <Pill tone="danger">Crítica</Pill>}
                {c.undone && <Pill tone="muted">Desfeito</Pill>}
                <Pill tone={(STATUS[c.status] ?? ["", "muted"])[1]} testId={`admin-command-status-${c.id}`}>{(STATUS[c.status] ?? [c.status])[0]}</Pill>
              </div>
            </div>
            {c.reply && ["clarify", "redirect_assistant", "rejected"].includes(c.status) && <p className="text-sm text-slate-400" data-testid={`admin-command-reply-${c.id}`}>{c.reply}</p>}
            {c.error && <p className="text-sm text-rose-300" data-testid={`admin-command-error-${c.id}`}>{c.error}</p>}
            {c.before !== undefined && c.status === "pending_confirmation" && <Diff before={c.before} after={c.after} />}
            {c.note && c.status === "pending_confirmation" && <p className="text-xs text-amber-200/80">{c.note}</p>}
            {c.result && c.status === "answered" && (
              <div className="rounded-lg border border-cyan-400/20 bg-cyan-500/5 p-3 text-sm text-slate-300" data-testid={`admin-command-answer-${c.id}`}>
                <p className="font-medium text-cyan-200">{c.result.confirmado}</p>
                {c.result.items && c.result.items.length > 0 && <ul className="mt-2 space-y-1">{c.result.items.map((it, i) => <li key={i} className="flex gap-2"><span className="mt-2 size-1.5 shrink-0 rounded-full bg-cyan-400" />{it}</li>)}</ul>}
              </div>
            )}
            {c.result && c.status !== "answered" && <p className="text-sm text-emerald-300" data-testid={`admin-command-result-${c.id}`}>✓ Confirmado pelo sistema: {c.result.confirmado}</p>}
            {c.status === "pending_confirmation" && (
              <div className="flex flex-wrap items-center gap-2">
                {c.critical && <Input data-testid={`admin-confirm-name-${c.id}`} className="h-8 w-full sm:w-64" placeholder={`Digite "${ctx.data?.company.name ?? ""}"`} value={confirmName} onChange={(e) => setConfirmName(e.target.value)} />}
                <Button size="sm" data-testid={`admin-confirm-btn-${c.id}`} disabled={confirm.isPending} onClick={() => confirm.mutate(c.id)}><Check className="size-4" /> Confirmar e executar</Button>
                <Button size="sm" variant="ghost" data-testid={`admin-cancel-btn-${c.id}`} onClick={() => cancel.mutate(c.id)}><X className="size-4" /> Cancelar</Button>
              </div>
            )}
            {c.status === "executed" && !c.undone && c.action !== "undo_last" && (
              c.reversible
                ? <Button size="sm" variant="outline" data-testid={`admin-undo-btn-${c.id}`} disabled={undo.isPending} onClick={() => undo.mutate(c.id)}><Undo2 className="size-4" /> Desfazer</Button>
                : <p className="text-xs text-slate-500">Não reversível por aqui: protege consentimentos, bloqueios e o histórico financeiro (use a tela da venda).</p>
            )}
          </Panel>
        ))}
      </div>
    </div>
  );
}
