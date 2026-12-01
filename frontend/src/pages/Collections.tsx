import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarDays, Check, ChevronLeft, ChevronRight, MessageCircle, Pause, Pencil, Play, Plus, ShieldAlert, X } from "lucide-react";
import { Empty, Field, PageHeader, Panel, Pill, nativeSelect } from "@/components/common/ui-kit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { apiGet, apiPatch, apiPost, errorMessage } from "@/lib/api";
import { fmtDate, fmtDateTime, money, waLink, type Tone } from "@/lib/format";
import type { CollectionCalendar, CollectionMessage, CollectionRule, CollectionRuleIn, CollectionRuleUpdate, Frequency, Sale } from "@/lib/types";
import { useCtx } from "@/hooks/useCtx";
import { cn } from "@/lib/utils";

const MSG: Record<string, [string, Tone]> = {
  queued_manual: ["Na fila (envio manual)", "warning"], sent_manual: ["Enviada", "success"], dismissed: ["Descartada", "muted"],
  blocked: ["Bloqueada", "danger"], failed: ["Falha", "danger"], expired: ["Expirada", "muted"],
};
const RULE: Record<string, [string, Tone]> = { active: ["Ativa", "success"], paused: ["Pausada", "warning"], cancelled: ["Cancelada", "muted"], completed: ["Encerrada", "info"] };
const FREQS: [Frequency, string][] = [["daily", "Diária"], ["every_2", "A cada 2 dias"], ["every_3", "A cada 3 dias"], ["weekly", "Semanal"], ["custom", "Personalizada"]];

function today(): string {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function RuleDialog({ open, onClose, rule, presetSale }: { open: boolean; onClose: () => void; rule: CollectionRule | null; presetSale: string | null }) {
  const qc = useQueryClient();
  const sales = useQuery({ queryKey: ["sales", "collectable"], queryFn: () => apiGet<Sale[]>("/sales"), enabled: open && !rule });
  const blank: CollectionRuleIn = { sale_id: presetSale ?? "", start_date: today(), send_time: "09:00", frequency: "every_3", custom_days: null, max_messages: 5, tolerance_days: 0, template: null };
  const [f, setF] = useState<CollectionRuleIn>(blank);
  const [lastOpen, setLastOpen] = useState(false);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) setF(rule ? { ...rule, sale_id: rule.sale_id } : blank);
  }
  const save = useMutation({
    mutationFn: () => {
      const body = { ...f, custom_days: f.frequency === "custom" ? f.custom_days : null, template: f.template || null };
      if (rule) {
        const { sale_id: _ignored, ...upd } = body;
        return apiPatch<CollectionRule>(`/collections/rules/${rule.id}`, upd as CollectionRuleUpdate);
      }
      return apiPost<CollectionRule>("/collections/rules", body);
    },
    onSuccess: (r) => {
      toast.success(r.current_check && r.current_check !== "ok" && r.current_reason ? `Cobrança salva. Atenção: ${r.current_reason}` : "Cobrança salva");
      void qc.invalidateQueries({ queryKey: ["collections"] });
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const open_sales = (sales.data ?? []).filter((s) => s.status === "open" || s.status === "partial");
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>{rule ? `Editar cobrança · venda #${rule.sale_number}` : "Nova cobrança"}</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          {!rule && (
            <div className="sm:col-span-2">
              <Field label="Venda / dívida *">
                <select data-testid="rule-sale-select" className={nativeSelect} value={f.sale_id} onChange={(e) => setF({ ...f, sale_id: e.target.value })}>
                  <option value="">Selecione…</option>
                  {open_sales.map((s) => <option key={s.id} value={s.id}>#{s.number} · {s.client_name} · saldo {money(s.balance)}{s.is_overdue ? " · em atraso" : ""}</option>)}
                </select>
              </Field>
            </div>
          )}
          <Field label="Iniciar cobranças em *" hint="Nunca será enviada antes desta data"><Input data-testid="rule-start-input" type="date" min={today()} value={f.start_date} onChange={(e) => setF({ ...f, start_date: e.target.value })} /></Field>
          <Field label="Horário de início"><Input data-testid="rule-time-input" type="time" value={f.send_time} onChange={(e) => setF({ ...f, send_time: e.target.value })} /></Field>
          <Field label="Frequência">
            <select data-testid="rule-frequency-select" className={nativeSelect} value={f.frequency} onChange={(e) => setF({ ...f, frequency: e.target.value as Frequency })}>
              {FREQS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
          {f.frequency === "custom" ? (
            <Field label="A cada quantos dias"><Input data-testid="rule-custom-days-input" type="number" min={1} max={60} value={f.custom_days ?? ""} onChange={(e) => setF({ ...f, custom_days: Number(e.target.value) })} /></Field>
          ) : <div />}
          <Field label="Limite de mensagens"><Input data-testid="rule-max-input" type="number" min={1} max={60} value={f.max_messages} onChange={(e) => setF({ ...f, max_messages: Number(e.target.value) })} /></Field>
          <Field label="Tolerância após vencimento (dias)"><Input data-testid="rule-tolerance-input" type="number" min={0} max={60} value={f.tolerance_days} onChange={(e) => setF({ ...f, tolerance_days: Number(e.target.value) })} /></Field>
          <div className="sm:col-span-2">
            <Field label="Mensagem (opcional)" hint="Variáveis: {cliente} {empresa} {venda} {valor_vencido} {saldo} {vencimento}. Vazio = modelo padrão.">
              <Textarea data-testid="rule-template-input" value={f.template ?? ""} onChange={(e) => setF({ ...f, template: e.target.value })} />
            </Field>
          </div>
        </div>
        <p className="text-xs text-slate-500">Só é cobrado quando houver parcela vencida além da tolerância. Bloqueio geral, cliente "não enviar" ou "somente manual" impedem a mensagem. Domingos/feriados e janela de horário seguem as Configurações.</p>
        <DialogFooter><Button data-testid="rule-submit-btn" disabled={save.isPending || !f.sale_id} onClick={() => save.mutate()}>Salvar cobrança</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CalendarView() {
  const [month, setMonth] = useState(today().slice(0, 7));
  const cal = useQuery({ queryKey: ["collections", "calendar", month], queryFn: () => apiGet<CollectionCalendar>(`/collections/calendar?month=${month}`) });
  const shift = (n: number) => { const [y, m] = month.split("-").map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); setMonth(d.toISOString().slice(0, 7)); };
  const lead = cal.data ? new Date(`${cal.data.days[0].date}T12:00:00`).getDay() : 0;
  return (
    <div>
      <div className="mb-3 flex items-center gap-2">
        <Button size="icon-sm" variant="outline" aria-label="Mês anterior" data-testid="cal-prev" onClick={() => shift(-1)}><ChevronLeft className="size-4" /></Button>
        <p className="w-40 text-center font-heading font-semibold capitalize text-white" data-testid="cal-month">{new Date(`${month}-15T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" })}</p>
        <Button size="icon-sm" variant="outline" aria-label="Próximo mês" data-testid="cal-next" onClick={() => shift(1)}><ChevronRight className="size-4" /></Button>
        <div className="ml-auto hidden gap-3 text-xs text-slate-400 sm:flex">
          <span className="flex items-center gap-1"><span className="size-2 rounded-full bg-cyan-400" /> Prevista</span>
          <span className="flex items-center gap-1"><span className="size-2 rounded-full bg-emerald-400" /> Enviada</span>
          <span className="flex items-center gap-1"><span className="size-2 rounded-full bg-amber-400" /> Na fila</span>
          <span className="flex items-center gap-1"><span className="size-2 rounded-full bg-rose-400" /> Falha/bloqueio</span>
        </div>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold uppercase tracking-wider text-slate-500">{["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((d) => <div key={d}>{d}</div>)}</div>
      <div className="mt-1 grid grid-cols-7 gap-1">
        {Array.from({ length: lead }).map((_, i) => <div key={`l${i}`} />)}
        {cal.data?.days.map((d) => (
          <div key={d.date} data-testid={`cal-day-${d.date}`} className={cn("min-h-20 rounded-lg border p-1.5 text-left", d.holiday ? "border-[#1E2E48] bg-[#0B0F19]/60" : "border-[#1E2E48] bg-[#131D2E]", d.date === today() && "border-blue-500")}>
            <p className={cn("text-xs", d.holiday ? "text-slate-600" : "text-slate-400")}>{Number(d.date.slice(8))}{d.holiday && <span className="ml-1 text-[9px]">sem envio</span>}</p>
            <div className="mt-1 space-y-0.5">
              {d.scheduled.map((s) => <Link key={s.rule_id} to={`/app/sales/${s.sale_id}`} className="block truncate rounded bg-cyan-500/15 px-1 text-[10px] text-cyan-200">{s.send_time} {s.client_name}</Link>)}
              {d.messages.map((m) => <p key={m.id} className={cn("truncate rounded px-1 text-[10px]", m.status === "sent_manual" ? "bg-emerald-500/15 text-emerald-200" : m.status === "queued_manual" ? "bg-amber-500/15 text-amber-200" : ["blocked", "failed"].includes(m.status) ? "bg-rose-500/15 text-rose-200" : "bg-slate-500/15 text-slate-300")}>{m.client_name}</p>)}
            </div>
          </div>
        ))}
      </div>
      {cal.data && cal.data.paused.length > 0 && <p className="mt-3 text-sm text-amber-200" data-testid="cal-paused">Pausadas: {cal.data.paused.map((p) => `#${p.sale_number} ${p.client_name}`).join(" · ")}</p>}
    </div>
  );
}

export default function Collections() {
  const ctx = useCtx();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [dialog, setDialog] = useState<{ rule: CollectionRule | null } | null>(params.get("sale") ? { rule: null } : null);
  const rules = useQuery({ queryKey: ["collections", "rules"], queryFn: () => apiGet<CollectionRule[]>("/collections/rules") });
  const msgs = useQuery({ queryKey: ["collections", "messages"], queryFn: () => apiGet<CollectionMessage[]>("/collections/messages") });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["collections"] });
  const onError = (e: unknown) => { toast.error(errorMessage(e)); refresh(); };
  const act = useMutation({ mutationFn: (p: { id: string; action: "sent" | "dismiss" }) => apiPost(`/collections/messages/${p.id}/${p.action}`), onSuccess: (_d, p) => { toast.success(p.action === "sent" ? "Envio registrado" : "Mensagem descartada"); refresh(); }, onError });
  const setStatus = useMutation({ mutationFn: (p: { id: string; status: "active" | "paused" | "cancelled" }) => apiPatch(`/collections/rules/${p.id}`, { status: p.status }), onSuccess: () => { toast.success("Cobrança atualizada"); refresh(); }, onError });
  // Re-validate on the server right before opening WhatsApp: current balance, pauses and blocks.
  const openWa = async (id: string) => {
    const w = window.open("", "_blank");
    if (w) w.opener = null;
    const fresh = await msgs.refetch();
    void qc.invalidateQueries({ queryKey: ["collections", "rules"] });
    const cur = fresh.data?.find((x) => x.id === id);
    const link = cur?.status === "queued_manual" ? waLink(cur.phone, cur.text ?? "") : null;
    if (link && w) { w.location.href = link; return; }
    w?.close();
    if (link) { window.location.href = link; return; }
    toast.error(cur ? `Envio bloqueado: ${cur.reason ?? "cobrança não está mais elegível"}` : "Mensagem não está mais na fila");
  };
  const queue = useMemo(() => (msgs.data ?? []).filter((m) => m.status === "queued_manual"), [msgs.data]);
  const manage = ctx.can("collections.manage");
  const block = ctx.data?.settings.messaging_block;

  return (
    <div>
      <PageHeader eyebrow="Gestão & Controle" title="Cobranças & Bloqueios" subtitle="Cobranças configuradas por venda. Bloqueios de comunicação têm prioridade sobre qualquer agendamento."
        actions={manage && <Button data-testid="btn-new-rule" onClick={() => setDialog({ rule: null })}><Plus className="size-4" /> Nova cobrança</Button>} />
      {block && <div data-testid="collections-block-banner" className="mb-4 flex items-center gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-sm text-rose-200"><ShieldAlert className="size-4" /> Bloqueio geral ativo: nenhuma cobrança será gerada ou enviada. Altere em Configurações.</div>}
      <div className="mb-4 rounded-xl border border-amber-400/20 bg-amber-400/5 p-3 text-xs text-amber-100/80">WhatsApp Business oficial: <b>pendente de configuração</b>. No horário agendado a mensagem entra na fila abaixo; você abre o WhatsApp com o texto pronto e confirma o envio. Nada é enviado automaticamente.</div>

      <Tabs defaultValue="queue">
        <TabsList>
          <TabsTrigger value="queue" data-testid="col-tab-queue">Fila de envio {queue.length > 0 && <span className="ml-1 rounded-full bg-amber-400/20 px-1.5 text-[10px] text-amber-200">{queue.length}</span>}</TabsTrigger>
          <TabsTrigger value="rules" data-testid="col-tab-rules">Cobranças</TabsTrigger>
          <TabsTrigger value="calendar" data-testid="col-tab-calendar"><CalendarDays className="size-3.5" /> Calendário</TabsTrigger>
          <TabsTrigger value="history" data-testid="col-tab-history">Histórico</TabsTrigger>
        </TabsList>

        <TabsContent value="queue" className="mt-4 space-y-3">
          {queue.length === 0 && <Empty testId="queue-empty" title="Nenhuma mensagem na fila" hint="As mensagens aparecem aqui no dia e horário configurados, somente para clientes em 'cobrança automática' com parcelas vencidas." />}
          {queue.map((m) => {
            const link = waLink(m.phone, m.text ?? "");
            return (
              <Panel key={m.id} className="p-4" testId={`queue-item-${m.id}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium text-slate-100">{m.client_name} · <Link to={`/app/sales/${m.sale_id}`} className="text-sky-400">venda #{m.sale_number}</Link></p>
                  <span className="text-xs text-slate-500">{fmtDate(m.run_date)} · {m.phone}</span>
                </div>
                <p className="mt-2 rounded-lg bg-[#0B0F19] p-3 text-sm text-slate-300" data-testid={`queue-text-${m.id}`}>{m.text}</p>
                {manage && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {link && <button type="button" onClick={() => void openWa(m.id)} data-testid={`queue-open-wa-${m.id}`} className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-emerald-400/30 px-2.5 text-sm text-emerald-300 transition-colors duration-150 hover:bg-emerald-500/10"><MessageCircle className="size-4" /> Abrir WhatsApp</button>}
                    <Button size="sm" data-testid={`queue-mark-sent-${m.id}`} disabled={act.isPending} onClick={() => act.mutate({ id: m.id, action: "sent" })}><Check className="size-4" /> Marcar como enviada</Button>
                    <Button size="sm" variant="ghost" data-testid={`queue-dismiss-${m.id}`} disabled={act.isPending} onClick={() => act.mutate({ id: m.id, action: "dismiss" })}><X className="size-4" /> Descartar</Button>
                  </div>
                )}
              </Panel>
            );
          })}
        </TabsContent>

        <TabsContent value="rules" className="mt-4 space-y-2">
          {rules.data?.length === 0 && <Empty testId="rules-empty" title="Nenhuma cobrança configurada" hint="Crie uma cobrança para uma venda em aberto, escolhendo a data de início, horário e frequência." />}
          {rules.data?.map((r) => (
            <Panel key={r.id} className="flex flex-col gap-3 p-4 md:flex-row md:items-center" testId={`rule-row-${r.id}`}>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Link to={`/app/sales/${r.sale_id}`} className="font-medium text-slate-100 hover:text-white">#{r.sale_number} · {r.client_name}</Link>
                  <Pill tone={RULE[r.status][1]} testId={`rule-status-${r.id}`}>{RULE[r.status][0]}</Pill>
                  {r.status === "active" && r.current_check === "blocked" && <Pill tone="danger">{r.current_reason}</Pill>}
                  {r.status === "active" && r.current_check === "wait" && <Pill tone="muted">Aguardando vencimento</Pill>}
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {r.frequency_label}{r.frequency === "custom" && ` (${r.custom_days} dias)`} às {r.send_time} · início {fmtDate(r.start_date)} · tolerância {r.tolerance_days}d ·
                  {" "}{r.messages_generated}/{r.max_messages} geradas · {r.messages_sent} enviadas
                  {r.status === "active" && ` · próxima ${fmtDate(r.next_run_date)}`}{r.stop_reason && ` · ${r.stop_reason}`}
                </p>
              </div>
              {manage && (r.status === "active" || r.status === "paused") && (
                <div className="flex gap-1">
                  {r.status === "active"
                    ? <Button size="sm" variant="outline" data-testid={`rule-pause-${r.id}`} onClick={() => setStatus.mutate({ id: r.id, status: "paused" })}><Pause className="size-3.5" /> Pausar</Button>
                    : <Button size="sm" variant="outline" data-testid={`rule-resume-${r.id}`} onClick={() => setStatus.mutate({ id: r.id, status: "active" })}><Play className="size-3.5" /> Reativar</Button>}
                  <Button size="icon-sm" variant="ghost" aria-label="Editar" data-testid={`rule-edit-${r.id}`} onClick={() => setDialog({ rule: r })}><Pencil className="size-4" /></Button>
                  <Button size="icon-sm" variant="ghost" aria-label="Cancelar cobrança" data-testid={`rule-cancel-${r.id}`} onClick={() => confirm("Cancelar esta cobrança?") && setStatus.mutate({ id: r.id, status: "cancelled" })}><X className="size-4 text-rose-300" /></Button>
                </div>
              )}
            </Panel>
          ))}
        </TabsContent>

        <TabsContent value="calendar" className="mt-4"><CalendarView /></TabsContent>

        <TabsContent value="history" className="mt-4">
          <Panel className="divide-y divide-[#1E2E48]">
            {msgs.data?.length === 0 && <p className="p-4 text-sm text-slate-500">Sem histórico de mensagens.</p>}
            {msgs.data?.map((m) => (
              <div key={m.id} className="flex flex-col gap-1 p-3 sm:flex-row sm:items-center sm:justify-between" data-testid={`history-row-${m.id}`}>
                <div className="min-w-0"><p className="text-sm text-slate-200">{m.client_name} · venda #{m.sale_number} · {fmtDate(m.run_date)}</p>{m.reason && <p className="truncate text-xs text-slate-500">{m.reason}</p>}</div>
                <div className="flex items-center gap-2"><span className="text-xs text-slate-500">{fmtDateTime(m.created_at)}</span><Pill tone={MSG[m.status][1]}>{MSG[m.status][0]}</Pill></div>
              </div>
            ))}
          </Panel>
        </TabsContent>
      </Tabs>
      <RuleDialog open={dialog !== null} rule={dialog?.rule ?? null} presetSale={params.get("sale")}
        onClose={() => { setDialog(null); if (params.has("sale")) setParams({}, { replace: true }); }} />
    </div>
  );
}
