import { useState } from "react";
import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Lock, Printer } from "lucide-react";
import { LogoMark } from "@/components/brand/Logo";
import { Panel, Pill } from "@/components/common/ui-kit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { apiGet } from "@/lib/api";
import { INSTALLMENT_STATUS, PAYMENT_LABELS, SALE_STATUS, fmtDate, money } from "@/lib/format";
import type { PortalData } from "@/lib/types";

export default function PortalPage() {
  const { token = "" } = useParams();
  const q = useQuery({ queryKey: ["portal-public", token], queryFn: () => apiGet<PortalData>(`/public/portal/${token}`), retry: false });
  const [receipt, setReceipt] = useState<PortalData["payments"][number] | null>(null);
  if (q.isError) return <div className="grid min-h-screen place-items-center bg-[#0B0F19] p-6 text-center text-slate-400" data-testid="portal-invalid"><div><Lock className="mx-auto mb-3 size-8 text-slate-600" />Link inválido, expirado ou revogado. Peça um novo link à loja.</div></div>;
  const d = q.data;
  if (!d) return <div className="min-h-screen bg-[#0B0F19]" />;
  return (
    <div className="min-h-screen bg-[#0B0F19] text-slate-200">
      <div className="mx-auto max-w-3xl px-4 py-8">
        <p className="flex items-center gap-1.5 text-xs text-slate-500"><Lock className="size-3" /> Área do Cliente · acesso pessoal e seguro</p>
        <h1 className="mt-2 font-heading text-2xl font-bold text-white sm:text-3xl" data-testid="portal-client-name">Olá, {d.client.split(" ")[0]}!</h1>
        <p className="text-sm text-slate-400">Suas compras na <b className="text-slate-200">{d.company.name}</b></p>
        <div className="mt-6 grid grid-cols-2 gap-3">
          <Panel className="p-4"><p className="text-xs uppercase tracking-wider text-slate-500">Saldo em aberto</p><p className="font-heading text-2xl font-bold text-amber-300" data-testid="portal-balance">{money(d.balance)}</p></Panel>
          <Panel className="p-4"><p className="text-xs uppercase tracking-wider text-slate-500">Total comprado</p><p className="font-heading text-2xl font-bold text-white">{money(d.total_bought)}</p></Panel>
        </div>

        <h2 className="mt-8 mb-3 font-heading text-lg font-semibold text-white">Compras</h2>
        <div className="space-y-4">
          {d.sales.length === 0 && <p className="text-sm text-slate-500">Nenhuma compra registrada.</p>}
          {d.sales.map((s) => (
            <Panel key={s.id} className="p-4" testId={`portal-sale-${s.number}`}>
              <div className="flex items-center justify-between"><p className="font-heading font-semibold text-white">Compra #{s.number} · {fmtDate(s.date)}</p><Pill tone={SALE_STATUS[s.display_status].tone}>{SALE_STATUS[s.display_status].label}</Pill></div>
              <ul className="mt-2 text-sm text-slate-400">{s.items.map((it, i) => <li key={i} className="flex justify-between"><span>{it.quantity} {it.unit} · {it.name}</span><span>{money(it.total)}</span></li>)}</ul>
              {s.discount > 0 && <p className="text-right text-xs text-slate-500">Desconto − {money(s.discount)}</p>}
              <p className="mt-1 text-right text-sm font-semibold text-white">Total {money(s.total)}</p>
              {s.status !== "cancelled" && (
                <div className="mt-3 overflow-hidden rounded-lg border border-[#1E2E48]">
                  {s.installments.map((i) => (
                    <div key={i.id} className="flex items-center justify-between border-b border-[#1E2E48] px-3 py-2 text-sm last:border-0">
                      <span className="text-slate-300">Parcela {i.number}/{s.installments.length} · vence {fmtDate(i.due_date)}</span>
                      <span className="flex items-center gap-2"><span className={i.remaining > 0 ? "text-amber-300" : "text-emerald-300"}>{i.remaining > 0 ? `falta ${money(i.remaining)}` : money(i.amount)}</span><Pill tone={INSTALLMENT_STATUS[i.status].tone}>{INSTALLMENT_STATUS[i.status].label}</Pill></span>
                    </div>
                  ))}
                </div>
              )}
            </Panel>
          ))}
        </div>

        <h2 className="mt-8 mb-3 font-heading text-lg font-semibold text-white">Pagamentos confirmados</h2>
        <Panel className="divide-y divide-[#1E2E48]">
          {d.payments.length === 0 && <p className="p-4 text-sm text-slate-500">Nenhum pagamento confirmado.</p>}
          {d.payments.map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-2 p-3 text-sm" data-testid={`portal-payment-${p.id}`}>
              <span className="text-slate-300">{fmtDate(p.paid_at)} · compra #{p.sale_number} parcela {p.installment_number}</span>
              <span className="flex items-center gap-2"><b className="text-emerald-300">{money(p.amount)}</b><Button size="xs" variant="outline" data-testid={`portal-receipt-${p.id}`} onClick={() => setReceipt(p)}><Printer className="size-3" /> Recibo</Button></span>
            </div>
          ))}
        </Panel>
        <p className="mt-6 text-xs text-slate-500">Pagamentos aparecem aqui somente após confirmação da loja. Link válido até {fmtDate(d.expires_at)}.</p>
        <p className="mt-8 flex items-center justify-center gap-2 text-xs text-slate-600"><LogoMark className="h-5 w-5" /> NEXORA ONE</p>
      </div>

      <Dialog open={Boolean(receipt)} onOpenChange={(o) => !o && setReceipt(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Recibo</DialogTitle></DialogHeader>
          {receipt && (
            <div className="space-y-2 rounded-xl bg-white p-5 text-sm text-slate-900" data-testid="portal-receipt-content">
              <p className="font-heading text-lg font-bold">{d.company.name}</p>
              {d.company.document && <p className="text-xs">CPF/CNPJ {d.company.document}</p>}
              <p>Recebemos de <b>{d.client}</b> a quantia de <b>{money(receipt.amount)}</b>, referente à parcela {receipt.installment_number} da compra #{receipt.sale_number}.</p>
              <p>Forma: {PAYMENT_LABELS[receipt.method] ?? receipt.method} · Data: {fmtDate(receipt.paid_at)}</p>
              <p className="text-xs text-slate-500">Código: {receipt.id}</p>
            </div>
          )}
          <DialogFooter><Button data-testid="portal-print-btn" onClick={() => window.print()}><Printer className="size-4" /> Imprimir</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
