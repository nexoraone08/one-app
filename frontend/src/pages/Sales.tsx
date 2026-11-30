import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Plus, Search } from "lucide-react";
import { Empty, PageHeader, Panel, Pill } from "@/components/common/ui-kit";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { apiGet } from "@/lib/api";
import { PAYMENT_TYPE_LABELS, SALE_STATUS, fmtDate, money } from "@/lib/format";
import type { Sale } from "@/lib/types";
import { useCtx } from "@/hooks/useCtx";
import { cn } from "@/lib/utils";

const FILTERS = [["", "Todas"], ["open", "Em aberto"], ["partial", "Parciais"], ["overdue", "Em atraso"], ["paid", "Quitadas"], ["cancelled", "Canceladas"]];

export default function Sales() {
  const ctx = useCtx();
  const navigate = useNavigate();
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const qs = new URLSearchParams({ ...(status ? { status } : {}), ...(q ? { q } : {}) });
  const list = useQuery({ queryKey: ["sales", qs.toString()], queryFn: () => apiGet<Sale[]>(`/sales?${qs}`) });

  return (
    <div>
      <PageHeader eyebrow="Gestão comercial" title="Vendas & Pedidos" subtitle="À vista, parceladas ou a prazo — cada venda com identificação, parcelas e histórico próprios."
        actions={ctx.can("sales.create") && <Link to="/app/sales/new" data-testid="btn-new-sale" className={buttonVariants()}><Plus className="size-4" /> Nova venda</Link>} />
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="flex flex-wrap gap-1.5" role="tablist">
          {FILTERS.map(([k, l]) => (
            <button key={k} role="tab" data-testid={`sales-filter-${k || "all"}`} aria-selected={status === k} onClick={() => setStatus(k)}
              className={cn("rounded-full border px-3 py-1 text-sm transition-colors duration-150", status === k ? "border-blue-500 bg-blue-600/20 text-white" : "border-[#26354F] text-slate-400 hover:text-white")}>
              {l}
            </button>
          ))}
        </div>
        <div className="relative lg:ml-auto lg:w-72">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" />
          <Input data-testid="input-search-sales" className="pl-9" placeholder="Nº da venda ou cliente" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      {list.data && list.data.length === 0 ? (
        <Empty testId="sales-empty" title="Nenhuma venda neste filtro" />
      ) : (
        <Panel className="overflow-hidden">
          <Table>
            <TableHeader><TableRow>
              <TableHead>Venda</TableHead><TableHead>Cliente</TableHead><TableHead className="hidden md:table-cell">Condição</TableHead>
              <TableHead className="hidden sm:table-cell">Parcelas</TableHead><TableHead className="text-right">Total</TableHead>
              <TableHead className="text-right">Saldo</TableHead><TableHead className="text-right">Situação</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {list.data?.map((s) => (
                <TableRow key={s.id} data-testid={`sale-row-${s.number}`} className="cursor-pointer" onClick={() => navigate(`/app/sales/${s.id}`)}>
                  <TableCell><p className="font-heading font-semibold text-white">#{s.number}</p><p className="text-xs text-slate-500">{fmtDate(s.date)}</p></TableCell>
                  <TableCell className="text-slate-200">{s.client_name}</TableCell>
                  <TableCell className="hidden text-slate-400 md:table-cell">{PAYMENT_TYPE_LABELS[s.payment_type]}</TableCell>
                  <TableCell className="hidden sm:table-cell"><Pill tone="ai">{s.paid_count}/{s.installments.length} pagas</Pill></TableCell>
                  <TableCell className="text-right font-semibold text-white">{money(s.total)}</TableCell>
                  <TableCell className="text-right text-amber-300">{s.status === "cancelled" ? "—" : money(s.balance)}</TableCell>
                  <TableCell className="text-right"><Pill tone={SALE_STATUS[s.display_status].tone}>{SALE_STATUS[s.display_status].label}</Pill></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>
      )}
    </div>
  );
}
