import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Ban, BellRing, CalendarClock, FileText, Printer, Undo2, Wallet } from "lucide-react";
import { Empty, Field, PageHeader, Panel, Pill, nativeSelect } from "@/components/common/ui-kit";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { apiGet, apiPatch, apiPost, errorMessage } from "@/lib/api";
import { COMM_LABELS, INSTALLMENT_STATUS, PAYMENT_LABELS, PAYMENT_TYPE_LABELS, SALE_STATUS, fmtDate, fmtDateTime, money, newKey } from "@/lib/format";
import type { Installment, Payment, PaymentIn, PaymentResult, SaleDetail } from "@/lib/types";
import { useCtx } from "@/hooks/useCtx";

type Modal = { kind: "pay" | "reschedule"; inst: Installment } | { kind: "reverse" | "receipt"; pay: Payment } | { kind: "cancel" } | null;

function localToday(): string {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export default function SaleDetailPage() {
  const { id } = useParams();
  const ctx = useCtx();
  const qc = useQueryClient();
  const sale = useQuery({ queryKey: ["sale", id], queryFn: () => apiGet<SaleDetail>(`/sales/${id}`) });
  const [modal, setModal] = useState<Modal>(null);
  const [amount, setAmount] = useState(0);
  const [method, setMethod] = useState("pix");
  const [paidAt, setPaidAt] = useState(localToday());
  const [text, setText] = useState("");
  const [idem, setIdem] = useState(newKey);

  const done = (msg: string) => {
    toast.success(msg);
    setModal(null);
    setText("");
    for (const k of ["sale", "sales", "dashboard", "clients", "client", "products", "audit"]) void qc.invalidateQueries({ queryKey: [k] });
  };
  const onError = (e: unknown) => toast.error(errorMessage(e));
  const pay = useMutation({ mutationFn: (b: PaymentIn) => apiPost<PaymentResult>(`/sales/${id}/payments`, b), onSuccess: (r) => { setIdem(newKey()); done(r.duplicate ? "Pagamento já registrado" : "Pagamento registrado"); }, onError });
  const reverse = useMutation({ mutationFn: (p: { pid: string; reason: string }) => apiPost(`/payments/${p.pid}/reverse`, { reason: p.reason }), onSuccess: () => done("Pagamento estornado"), onError });
  const cancel = useMutation({ mutationFn: (reason: string) => apiPost(`/sales/${id}/cancel`, { reason }), onSuccess: () => done("Venda cancelada"), onError });
  const resched = useMutation({ mutationFn: (p: { iid: string; due: string; reason: string }) => apiPatch(`/sales/${id}/installments/${p.iid}`, { due_date: p.due, reason: p.reason }), onSuccess: () => done("Vencimento alterado"), onError });

  const s = sale.data;
  if (sale.isError) return <Empty testId="sale-not-found" title="Venda não encontrada" action={<Link to="/app/sales" className="text-sky-400">Voltar para vendas</Link>} />;
  if (!s) return <p className="text-slate-500">Carregando…</p>;
  const st = SALE_STATUS[s.display_status];
  const live = s.status !== "cancelled";

  return (
    <div>
      <Link to="/app/sales" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-400 hover:text-white" data-testid="back-to-sales"><ArrowLeft className="size-4" /> Vendas</Link>
      <PageHeader eyebrow={`${PAYMENT_TYPE_LABELS[s.payment_type]} · ${PAYMENT_LABELS[s.payment_method] ?? s.payment_method}`} title={`Venda #${s.number}`}
        subtitle={`${s.client_name} · ${fmtDate(s.date)} · vendedor: ${s.seller_name ?? "—"}`}
        actions={<>
          <Pill tone={st.tone} testId="sale-status-badge">{st.label}</Pill>
          {live && s.balance > 0 && ctx.can("collections.manage") && ctx.moduleOn("collections") && (
            <Link to={`/app/collections?sale=${s.id}`} data-testid="btn-setup-collection" className={buttonVariants({ variant: "outline" })}><BellRing className="size-4" /> Configurar cobrança</Link>
          )}
          {live && ctx.can("sales.cancel") && <Button variant="destructive" data-testid="btn-cancel-sale" onClick={() => setModal({ kind: "cancel" })}><Ban className="size-4" /> Cancelar venda</Button>}
        </>} />

      {s.status === "cancelled" && <div className="mb-4 rounded-xl border border-slate-500/30 bg-slate-500/10 p-3 text-sm text-slate-300" data-testid="sale-cancelled-note">Cancelada em {fmtDateTime(s.cancelled_at)} — motivo: {s.cancel_reason}</div>}

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Panel className="p-4"><p className="text-xs uppercase tracking-wider text-slate-500">Total</p><p className="font-heading text-2xl font-bold text-white" data-testid="sale-detail-total">{money(s.total)}</p>{s.discount > 0 && <p className="text-xs text-slate-500">Desconto {money(s.discount)}</p>}</Panel>
        <Panel className="p-4"><p className="text-xs uppercase tracking-wider text-slate-500">Pago</p><p className="font-heading text-2xl font-bold text-emerald-300" data-testid="sale-detail-paid">{money(s.paid_total)}</p></Panel>
        <Panel className="p-4"><p className="text-xs uppercase tracking-wider text-slate-500">Saldo restante</p><p className="font-heading text-2xl font-bold text-amber-300" data-testid="sale-detail-balance">{money(live ? s.balance : 0)}</p></Panel>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        <div className="space-y-6">
          <Panel className="overflow-hidden">
            <p className="p-4 pb-0 font-heading font-semibold text-white">Parcelas</p>
            <Table>
              <TableHeader><TableRow><TableHead>Nº</TableHead><TableHead>Vencimento</TableHead><TableHead className="text-right">Valor</TableHead><TableHead className="text-right">Pago</TableHead><TableHead className="text-right">Restante</TableHead><TableHead>Situação</TableHead><TableHead /></TableRow></TableHeader>
              <TableBody>
                {s.installments.map((i) => (
                  <TableRow key={i.id} data-testid={`installment-row-${i.number}`}>
                    <TableCell className="text-slate-300">{i.number}/{s.installments.length}</TableCell>
                    <TableCell className="text-slate-300">{fmtDate(i.due_date)}</TableCell>
                    <TableCell className="text-right text-white">{money(i.amount)}</TableCell>
                    <TableCell className="text-right text-emerald-300">{money(i.paid)}</TableCell>
                    <TableCell className="text-right text-amber-300" data-testid={`installment-remaining-${i.number}`}>{money(i.remaining)}</TableCell>
                    <TableCell><Pill tone={INSTALLMENT_STATUS[i.status].tone}>{INSTALLMENT_STATUS[i.status].label}</Pill></TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        {live && i.remaining > 0 && ctx.can("payments.register") && (
                          <Button size="sm" data-testid={`btn-pay-installment-${i.number}`} onClick={() => { setAmount(i.remaining); setMethod(s.payment_method === "store_credit" ? "pix" : s.payment_method); setPaidAt(localToday()); setModal({ kind: "pay", inst: i }); }}>
                            <Wallet className="size-3.5" /> Receber
                          </Button>
                        )}
                        {live && i.remaining > 0 && ctx.can("sales.edit") && (
                          <Button size="icon-sm" variant="ghost" aria-label="Alterar vencimento" data-testid={`btn-reschedule-${i.number}`} onClick={() => { setPaidAt(i.due_date); setModal({ kind: "reschedule", inst: i }); }}><CalendarClock className="size-4" /></Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Panel>

          <Panel className="overflow-hidden">
            <p className="p-4 pb-0 font-heading font-semibold text-white">Itens</p>
            <Table>
              <TableHeader><TableRow><TableHead>Produto</TableHead><TableHead className="text-right">Qtd.</TableHead><TableHead className="text-right">Unitário</TableHead><TableHead className="text-right">Total</TableHead></TableRow></TableHeader>
              <TableBody>
                {s.items.map((it, idx) => (
                  <TableRow key={idx}><TableCell className="text-slate-200">{it.name}</TableCell><TableCell className="text-right text-slate-300">{it.quantity} {it.unit}</TableCell><TableCell className="text-right text-slate-300">{money(it.unit_price)}</TableCell><TableCell className="text-right text-white">{money(it.total)}</TableCell></TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="space-y-1 border-t border-[#1E2E48] p-4 text-sm">
              <div className="flex justify-between text-slate-400"><span>Subtotal</span><span>{money(s.subtotal)}</span></div>
              <div className="flex justify-between text-slate-400"><span>Desconto</span><span>− {money(s.discount)}</span></div>
              <div className="flex justify-between font-semibold text-white"><span>Total</span><span>{money(s.total)}</span></div>
            </div>
          </Panel>
          {s.notes && <Panel className="p-4 text-sm text-slate-300"><FileText className="mb-1 size-4 text-slate-500" />{s.notes}</Panel>}
        </div>

        <div className="space-y-6">
          <Panel className="p-4">
            <p className="mb-1 text-xs uppercase tracking-wider text-slate-500">Cliente</p>
            <p className="font-medium text-slate-100">{s.client_name}</p>
            <p className="mt-2 text-xs text-slate-500">Comunicação desta venda: {s.comm_mode ? COMM_LABELS[s.comm_mode] : "segue a preferência do cliente"}</p>
          </Panel>
          <Panel className="p-4" testId="payments-list">
            <p className="mb-3 font-heading font-semibold text-white">Pagamentos</p>
            {s.payments.length === 0 && <p className="text-sm text-slate-500">Nenhum pagamento registrado.</p>}
            <ul className="space-y-2">
              {s.payments.map((p) => (
                <li key={p.id} className="rounded-lg border border-[#1E2E48] p-3 text-sm" data-testid={`payment-item-${p.id}`}>
                  <div className="flex items-center justify-between">
                    <span className={p.status === "reversed" ? "text-slate-500 line-through" : "font-semibold text-emerald-300"}>{money(p.amount)}</span>
                    <span className="text-xs text-slate-500">parcela {p.installment_number} · {fmtDate(p.paid_at)}</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">{PAYMENT_LABELS[p.method] ?? p.method} · registro manual por {p.registered_by_name}</p>
                  {p.status === "reversed" && <p className="mt-1 text-xs text-rose-300">Estornado: {p.reverse_reason}</p>}
                  {p.status === "confirmed" && (
                    <div className="mt-2 flex gap-1">
                      <Button size="xs" variant="outline" data-testid={`btn-receipt-${p.id}`} onClick={() => setModal({ kind: "receipt", pay: p })}><Printer className="size-3" /> Recibo</Button>
                      {ctx.can("payments.reverse") && <Button size="xs" variant="ghost" data-testid={`btn-reverse-${p.id}`} onClick={() => setModal({ kind: "reverse", pay: p })}><Undo2 className="size-3" /> Estornar</Button>}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </Panel>
          {ctx.can("audit.view") && (
          <Panel className="p-4" testId="sale-history">
            <p className="mb-3 font-heading font-semibold text-white">Histórico de auditoria</p>
            <ol className="relative space-y-3 border-l border-[#26354F] pl-4">
              {s.history.map((h) => (
                <li key={h.id} className="text-sm">
                  <span className="absolute -left-[5px] mt-1.5 size-2.5 rounded-full bg-cyan-400" />
                  <p className="text-slate-200">{h.summary}</p>
                  <p className="text-xs text-slate-500">{fmtDateTime(h.created_at)} · {h.actor_name}</p>
                </li>
              ))}
            </ol>
          </Panel>
          )}
        </div>
      </div>

      <Dialog open={modal !== null} onOpenChange={(o) => !o && setModal(null)}>
        <DialogContent className="sm:max-w-md">
          {modal?.kind === "pay" && (
            <>
              <DialogHeader><DialogTitle>Registrar pagamento · parcela {modal.inst.number}</DialogTitle></DialogHeader>
              <p className="text-sm text-slate-400">Restante da parcela: <b className="text-white">{money(modal.inst.remaining)}</b>. O pagamento afeta somente esta venda.</p>
              <div className="grid gap-3">
                <Field label="Valor recebido (R$)"><Input data-testid="input-payment-amount" type="number" step="0.01" min={0.01} max={modal.inst.remaining} value={amount} onChange={(e) => setAmount(Number(e.target.value))} /></Field>
                <Field label="Forma"><select data-testid="select-payment-method-pay" className={nativeSelect} value={method} onChange={(e) => setMethod(e.target.value)}>{Object.entries(PAYMENT_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
                <Field label="Data do pagamento"><Input data-testid="input-payment-date" type="date" value={paidAt} onChange={(e) => setPaidAt(e.target.value)} /></Field>
                <Field label="Observação"><Input data-testid="input-payment-notes" value={text} onChange={(e) => setText(e.target.value)} /></Field>
              </div>
              <p className="text-xs text-slate-500">Confirme apenas valores efetivamente recebidos. Comprovantes enviados pelo cliente não quitam a dívida automaticamente.</p>
              <DialogFooter>
                <Button data-testid="btn-confirm-payment" disabled={pay.isPending || amount <= 0} onClick={() => pay.mutate({ installment_id: modal.inst.id, amount, method, paid_at: paidAt, notes: text || null, idempotency_key: idem })}>Confirmar recebimento</Button>
              </DialogFooter>
            </>
          )}
          {modal?.kind === "reschedule" && (
            <>
              <DialogHeader><DialogTitle>Alterar vencimento · parcela {modal.inst.number}</DialogTitle></DialogHeader>
              <Field label="Novo vencimento"><Input data-testid="input-reschedule-date" type="date" value={paidAt} onChange={(e) => setPaidAt(e.target.value)} /></Field>
              <Field label="Motivo *"><Input data-testid="input-reschedule-reason" value={text} onChange={(e) => setText(e.target.value)} /></Field>
              <DialogFooter><Button data-testid="btn-confirm-reschedule" disabled={resched.isPending || text.length < 3} onClick={() => resched.mutate({ iid: modal.inst.id, due: paidAt, reason: text })}>Salvar</Button></DialogFooter>
            </>
          )}
          {modal?.kind === "reverse" && (
            <>
              <DialogHeader><DialogTitle>Estornar pagamento de {money(modal.pay.amount)}</DialogTitle></DialogHeader>
              <p className="text-sm text-slate-400">O valor volta ao saldo da parcela {modal.pay.installment_number}. O registro original é mantido na auditoria.</p>
              <Field label="Motivo *"><Input data-testid="input-reverse-reason" value={text} onChange={(e) => setText(e.target.value)} /></Field>
              <DialogFooter><Button variant="destructive" data-testid="btn-confirm-reverse" disabled={reverse.isPending || text.length < 3} onClick={() => reverse.mutate({ pid: modal.pay.id, reason: text })}>Estornar</Button></DialogFooter>
            </>
          )}
          {modal?.kind === "cancel" && (
            <>
              <DialogHeader><DialogTitle>Cancelar venda #{s.number}</DialogTitle></DialogHeader>
              <p className="text-sm text-slate-400">O saldo deixa de ser cobrado e itens com estoque retornam automaticamente. Pagamentos já registrados permanecem no histórico.</p>
              <Field label="Motivo *"><Input data-testid="input-cancel-reason" value={text} onChange={(e) => setText(e.target.value)} /></Field>
              <DialogFooter><Button variant="destructive" data-testid="btn-confirm-cancel" disabled={cancel.isPending || text.length < 3} onClick={() => cancel.mutate(text)}>Confirmar cancelamento</Button></DialogFooter>
            </>
          )}
          {modal?.kind === "receipt" && (
            <>
              <DialogHeader><DialogTitle>Recibo de pagamento</DialogTitle></DialogHeader>
              <div id="receipt" className="space-y-2 rounded-xl border border-[#26354F] bg-white p-5 text-sm text-slate-900" data-testid="receipt-content">
                <p className="font-heading text-lg font-bold">{ctx.data?.company.name}</p>
                {ctx.data?.company.document && <p className="text-xs">CPF/CNPJ {ctx.data.company.document}</p>}
                <p>Recebemos de <b>{s.client_name}</b> a quantia de <b>{money(modal.pay.amount)}</b>, referente à parcela {modal.pay.installment_number}/{s.installments.length} da venda #{s.number}.</p>
                <p>Forma: {PAYMENT_LABELS[modal.pay.method] ?? modal.pay.method} · Data: {fmtDate(modal.pay.paid_at)}</p>
                <p className="text-xs text-slate-500">Código do pagamento: {modal.pay.id}</p>
              </div>
              <DialogFooter><Button data-testid="btn-print-receipt" onClick={() => window.print()}><Printer className="size-4" /> Imprimir</Button></DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
