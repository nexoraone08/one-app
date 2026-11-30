import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Building2, Network, Pencil, Plus } from "lucide-react";
import { Empty, Field, PageHeader, Panel, Pill, nativeSelect } from "@/components/common/ui-kit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { apiGet, apiPost, apiPut, errorMessage } from "@/lib/api";
import { addDays, money } from "@/lib/format";
import type { Branch, BranchIn, BranchReport, Product } from "@/lib/types";
import { useCtx } from "@/hooks/useCtx";

function today(): string {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export default function Branches() {
  const ctx = useCtx();
  const qc = useQueryClient();
  const [range, setRange] = useState<[string, string]>([`${today().slice(0, 8)}01`, today()]);
  const [dialog, setDialog] = useState<{ branch: Branch | null } | null>(null);
  const [f, setF] = useState<BranchIn>({ name: "", kind: "branch", parent_id: null, address: "", active: true });
  const list = useQuery({ queryKey: ["branches"], queryFn: () => apiGet<Branch[]>("/branches") });
  const report = useQuery({ queryKey: ["branches", "report", range], queryFn: () => apiGet<BranchReport>(`/branches/report?date_from=${range[0]}&date_to=${range[1]}`) });
  const products = useQuery({ queryKey: ["products", "active=true"], queryFn: () => apiGet<Product[]>("/products?active=true"), enabled: ctx.moduleOn("stock") });
  const manage = ctx.can("branches.manage");
  const save = useMutation({
    mutationFn: () => {
      const body = { ...f, parent_id: f.kind === "department" ? f.parent_id || null : null, address: f.address || null };
      return dialog?.branch ? apiPut(`/branches/${dialog.branch.id}`, body) : apiPost("/branches", body);
    },
    onSuccess: () => { toast.success("Unidade salva"); void qc.invalidateQueries({ queryKey: ["branches"] }); setDialog(null); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const open = (b: Branch | null) => { setF(b ? { ...b, address: b.address ?? "" } : { name: "", kind: "branch", parent_id: null, address: "", active: true }); setDialog({ branch: b }); };
  const branches = (list.data ?? []).filter((b) => b.kind === "branch");
  const tracked = (products.data ?? []).filter((p) => p.track_stock);
  const r = report.data;

  return (
    <div>
      <PageHeader eyebrow="Estrutura empresarial" title="Filiais & Departamentos" subtitle="Organize unidades, estoques por filial e acompanhe resultados individuais e consolidados."
        actions={manage && <Button data-testid="btn-new-branch" onClick={() => open(null)}><Plus className="size-4" /> Nova unidade</Button>} />

      <div className="grid gap-6 xl:grid-cols-[1fr_1.4fr]">
        <Panel className="p-4" testId="branches-list">
          <p className="mb-3 font-heading font-semibold text-white">Unidades</p>
          {list.data?.length === 0 && <Empty title="Nenhuma unidade" hint="Crie filiais (com estoque próprio) e departamentos (para relatórios)." />}
          <ul className="space-y-2">
            {list.data?.map((b) => (
              <li key={b.id} data-testid={`branch-row-${b.id}`} className="flex items-center gap-3 rounded-lg border border-[#1E2E48] px-3 py-2">
                {b.kind === "branch" ? <Building2 className="size-4 text-cyan-300" /> : <Network className="size-4 text-blue-300" />}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-slate-100">{b.name}</p>
                  <p className="text-xs text-slate-500">{b.kind === "branch" ? "Filial" : `Departamento${b.parent_id ? ` · ${list.data?.find((x) => x.id === b.parent_id)?.name ?? ""}` : ""}`}</p>
                </div>
                {!b.active && <Pill tone="muted">Inativa</Pill>}
                {manage && <Button size="icon-sm" variant="ghost" aria-label="Editar" data-testid={`branch-edit-${b.id}`} onClick={() => open(b)}><Pencil className="size-4" /></Button>}
              </li>
            ))}
          </ul>
        </Panel>

        <Panel className="overflow-hidden" testId="branches-report">
          <div className="flex flex-wrap items-center justify-between gap-2 p-4 pb-2">
            <p className="font-heading font-semibold text-white">Resultados por unidade</p>
            <div className="flex items-center gap-1.5">
              <Input data-testid="branch-report-from" type="date" className="h-8 w-36" value={range[0]} onChange={(e) => setRange([e.target.value, range[1]])} />
              <Input data-testid="branch-report-to" type="date" className="h-8 w-36" value={range[1]} onChange={(e) => setRange([range[0], e.target.value])} />
              <Button size="xs" variant="ghost" onClick={() => setRange([addDays(today(), -89), today()])}>90 dias</Button>
            </div>
          </div>
          <Table>
            <TableHeader><TableRow><TableHead>Unidade</TableHead><TableHead className="text-right">Vendas</TableHead><TableHead className="text-right">Faturamento</TableHead><TableHead className="text-right">Recebido</TableHead><TableHead className="hidden text-right md:table-cell">Pendente</TableHead><TableHead className="hidden text-right md:table-cell">Lucro bruto</TableHead></TableRow></TableHeader>
            <TableBody>
              {r?.rows.map((x) => (
                <TableRow key={x.branch_id ?? "none"}><TableCell className="text-slate-200">{x.name}</TableCell><TableCell className="text-right text-slate-300">{x.sales}</TableCell><TableCell className="text-right text-white">{money(x.billed)}</TableCell><TableCell className="text-right text-emerald-300">{money(x.received)}</TableCell><TableCell className="hidden text-right text-amber-300 md:table-cell">{money(x.pending)}</TableCell><TableCell className="hidden text-right text-slate-200 md:table-cell">{money(x.gross_profit)}</TableCell></TableRow>
              ))}
              {r && (
                <TableRow className="bg-[#101827] font-semibold" data-testid="branch-consolidated-row">
                  <TableCell className="text-white">Consolidado</TableCell><TableCell className="text-right text-white">{r.consolidated.sales}</TableCell><TableCell className="text-right text-cyan-300">{money(r.consolidated.billed)}</TableCell><TableCell className="text-right text-emerald-300">{money(r.consolidated.received)}</TableCell><TableCell className="hidden text-right text-amber-300 md:table-cell">{money(r.consolidated.pending)}</TableCell><TableCell className="hidden text-right text-white md:table-cell">{money(r.consolidated.gross_profit)}</TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </Panel>
      </div>

      {ctx.moduleOn("stock") && branches.length > 0 && tracked.length > 0 && (
        <Panel className="mt-6 overflow-x-auto" testId="stock-by-branch-table">
          <p className="p-4 pb-0 font-heading font-semibold text-white">Estoque por filial</p>
          <Table>
            <TableHeader><TableRow><TableHead>Produto</TableHead>{branches.map((b) => <TableHead key={b.id} className="text-right">{b.name}</TableHead>)}<TableHead className="text-right">Geral</TableHead><TableHead className="text-right">Total</TableHead></TableRow></TableHeader>
            <TableBody>
              {tracked.map((p) => {
                const inBranches = branches.reduce((s, b) => s + (p.stock_by_branch?.[b.id] ?? 0), 0);
                return (
                  <TableRow key={p.id}><TableCell className="text-slate-200">{p.name}</TableCell>{branches.map((b) => <TableCell key={b.id} className="text-right text-slate-300">{p.stock_by_branch?.[b.id] ?? 0}</TableCell>)}<TableCell className="text-right text-slate-400">{Math.round((p.stock_qty - inBranches) * 1000) / 1000}</TableCell><TableCell className="text-right font-semibold text-white">{p.stock_qty}</TableCell></TableRow>
                );
              })}
            </TableBody>
          </Table>
          <p className="p-4 pt-2 text-xs text-slate-500">Movimente o estoque de cada filial em Produtos → clique no saldo do produto.</p>
        </Panel>
      )}

      <Dialog open={dialog !== null} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{dialog?.branch ? "Editar unidade" : "Nova unidade"}</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <Field label="Nome *"><Input data-testid="branch-name-input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <Field label="Tipo">
              <select data-testid="branch-kind-select" className={nativeSelect} disabled={Boolean(dialog?.branch)} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as "branch" | "department" })}>
                <option value="branch">Filial (com estoque próprio)</option><option value="department">Departamento</option>
              </select>
            </Field>
            {f.kind === "department" && (
              <Field label="Pertence à filial (opcional)">
                <select data-testid="branch-parent-select" className={nativeSelect} value={f.parent_id ?? ""} onChange={(e) => setF({ ...f, parent_id: e.target.value || null })}>
                  <option value="">Empresa toda</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </Field>
            )}
            <Field label="Endereço"><Input data-testid="branch-address-input" value={f.address ?? ""} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
            <label className="flex items-center justify-between text-sm text-slate-300">Ativa<Switch data-testid="branch-active-toggle" checked={f.active} onCheckedChange={(v: boolean) => setF({ ...f, active: v })} /></label>
          </div>
          <DialogFooter><Button data-testid="branch-submit-btn" disabled={save.isPending || f.name.trim().length < 2} onClick={() => save.mutate()}>Salvar</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
