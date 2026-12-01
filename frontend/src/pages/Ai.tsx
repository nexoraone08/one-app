import { useCallback, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Bot, Check, Loader2, Send, ShieldCheck, Undo2, X } from "lucide-react";
import { Empty, PageHeader, Panel, Pill } from "@/components/common/ui-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { apiGet, apiPost, errorMessage } from "@/lib/api";
import { AssistantThread, VoiceControls, transcribeAudio, useVoiceRecorder } from "@/components/ai/AssistantChat";
import { fmtDateTime, type Tone } from "@/lib/format";
import type { AiCommand } from "@/lib/types";
import { useCtx } from "@/hooks/useCtx";
import { cn } from "@/lib/utils";

export { RichText } from "@/components/ai/AssistantChat";
const COMMANDS = ["Pause todas as cobranças", "Retome as cobranças", "Altere o horário das cobranças para 9 horas", "Configure cobranças semanais",
  "Bloqueie mensagens para o cliente …", "Desfaça a última alteração"];
const STATUS: Record<string, [string, Tone]> = {
  pending_confirmation: ["Aguardando confirmação", "warning"], executing: ["Executando", "info"], executed: ["Executado", "success"],
  failed: ["Falhou", "danger"], rejected: ["Recusado", "danger"], cancelled: ["Cancelado", "muted"], stale: ["Expirado (estado mudou)", "muted"],
  clarify: ["Precisa de detalhes", "info"], redirect_assistant: ["Use o assistente gerencial", "ai"],
};

function Diff({ before, after }: { before: unknown; after: unknown }) {
  return (
    <div className="grid gap-2 md:grid-cols-2">
      <pre className="overflow-x-auto rounded-lg bg-[#0B0F19] p-3 font-mono text-xs text-rose-200/80">atual: {JSON.stringify(before, null, 2)}</pre>
      <pre className="overflow-x-auto rounded-lg bg-[#0B0F19] p-3 font-mono text-xs text-cyan-200/80">depois: {JSON.stringify(after, null, 2)}</pre>
    </div>
  );
}

function AdminAgent() {
  const ctx = useCtx();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["ai", "commands"], queryFn: () => apiGet<AiCommand[]>("/ai/admin/commands") });
  const [text, setText] = useState("");
  const [confirmName, setConfirmName] = useState("");
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["ai", "commands"] }); void qc.invalidateQueries({ queryKey: ["collections"] }); void qc.invalidateQueries({ queryKey: ["context"] }); };
  const onError = (e: unknown) => { toast.error(errorMessage(e)); refresh(); };
  const send = useMutation({ mutationFn: (t: string) => apiPost<AiCommand>("/ai/admin/command", { text: t }), onSuccess: () => { setText(""); refresh(); }, onError });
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
    <div className="space-y-4">
      <Panel className="p-4">
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim().length >= 2) send.mutate(text); }}>
          <Input data-testid="admin-command-input" placeholder={transcribing ? "Transcrevendo áudio…" : "Ex.: Pause todas as cobranças"} value={text} onChange={(e) => setText(e.target.value)} disabled={send.isPending || transcribing || rec.recording} />
          <VoiceControls rec={rec} disabled={send.isPending || transcribing} testId="admin-command" />
          <Button data-testid="admin-command-send-btn" type="submit" disabled={send.isPending || text.trim().length < 2}>{send.isPending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />} Enviar</Button>
        </form>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {COMMANDS.map((c, i) => <button key={c} data-testid={`admin-example-${i}`} onClick={() => setText(c.replace(" …", " "))} className="rounded-full border border-[#26354F] px-3 py-1 text-xs text-slate-400 transition-colors duration-150 hover:text-white">{c}</button>)}
        </div>
        <p className="mt-3 flex items-start gap-1.5 text-xs text-slate-500"><ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-cyan-300" /> A IA apenas interpreta o pedido. O sistema verifica sua permissão, mostra o estado atual e o resultado previsto, e só altera após sua confirmação. Operações críticas exigem digitar o nome da empresa. Tudo fica na auditoria. A IA não concede descontos, juros ou perdões de dívida.</p>
      </Panel>

      {list.data?.length === 0 && <Empty title="Nenhum comando ainda" />}
      {list.data?.map((c) => (
        <Panel key={c.id} className={cn("space-y-3 p-4", c.status === "pending_confirmation" && "border-amber-400/40")} testId={`admin-command-${c.id}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0"><p className="text-sm font-medium text-slate-100">“{c.command}”</p><p className="text-xs text-slate-500">{c.title} · {c.user_name} · {fmtDateTime(c.created_at)}</p></div>
            <div className="flex items-center gap-2">
              {c.critical && <Pill tone="danger">Crítica</Pill>}
              {c.undone && <Pill tone="muted">Desfeito</Pill>}
              <Pill tone={STATUS[c.status][1]} testId={`admin-command-status-${c.id}`}>{STATUS[c.status][0]}</Pill>
            </div>
          </div>
          {c.reply && ["clarify", "redirect_assistant", "rejected"].includes(c.status) && <p className="text-sm text-slate-400">{c.reply}</p>}
          {c.error && <p className="text-sm text-rose-300" data-testid={`admin-command-error-${c.id}`}>{c.error}</p>}
          {c.before !== undefined && c.status === "pending_confirmation" && <Diff before={c.before} after={c.after} />}
          {c.note && <p className="text-xs text-amber-200/80">{c.note}</p>}
          {c.result && <p className="text-sm text-emerald-300" data-testid={`admin-command-result-${c.id}`}>✓ Confirmado pelo sistema: {c.result.confirmado}</p>}
          {c.status === "pending_confirmation" && (
            <div className="flex flex-wrap items-center gap-2">
              {c.critical && <Input data-testid={`admin-confirm-name-${c.id}`} className="h-8 w-64" placeholder={`Digite "${ctx.data?.company.name ?? ""}"`} value={confirmName} onChange={(e) => setConfirmName(e.target.value)} />}
              <Button size="sm" data-testid={`admin-confirm-btn-${c.id}`} disabled={confirm.isPending} onClick={() => confirm.mutate(c.id)}><Check className="size-4" /> Confirmar e executar</Button>
              <Button size="sm" variant="ghost" data-testid={`admin-cancel-btn-${c.id}`} onClick={() => cancel.mutate(c.id)}><X className="size-4" /> Cancelar</Button>
            </div>
          )}
          {c.status === "executed" && !c.undone && c.action !== "undo_last" && (
            c.reversible
              ? <Button size="sm" variant="outline" data-testid={`admin-undo-btn-${c.id}`} disabled={undo.isPending} onClick={() => undo.mutate(c.id)}><Undo2 className="size-4" /> Desfazer</Button>
              : <p className="text-xs text-slate-500">Não reversível: protege consentimentos retirados e bloqueios.</p>
          )}
        </Panel>
      ))}
    </div>
  );
}

export default function AiPage() {
  const ctx = useCtx();
  const admin = ctx.can("ai.admin");
  return (
    <div>
      <PageHeader eyebrow="Inteligência artificial · GPT-5" title="Assistentes de IA" subtitle="Respostas com dados reais da empresa e administração por linguagem natural com confirmação, auditoria e desfazer."
        actions={<Pill tone="ai"><Bot className="size-3" /> IA ativa</Pill>} />
      <Tabs defaultValue="assistant">
        <TabsList>
          <TabsTrigger value="assistant" data-testid="ai-tab-assistant">Assistente gerencial</TabsTrigger>
          {admin && <TabsTrigger value="admin" data-testid="ai-tab-admin">Administrador inteligente</TabsTrigger>}
        </TabsList>
        <TabsContent value="assistant" className="mt-4"><AssistantThread /></TabsContent>
        {admin && <TabsContent value="admin" className="mt-4"><AdminAgent /></TabsContent>}
      </Tabs>
    </div>
  );
}

