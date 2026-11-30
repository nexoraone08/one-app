import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { Empty, Field, PageHeader, Panel, nativeSelect } from "@/components/common/ui-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { apiGet, apiPost, errorMessage } from "@/lib/api";
import { COMM_LABELS, PAYMENT_LABELS, addDays, addMonths, money, newKey, splitAmount } from "@/lib/format";
import type { Branch, Client, CommMode, PaymentType, Product, Sale, SaleCreate } from "@/lib/types";
import { useCtx } from "@/hooks/useCtx";
import { cn } from "@/lib/utils";

interface Line { key: string; product_id: string; quantity: number; unit_price: number }
interface Inst { amount: number; due_date: string }

function localToday(): string {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export default function NewSale() {
  const ctx = useCtx();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const clients = useQuery({ queryKey: ["clients", "status=active"], queryFn: () => apiGet<Client[]>("/clients?status=active") });
  const products = useQuery({ queryKey: ["products", "active=true"], queryFn: () => apiGet<Product[]>("/products?active=true") });
  const [idemKey] = useState(newKey);
  const [clientId, setClientId] = useState(params.get("client") ?? "");
  const [date, setDate] = useState(localToday());
  const [lines, setLines] = useState<Line[]>([]);
  const [discount, setDiscount] = useState(0);
  const [ptype, setPtype] = useState<PaymentType>("cash");
  const [method, setMethod] = useState("pix");
  const [paidNow, setPaidNow] = useState(true);
  const [count, setCount] = useState(3);
  const [firstDue, setFirstDue] = useState(addMonths(localToday(), 1));
  const [interval, setInterval] = useState<"monthly" | "15" | "7">("monthly");
  const [custom, setCustom] = useState<Inst[] | null>(null);
  const [comm, setComm] = useState<"" | CommMode>("");
  const [notes, setNotes] = useState("");
  const [branchId, setBranchId] = useState("");
  const branches = useQuery({ queryKey: ["branches"], queryFn: () => apiGet<Branch[]>("/branches"), enabled: ctx.moduleOn("branches") });

  const pmap = useMemo(() => new Map((products.data ?? []).map((p) => [p.id, p])), [products.data]);
  const subtotal = lines.reduce((s, l) => s + Math.round(l.unit_price * l.quantity * 100) / 100, 0);
  const total = Math.max(Math.round((subtotal - discount) * 100) / 100, 0);
  const limit = ctx.data?.discount_limit_pct;
  const discountPct = subtotal ? (discount / subtotal) * 100 : 0;

  const generated: Inst[] = useMemo(() => {
    if (ptype === "cash") return [];
    const n = ptype === "deferred" ? 1 : Math.max(1, count);
    const amounts = splitAmount(total, n);
    return amounts.map((amount, i) => ({
      amount,
      due_date: interval === "monthly" ? addMonths(firstDue, i) : addDays(firstDue, i * Number(interval)),
    }));
  }, [ptype, count, total, firstDue, interval]);
  const installments = custom ?? generated;
  const instSum = Math.round(installments.reduce((s, i) => s + i.amount, 0) * 100) / 100;
  const instOk = ptype === "cash" || Math.abs(instSum - total) < 0.01;

  const create = useMutation({
    mutationFn: (body: SaleCreate) => apiPost<Sale>("/sales", body),
    onSuccess: (s) => {
      toast.success(`Venda #${s.number} registrada`);
      void qc.invalidateQueries({ queryKey: ["sales"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
      void qc.invalidateQueries({ queryKey: ["products"] });
      void qc.invalidateQueries({ queryKey: ["clients"] });
      navigate(`/app/sales/${s.id}`, { replace: true });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const addLine = () => {
    const p = products.data?.[0];
    if (!p) return;
    setLines([...lines, { key: newKey(), product_id: p.id, quantity: 1, unit_price: p.price }]);
    setCustom(null);
  };
  const upd = (key: string, patch: Partial<Line>) => { setLines(lines.map((l) => (l.key === key ? { ...l, ...patch } : l))); setCustom(null); };

  const submit = () => {
    if (!clientId) return toast.error("Selecione o cliente");
    if (!lines.length) return toast.error("Adicione ao menos um produto");
    if (!instOk) return toast.error("A soma das parcelas deve ser igual ao total");
    create.mutate({
      client_id: clientId, date, discount, payment_method: method, payment_type: ptype,
      items: lines.map((l) => ({ product_id: l.product_id, quantity: l.quantity, unit_price: l.unit_price })),
      installments: ptype === "cash" ? null : installments, paid_now: ptype === "cash" && paidNow,
      comm_mode: comm || null, notes: notes || null, idempotency_key: idemKey, branch_id: branchId || null,
    });
  };

  if (clients.data?.length === 0 || products.data?.length === 0) {
    return (
      <div>
        <PageHeader title="Nova venda" />
        <Empty testId="new-sale-missing" title="Antes de vender, cadastre"
          hint={`${clients.data?.length === 0 ? "ao menos um cliente" : ""}${clients.data?.length === 0 && products.data?.length === 0 ? " e " : ""}${products.data?.length === 0 ? "ao menos um produto ativo" : ""}.`} />
      </div>
    );
  }

  return (
    <div>
      <PageHeader eyebrow="Vendas & Pedidos" title="Nova venda" subtitle="Escolha o cliente, adicione os itens e defina a condição de pagamento." />
      <div className="grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        <div className="space-y-6">
          <Panel className="grid gap-4 p-5 sm:grid-cols-[1fr_180px]">
            <Field label="1 · Cliente *">
              <select data-testid="select-client-sale" className={nativeSelect} value={clientId} onChange={(e) => setClientId(e.target.value)}>
                <option value="">Selecione…</option>
                {clients.data?.map((c) => <option key={c.id} value={c.id}>{c.name}{c.balance > 0 ? ` · deve ${money(c.balance)}` : ""}</option>)}
              </select>
            </Field>
            {ctx.moduleOn("branches") && (branches.data?.length ?? 0) > 0 && (
              <div className="sm:col-span-2">
                <Field label="Filial / departamento" hint="Itens com estoque saem do estoque da filial escolhida">
                  <select data-testid="select-sale-branch" className={nativeSelect} value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                    <option value="">Sem unidade (estoque geral)</option>
                    {branches.data?.filter((b) => b.active).map((b) => <option key={b.id} value={b.id}>{b.kind === "branch" ? "Filial" : "Depto."} · {b.name}</option>)}
                  </select>
                </Field>
              </div>
            )}
            <Field label="Data da venda"><Input data-testid="input-sale-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          </Panel>

          <Panel className="p-5">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">2 · Itens</p>
              <Button size="sm" variant="outline" data-testid="btn-add-item" onClick={addLine}><Plus className="size-4" /> Adicionar produto</Button>
            </div>
            {lines.length === 0 && <p className="text-sm text-slate-500">Nenhum item adicionado.</p>}
            <div className="space-y-3">
              {lines.map((l, idx) => (
                <div key={l.key} className="grid grid-cols-2 gap-2 rounded-xl border border-[#1E2E48] p-3 sm:grid-cols-[1fr_90px_120px_110px_36px] sm:items-end">
                  <div className="col-span-2 sm:col-span-1">
                    <Field label="Produto">
                      <select data-testid={`item-product-select-${idx}`} className={nativeSelect} value={l.product_id}
                        onChange={(e) => upd(l.key, { product_id: e.target.value, unit_price: pmap.get(e.target.value)?.price ?? 0 })}>
                        {products.data?.map((p) => <option key={p.id} value={p.id}>{p.name}{p.track_stock ? ` (estoque ${p.stock_qty})` : ""}</option>)}
                      </select>
                    </Field>
                  </div>
                  <Field label="Qtd."><Input data-testid={`item-qty-input-${idx}`} type="number" min={0.001} step="any" value={l.quantity} onChange={(e) => upd(l.key, { quantity: Number(e.target.value) })} /></Field>
                  <Field label="Preço unit."><Input data-testid={`item-price-input-${idx}`} type="number" min={0} step="0.01" value={l.unit_price} onChange={(e) => upd(l.key, { unit_price: Number(e.target.value) })} /></Field>
                  <div className="flex h-9 items-center justify-end font-semibold text-white">{money(l.unit_price * l.quantity)}</div>
                  <Button size="icon-sm" variant="ghost" aria-label="Remover item" data-testid={`item-remove-btn-${idx}`} onClick={() => { setLines(lines.filter((x) => x.key !== l.key)); setCustom(null); }}><Trash2 className="size-4" /></Button>
                </div>
              ))}
            </div>
          </Panel>

          <Panel className="space-y-4 p-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">3 · Pagamento</p>
            <div className="flex flex-wrap gap-2">
              {(["cash", "installments", "deferred"] as PaymentType[]).map((t) => (
                <button key={t} data-testid={`payment-type-${t}`} onClick={() => { setPtype(t); setCustom(null); if (t !== "cash") setMethod("store_credit"); }}
                  className={cn("rounded-xl border px-4 py-2 text-sm transition-colors duration-150", ptype === t ? "border-blue-500 bg-blue-600/20 text-white" : "border-[#26354F] text-slate-400 hover:text-white")}>
                  {t === "cash" ? "À vista" : t === "installments" ? "Parcelado" : "A prazo (1 vencimento)"}
                </button>
              ))}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Forma de pagamento">
                <select data-testid="select-payment-method" className={nativeSelect} value={method} onChange={(e) => setMethod(e.target.value)}>
                  {Object.entries(PAYMENT_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </Field>
              {ptype === "cash" && (
                <label className="flex items-center gap-2 self-end pb-2 text-sm text-slate-300">
                  <input data-testid="checkbox-paid-now" type="checkbox" className="accent-blue-600" checked={paidNow} onChange={(e) => setPaidNow(e.target.checked)} /> Pagamento recebido agora
                </label>
              )}
              {ptype === "installments" && <Field label="Nº de parcelas"><Input data-testid="input-installments-count" type="number" min={1} max={48} value={count} onChange={(e) => { setCount(Number(e.target.value)); setCustom(null); }} /></Field>}
              {ptype !== "cash" && <Field label={ptype === "deferred" ? "Vencimento" : "1º vencimento"}><Input data-testid="input-first-due" type="date" value={firstDue} onChange={(e) => { setFirstDue(e.target.value); setCustom(null); }} /></Field>}
              {ptype === "installments" && (
                <Field label="Intervalo">
                  <select data-testid="select-interval" className={nativeSelect} value={interval} onChange={(e) => { setInterval(e.target.value as "monthly" | "15" | "7"); setCustom(null); }}>
                    <option value="monthly">Mensal</option><option value="15">A cada 15 dias</option><option value="7">Semanal</option>
                  </select>
                </Field>
              )}
            </div>
            {ptype !== "cash" && (
              <div className="overflow-hidden rounded-xl border border-[#1E2E48]">
                <table className="w-full text-sm" data-testid="installments-preview">
                  <thead className="bg-[#101827] text-xs uppercase tracking-wider text-slate-500"><tr><th className="p-2 text-left">Parcela</th><th className="p-2 text-left">Vencimento</th><th className="p-2 text-right">Valor</th></tr></thead>
                  <tbody>
                    {installments.map((i, idx) => (
                      <tr key={idx} className="border-t border-[#1E2E48]">
                        <td className="p-2 text-slate-300">{idx + 1}/{installments.length}</td>
                        <td className="p-2"><Input data-testid={`inst-due-${idx}`} type="date" className="h-8" value={i.due_date} onChange={(e) => setCustom(installments.map((x, j) => (j === idx ? { ...x, due_date: e.target.value } : x)))} /></td>
                        <td className="p-2"><Input data-testid={`inst-amount-${idx}`} type="number" step="0.01" min={0.01} className="h-8 text-right" value={i.amount} onChange={(e) => setCustom(installments.map((x, j) => (j === idx ? { ...x, amount: Number(e.target.value) } : x)))} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!instOk && <p className="border-t border-rose-400/30 bg-rose-500/10 p-2 text-xs text-rose-300" data-testid="installments-mismatch">Soma das parcelas {money(instSum)} difere do total {money(total)}.</p>}
              </div>
            )}
          </Panel>
        </div>

        <div className="space-y-4 xl:sticky xl:top-24 xl:self-start">
          <Panel className="space-y-4 p-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Resumo</p>
            <div className="flex justify-between text-sm"><span className="text-slate-400">Subtotal</span><span className="text-white" data-testid="sale-subtotal">{money(subtotal)}</span></div>
            <Field label="Desconto (R$)" hint={limit != null ? `Seu limite autorizado: ${limit}% do subtotal` : undefined}>
              <Input data-testid="input-discount" type="number" min={0} step="0.01" value={discount} onChange={(e) => { setDiscount(Number(e.target.value)); setCustom(null); }} />
            </Field>
            {limit != null && discountPct > limit && <p className="text-xs text-rose-300">Desconto de {discountPct.toFixed(1)}% acima do autorizado.</p>}
            <div className="flex items-end justify-between border-t border-[#1E2E48] pt-4">
              <span className="text-sm text-slate-400">Total</span>
              <span className="font-heading text-3xl font-bold text-white" data-testid="sale-total">{money(total)}</span>
            </div>
            <Field label="Comunicação desta venda" hint="Opcional: sobrepõe a preferência do cliente apenas nesta venda.">
              <select data-testid="select-sale-comm" className={nativeSelect} value={comm} onChange={(e) => setComm(e.target.value as "" | CommMode)}>
                <option value="">Usar preferência do cliente</option>
                {Object.entries(COMM_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </Field>
            <Field label="Observações"><Textarea data-testid="input-sale-notes" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
            <Button data-testid="btn-submit-sale" size="lg" className="h-11 w-full" disabled={create.isPending} onClick={submit}>
              {create.isPending && <Loader2 className="size-4 animate-spin" />} Registrar venda
            </Button>
          </Panel>
        </div>
      </div>
    </div>
  );
}
