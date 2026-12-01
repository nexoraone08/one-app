import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { Ban, CheckCircle2, Pencil, Plus } from "lucide-react";
import { Empty, Field, PageHeader, Panel, Pill, nativeSelect } from "@/components/common/ui-kit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { apiGet, apiPost, apiPut, errorMessage } from "@/lib/api";
import { PAYMENT_LABELS, addDays, fmtDate, money } from "@/lib/format";
import type { EntryType, FinanceEntry, FinanceEntryIn, FinanceReport, Payment, Receivable } from "@/lib/types";
import { useCtx } from "@/hooks/useCtx";
import { cn } from "@/lib/utils";

function today(): string {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
function presets(): Record<string, [string, string, string]> {
  const t = today();
  const m0 = `${t.slice(0, 8)}01`;
  const prev = addDays(m0, -1);
  return {
    month: ["Este mês", m0, t], last: ["Mês anterior", `${prev.slice(0, 8)}01`, prev],
    d90: ["Últimos 90 dias", addDays(t, -89), t], year: ["Este ano", `${t.slice(0, 4)}-01-01`, t],
  };
}
const ENTRY_STATUS = { pending: ["Pendente", "info"], paid: ["Pago", "success"], overdue: ["Vencido", "danger"], cancelled: ["Cancelado", "muted"] } as const;

function Stat({ label, value, tone, hint, testId }: { label: string; value: number; tone: string; hint?: string; testId: string }) {
  return (
    <Panel className="p-4" testId={testId}>
      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{label}</p>
      <p className={cn("mt-2 font-heading text-xl font-bold", tone)} data-testid={`${testId}-value`}>{money(value)}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </Panel>
  );
}

function EntryDialog({ open, onOpenChange, initial, type }: { open: boolean; onOpenChange: (o: boolean) => void; initial: FinanceEntry | null; type: EntryType }) {
  const qc = useQueryClient();
  const cats = useQuery({ queryKey: ["finance-cats"], queryFn: () => apiGet<{ expense: string[]; income: string[] }>("/finance/categories"), staleTime: Infinity });
  const blank: FinanceEntryIn = { type, description: "", category: type === "expense" ? "Fornecedores" : "Serviços", amount: 0, due_date: today(), paid: false, method: "pix", notes: "" };
  const [f, setF] = useState<FinanceEntryIn>(blank);
  const [lastOpen, setLastOpen] = useState(false);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) setF(initial ? { ...initial, paid: initial.status === "paid", notes: initial.notes ?? "" } : blank);
  }
  const save = useMutation({
    mutationFn: (b: FinanceEntryIn) => (initial ? apiPut(`/finance/entries/${initial.id}`, b) : apiPost("/finance/entries", b)),
    onSuccess: () => { toast.success("Lançamento salvo"); void qc.invalidateQueries({ queryKey: ["finance"] }); onOpenChange(false); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const kind = f.type === "expense" ? "despesa" : "receita";
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>{initial ? `Editar ${kind}` : `Nova ${kind}`}</DialogTitle></DialogHeader>
        <form id="entry-form" className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate({ ...f, notes: f.notes || null, paid_at: f.paid ? f.paid_at || today() : null }); }}>
          <div className="sm:col-span-2"><Field label="Descrição *"><Input data-testid="entry-description-input" required minLength={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field></div>
          <Field label="Categoria">
            <select data-testid="entry-category-select" className={nativeSelect} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
              {(f.type === "expense" ? cats.data?.expense : cats.data?.income)?.map((c) => <option key={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Valor (R$) *"><Input data-testid="entry-amount-input" type="number" step="0.01" min={0.01} required value={f.amount || ""} onChange={(e) => setF({ ...f, amount: Number(e.target.value) })} /></Field>
          <Field label="Vencimento"><Input data-testid="entry-due-input" type="date" value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} /></Field>
          <Field label="Forma"><select data-testid="entry-method-select" className={nativeSelect} value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{Object.entries(PAYMENT_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          {!initial && (
            <label className="flex items-center gap-2 text-sm text-slate-300 sm:col-span-2">
              <input data-testid="entry-paid-checkbox" type="checkbox" className="accent-blue-600" checked={f.paid} onChange={(e) => setF({ ...f, paid: e.target.checked })} /> Já {f.type === "expense" ? "paga" : "recebida"}
            </label>
          )}
          {!initial && f.paid && (
            <Field label={f.type === "expense" ? "Pago em" : "Recebido em"}><Input data-testid="entry-paid-at-input" type="date" max={today()} value={f.paid_at || today()} onChange={(e) => setF({ ...f, paid_at: e.target.value })} /></Field>
          )}
          <div className="sm:col-span-2"><Field label="Observações"><Input data-testid="entry-notes-input" value={f.notes ?? ""} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field></div>
        </form>
        <DialogFooter><Button type="submit" form="entry-form" data-testid="entry-submit-btn" disabled={save.isPending}>Salvar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function Finance() {
  const ctx = useCtx();
  const qc = useQueryClient();
  const P = presets();
  const [preset, setPreset] = useState("month");
  const [range, setRange] = useState<[string, string]>([P.month[1], P.month[2]]);
  const [entryType, setEntryType] = useState<EntryType>("expense");
  const [entryFilter, setEntryFilter] = useState("");
  const [recvFilter, setRecvFilter] = useState<"open" | "overdue" | "upcoming" | "received">("open");
  const [dialog, setDialog] = useState<{ type: EntryType; entry: FinanceEntry | null } | null>(null);
  const group = preset === "year" ? "month" : "day";
  const report = useQuery({ queryKey: ["finance", "report", range, group], queryFn: () => apiGet<FinanceReport>(`/finance/report?date_from=${range[0]}&date_to=${range[1]}&group=${group}`) });
  const entries = useQuery({ queryKey: ["finance", "entries", entryType, entryFilter], queryFn: () => apiGet<FinanceEntry[]>(`/finance/entries?type=${entryType}${entryFilter ? `&status=${entryFilter}` : ""}`) });
  const recv = useQuery({ queryKey: ["finance", "recv", recvFilter], queryFn: () => apiGet<(Receivable | Payment)[]>(`/finance/receivables?status=${recvFilter}`) });
  const onError = (e: unknown) => toast.error(errorMessage(e));
  const refresh = () => void qc.invalidateQueries({ queryKey: ["finance"] });
  const pay = useMutation({ mutationFn: (id: string) => apiPost(`/finance/entries/${id}/pay`, { method: "pix" }), onSuccess: () => { toast.success("Baixa registrada"); refresh(); }, onError });
  const cancel = useMutation({ mutationFn: (p: { id: string; reason: string }) => apiPost(`/finance/entries/${p.id}/cancel`, { reason: p.reason }), onSuccess: () => { toast.success("Lançamento cancelado"); refresh(); }, onError });
  const r = report.data;
  const manage = ctx.can("finance.manage");

  return (
    <div>
      <PageHeader eyebrow="Gestão & Controle" title="Financeiro" subtitle="Faturamento, recebimentos e lucro separados. Valores calculados a partir das vendas, pagamentos e lançamentos reais."
        actions={manage && <>
          <Button variant="outline" data-testid="btn-new-income" onClick={() => setDialog({ type: "income", entry: null })}><Plus className="size-4" /> Receita</Button>
          <Button data-testid="btn-new-expense" onClick={() => setDialog({ type: "expense", entry: null })}><Plus className="size-4" /> Despesa</Button>
        </>} />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {Object.entries(P).map(([k, [label, a, b]]) => (
          <button key={k} data-testid={`period-${k}`} onClick={() => { setPreset(k); setRange([a, b]); }}
            className={cn("rounded-full border px-3 py-1 text-sm transition-colors duration-150", preset === k ? "border-blue-500 bg-blue-600/20 text-white" : "border-[#26354F] text-slate-400 hover:text-white")}>{label}</button>
        ))}
        <div className="flex items-center gap-1.5">
          <Input data-testid="period-from" type="date" className="h-8 w-36" value={range[0]} onChange={(e) => { setPreset("custom"); setRange([e.target.value, range[1]]); }} />
          <span className="text-slate-500">até</span>
          <Input data-testid="period-to" type="date" className="h-8 w-36" value={range[1]} onChange={(e) => { setPreset("custom"); setRange([range[0], e.target.value]); }} />
        </div>
      </div>

      <Tabs defaultValue="summary">
        <TabsList>
          <TabsTrigger value="summary" data-testid="finance-tab-summary">Resumo & fluxo de caixa</TabsTrigger>
          <TabsTrigger value="receivables" data-testid="finance-tab-receivables">Contas a receber</TabsTrigger>
          <TabsTrigger value="entries" data-testid="finance-tab-entries">Despesas & receitas</TabsTrigger>
        </TabsList>

        <TabsContent value="summary" className="mt-4 space-y-6">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Stat testId="fin-billed" label="Faturamento (vendas)" value={r?.billed ?? 0} tone="text-cyan-300" hint={`${r?.sales_count ?? 0} venda(s) · descontos ${money(r?.discounts)}`} />
            <Stat testId="fin-received" label="Recebido de vendas" value={r?.received_sales ?? 0} tone="text-emerald-300" />
            <Stat testId="fin-other-income" label="Outras receitas recebidas" value={r?.other_income ?? 0} tone="text-emerald-300" />
            <Stat testId="fin-expenses" label="Despesas pagas" value={r?.expenses_paid ?? 0} tone="text-rose-300" hint={`${money(r?.expenses_pending)} pendente(s) no período`} />
            <Stat testId="fin-cash-net" label="Saldo de caixa do período" value={r?.cash_net ?? 0} tone={(r?.cash_net ?? 0) >= 0 ? "text-white" : "text-rose-300"} hint="Entradas − saídas efetivas" />
            <Stat testId="fin-gross" label="Lucro bruto estimado" value={r?.gross_profit ?? 0} tone="text-white" hint="Faturamento − custo dos produtos" />
            <Stat testId="fin-recovered" label="Recuperado em cobranças" value={r?.recovered_total ?? 0} tone="text-cyan-300" hint={`${r?.recovered_count ?? 0} venda(s) pagas após cobrança enviada`} />
            <Stat testId="fin-profit" label="Lucro estimado" value={r?.estimated_profit ?? 0} tone={(r?.estimated_profit ?? 0) >= 0 ? "text-violet-300" : "text-rose-300"} hint="Lucro bruto − despesas do período + outras receitas" />
          </div>
          <Panel className="p-5" testId="cashflow-chart">
            <p className="mb-4 font-heading font-semibold text-white">Fluxo de caixa</p>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={r?.series ?? []}>
                  <CartesianGrid stroke="#1E2E48" vertical={false} />
                  <XAxis dataKey="period" stroke="#64748B" fontSize={11} tickFormatter={(v: string) => (v.length === 10 ? v.slice(8) : v.slice(5))} />
                  <YAxis stroke="#64748B" fontSize={11} width={60} />
                  <Tooltip contentStyle={{ background: "#172235", border: "1px solid #26354F", borderRadius: 10 }} formatter={(value: number, name: string) => [money(value), name]} />
                  <Bar dataKey="inflow" name="Entradas" fill="#34D399" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="outflow" name="Saídas" fill="#F87171" radius={[4, 4, 0, 0]} />
                  <Line dataKey="balance" name="Saldo acumulado" stroke="#06B6D4" strokeWidth={2} dot={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </Panel>
          <Panel className="p-5" testId="recovered-panel">
            <p className="font-heading font-semibold text-white">Recuperado após cobranças enviadas</p>
            <p className="mb-3 text-xs text-slate-500">Pagamentos registrados no período a partir da data da primeira cobrança enviada de cada venda.</p>
            {!r?.recovered_by_sale.length ? <p className="text-sm text-slate-500">Nenhum valor recuperado no período.</p> : (
              <ul className="divide-y divide-[#1E2E48] text-sm">
                {r.recovered_by_sale.map((x) => (
                  <li key={x.sale_id} className="flex flex-wrap items-center justify-between gap-2 py-2" data-testid={`recovered-row-${x.sale_number}`}>
                    <Link to={`/app/sales/${x.sale_id}`} className="text-slate-200 hover:text-white">#{x.sale_number} · {x.client_name}</Link>
                    <span className="text-xs text-slate-500">{x.messages_sent} cobrança(s) enviada(s) desde {fmtDate(x.first_message)} · {x.payments} pagamento(s)</span>
                    <span className="font-semibold text-cyan-300">{money(x.recovered)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <div className="grid gap-6 lg:grid-cols-2 xl:grid-cols-4">
            {([["Clientes que mais compraram", r?.top_clients.map((c) => [c.name, c.total, `${c.count} venda(s)`])], ["Produtos mais vendidos", r?.top_products.map((p) => [p.name, p.total, `${p.quantity} un`])],
              ["Vendas por funcionário", r?.by_seller.map((s) => [s.name, s.total, `${s.count} venda(s)`])], ["Despesas por categoria", r?.expenses_by_category.map((c) => [c.category, c.total, ""])]] as const).map(([title, rows]) => (
              <Panel key={title} className="p-4">
                <p className="mb-3 font-heading text-sm font-semibold text-white">{title}</p>
                {!rows?.length && <p className="text-sm text-slate-500">Sem dados no período.</p>}
                <ul className="space-y-1.5 text-sm">{rows?.map(([n, v, h]) => <li key={String(n)} className="flex justify-between gap-2"><span className="truncate text-slate-300">{n} <span className="text-xs text-slate-500">{h}</span></span><span className="shrink-0 text-white">{money(Number(v))}</span></li>)}</ul>
              </Panel>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="receivables" className="mt-4">
          <div className="mb-3 flex flex-wrap gap-1.5">
            {([["open", "A receber"], ["overdue", "Vencidas"], ["upcoming", "A vencer"], ["received", "Recebidas"]] as const).map(([k, l]) => (
              <button key={k} data-testid={`recv-filter-${k}`} onClick={() => setRecvFilter(k)} className={cn("rounded-full border px-3 py-1 text-sm transition-colors duration-150", recvFilter === k ? "border-blue-500 bg-blue-600/20 text-white" : "border-[#26354F] text-slate-400 hover:text-white")}>{l}</button>
            ))}
          </div>
          {recv.data?.length === 0 ? <Empty title="Nada por aqui" /> : (
            <Panel className="overflow-hidden">
              <Table>
                <TableHeader><TableRow><TableHead>Cliente</TableHead><TableHead>Venda</TableHead><TableHead>{recvFilter === "received" ? "Pago em" : "Vencimento"}</TableHead><TableHead className="text-right">{recvFilter === "received" ? "Valor" : "Restante"}</TableHead></TableRow></TableHeader>
                <TableBody>
                  {recv.data?.map((x) => "remaining" in x ? (
                    <TableRow key={x.installment_id} data-testid={`recv-row-${x.installment_id}`}>
                      <TableCell className="text-slate-200">{x.client_name}</TableCell>
                      <TableCell><Link className="text-sky-400 hover:text-sky-300" to={`/app/sales/${x.sale_id}`}>#{x.number} · parcela {x.installment_number}</Link></TableCell>
                      <TableCell className={x.overdue ? "text-rose-300" : "text-slate-300"}>{fmtDate(x.due_date)}</TableCell>
                      <TableCell className="text-right font-semibold text-amber-300">{money(x.remaining)}</TableCell>
                    </TableRow>
                  ) : (
                    <TableRow key={x.id}>
                      <TableCell className="text-slate-200">{x.client_name}</TableCell>
                      <TableCell><Link className="text-sky-400" to={`/app/sales/${x.sale_id}`}>#{x.sale_number} · parcela {x.installment_number}</Link></TableCell>
                      <TableCell className="text-slate-300">{fmtDate(x.paid_at)}</TableCell>
                      <TableCell className="text-right font-semibold text-emerald-300">{money(x.amount)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Panel>
          )}
        </TabsContent>

        <TabsContent value="entries" className="mt-4">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <select data-testid="entries-type-select" className={`${nativeSelect} w-40`} value={entryType} onChange={(e) => setEntryType(e.target.value as EntryType)}><option value="expense">Despesas</option><option value="income">Receitas avulsas</option></select>
            <select data-testid="entries-status-select" className={`${nativeSelect} w-40`} value={entryFilter} onChange={(e) => setEntryFilter(e.target.value)}><option value="">Todas</option><option value="pending">Pendentes</option><option value="overdue">Vencidas</option><option value="paid">Pagas</option><option value="cancelled">Canceladas</option></select>
          </div>
          {entries.data?.length === 0 ? <Empty testId="entries-empty" title="Nenhum lançamento" hint="Registre aluguel, fornecedores, salários e outras despesas para ver o lucro estimado real." /> : (
            <Panel className="overflow-hidden">
              <Table>
                <TableHeader><TableRow><TableHead>Descrição</TableHead><TableHead className="hidden md:table-cell">Categoria</TableHead><TableHead>Vencimento</TableHead><TableHead className="text-right">Valor</TableHead><TableHead>Situação</TableHead><TableHead /></TableRow></TableHeader>
                <TableBody>
                  {entries.data?.map((e) => (
                    <TableRow key={e.id} data-testid={`entry-row-${e.id}`}>
                      <TableCell className="text-slate-200">{e.description}</TableCell>
                      <TableCell className="hidden text-slate-400 md:table-cell">{e.category}</TableCell>
                      <TableCell className="text-slate-300">{fmtDate(e.due_date)}{e.paid_at && <span className="block text-xs text-slate-500">pago {fmtDate(e.paid_at)}</span>}</TableCell>
                      <TableCell className={cn("text-right font-semibold", e.type === "expense" ? "text-rose-300" : "text-emerald-300")}>{money(e.amount)}</TableCell>
                      <TableCell><Pill tone={ENTRY_STATUS[e.display_status][1]}>{ENTRY_STATUS[e.display_status][0]}</Pill></TableCell>
                      <TableCell className="text-right">
                        {manage && e.status !== "cancelled" && (
                          <div className="flex justify-end gap-1">
                            {e.status === "pending" && <Button size="icon-sm" variant="ghost" aria-label="Dar baixa" data-testid={`entry-pay-btn-${e.id}`} onClick={() => pay.mutate(e.id)}><CheckCircle2 className="size-4 text-emerald-300" /></Button>}
                            <Button size="icon-sm" variant="ghost" aria-label="Editar" data-testid={`entry-edit-btn-${e.id}`} onClick={() => setDialog({ type: e.type, entry: e })}><Pencil className="size-4" /></Button>
                            <Button size="icon-sm" variant="ghost" aria-label="Cancelar" data-testid={`entry-cancel-btn-${e.id}`} onClick={() => { const reason = prompt("Motivo do cancelamento:"); if (reason && reason.length >= 3) cancel.mutate({ id: e.id, reason }); }}><Ban className="size-4 text-rose-300" /></Button>
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Panel>
          )}
        </TabsContent>
      </Tabs>
      <EntryDialog open={dialog !== null} onOpenChange={(o) => !o && setDialog(null)} initial={dialog?.entry ?? null} type={dialog?.type ?? "expense"} />
    </div>
  );
}
