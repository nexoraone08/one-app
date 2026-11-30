import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Boxes, Pencil, Plus, Search, Share2 } from "lucide-react";
import { Empty, Field, PageHeader, Panel, Pill, nativeSelect } from "@/components/common/ui-kit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { apiGet, apiPost, apiPut, errorMessage } from "@/lib/api";
import { fmtDateTime, money } from "@/lib/format";
import type { Branch, Product, ProductIn, StockMovement } from "@/lib/types";
import { useCtx } from "@/hooks/useCtx";

const EMPTY: ProductIn = { name: "", code: "", category: "", description: "", image_url: "", cost: 0, price: 0, unit: "un", track_stock: false, min_stock: 0, active: true, in_catalog: true };

function ProductForm({ open, onOpenChange, initial, stockModule }: { open: boolean; onOpenChange: (o: boolean) => void; initial: Product | null; stockModule: boolean }) {
  const qc = useQueryClient();
  const [f, setF] = useState<ProductIn>(EMPTY);
  useEffect(() => {
    if (open) setF(initial ? { ...EMPTY, ...initial, code: initial.code ?? "", category: initial.category ?? "", description: initial.description ?? "", image_url: initial.image_url ?? "" } : EMPTY);
  }, [open, initial]);
  const save = useMutation({
    mutationFn: (b: ProductIn) => (initial ? apiPut<Product>(`/products/${initial.id}`, b) : apiPost<Product>("/products", b)),
    onSuccess: () => { toast.success(initial ? "Produto atualizado" : "Produto cadastrado"); void qc.invalidateQueries({ queryKey: ["products"] }); onOpenChange(false); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const margin = f.price > 0 ? ((f.price - f.cost) / f.price) * 100 : 0;
  const txt = (k: keyof ProductIn) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const num = (k: keyof ProductIn) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: Number(e.target.value) });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>{initial ? "Editar produto" : "Novo produto"}</DialogTitle></DialogHeader>
        <form id="product-form" className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => {
          e.preventDefault();
          save.mutate({ ...f, code: f.code || null, category: f.category || null, description: f.description || null, image_url: f.image_url || null });
        }}>
          <div className="sm:col-span-2"><Field label="Nome *"><Input data-testid="product-name-input" required value={f.name} onChange={txt("name")} /></Field></div>
          <Field label="Código"><Input data-testid="product-code-input" value={f.code ?? ""} onChange={txt("code")} /></Field>
          <Field label="Categoria"><Input data-testid="product-category-input" value={f.category ?? ""} onChange={txt("category")} /></Field>
          <Field label="Custo (R$)"><Input data-testid="product-cost-input" type="number" min={0} step="0.01" value={f.cost} onChange={num("cost")} /></Field>
          <Field label="Preço de venda (R$) *"><Input data-testid="product-price-input" type="number" min={0} step="0.01" required value={f.price} onChange={num("price")} /></Field>
          <Field label="Unidade">
            <select data-testid="product-unit-select" className={nativeSelect} value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })}>
              {["un", "kg", "g", "l", "ml", "m", "cx", "pct", "par", "h"].map((u) => <option key={u}>{u}</option>)}
            </select>
          </Field>
          <Field label="Margem de lucro"><div className="flex h-9 items-center"><Pill testId="product-margin-preview" tone={margin >= 30 ? "success" : margin >= 10 ? "warning" : "danger"}>{margin.toFixed(1)}%</Pill></div></Field>
          <div className="sm:col-span-2"><Field label="URL da imagem (opcional)"><Input data-testid="product-image-input" value={f.image_url ?? ""} onChange={txt("image_url")} placeholder="https://…" /></Field></div>
          <div className="sm:col-span-2"><Field label="Descrição"><Textarea data-testid="product-description-input" value={f.description ?? ""} onChange={txt("description")} /></Field></div>
          {stockModule && (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-[#1E2E48] p-3 sm:col-span-2">
              <div><p className="text-sm text-slate-200">Controlar estoque</p><p className="text-xs text-slate-500">Desligado para venda por encomenda/catálogo.</p></div>
              <Switch data-testid="toggle-stock-control" checked={f.track_stock} onCheckedChange={(v: boolean) => setF({ ...f, track_stock: v })} />
            </div>
          )}
          {stockModule && f.track_stock && <Field label="Estoque mínimo"><Input data-testid="product-min-stock-input" type="number" min={0} value={f.min_stock} onChange={num("min_stock")} /></Field>}
          <div className="flex items-center justify-between gap-3 rounded-lg border border-[#1E2E48] p-3 sm:col-span-2">
            <p className="text-sm text-slate-200">Produto ativo</p>
            <Switch data-testid="toggle-product-active" checked={f.active} onCheckedChange={(v: boolean) => setF({ ...f, active: v })} />
          </div>
          <div className="flex items-center justify-between gap-3 rounded-lg border border-[#1E2E48] p-3 sm:col-span-2">
            <div><p className="text-sm text-slate-200">Mostrar no catálogo público</p><p className="text-xs text-slate-500">Preço e descrição ficam visíveis; o custo nunca é exibido.</p></div>
            <Switch data-testid="toggle-product-catalog" checked={f.in_catalog} onCheckedChange={(v: boolean) => setF({ ...f, in_catalog: v })} />
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button type="submit" form="product-form" data-testid="product-form-submit" disabled={save.isPending}>Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function StockDialog({ product, onClose }: { product: Product | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [type, setType] = useState<"in" | "out" | "adjust">("in");
  const [qty, setQty] = useState(1);
  const [reason, setReason] = useState("");
  const [branchId, setBranchId] = useState("");
  const branches = useQuery({ queryKey: ["branches"], queryFn: () => apiGet<Branch[]>("/branches") });
  const stockBranches = (branches.data ?? []).filter((b) => b.kind === "branch" && b.active);
  const moves = useQuery({ queryKey: ["movements", product?.id], queryFn: () => apiGet<StockMovement[]>(`/products/${product?.id}/movements`), enabled: Boolean(product) });
  const move = useMutation({
    mutationFn: () => apiPost<Product>(`/products/${product?.id}/stock`, { type, quantity: qty, reason: reason || null, branch_id: branchId || null }),
    onSuccess: () => { toast.success("Movimentação registrada"); void qc.invalidateQueries({ queryKey: ["products"] }); void qc.invalidateQueries({ queryKey: ["movements"] }); setReason(""); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open={Boolean(product)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>Estoque · {product?.name}</DialogTitle></DialogHeader>
        <p className="text-sm text-slate-400">Saldo atual: <span className="font-semibold text-white" data-testid="stock-current">{product?.stock_qty} {product?.unit}</span></p>
        {stockBranches.length > 0 && (
          <div className="space-y-2">
            <p className="flex flex-wrap gap-2 text-xs text-slate-400" data-testid="stock-by-branch">{stockBranches.map((b) => <span key={b.id} className="rounded border border-[#26354F] px-2 py-0.5">{b.name}: <b className="text-white">{product?.stock_by_branch?.[b.id] ?? 0}</b></span>)}</p>
            <Field label="Filial da movimentação">
              <select data-testid="stock-branch-select" className={nativeSelect} value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                <option value="">Estoque geral (sem filial)</option>
                {stockBranches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </Field>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Tipo">
            <select data-testid="stock-type-select" className={nativeSelect} value={type} onChange={(e) => setType(e.target.value as "in" | "out" | "adjust")}>
              <option value="in">Entrada</option><option value="out">Saída</option><option value="adjust">Ajuste (contagem)</option>
            </select>
          </Field>
          <Field label={type === "adjust" ? "Quantidade contada" : "Quantidade"}><Input data-testid="stock-qty-input" type="number" min={0.001} step="any" value={qty} onChange={(e) => setQty(Number(e.target.value))} /></Field>
          <Field label="Motivo"><Input data-testid="stock-reason-input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        </div>
        <Button data-testid="stock-submit-btn" disabled={move.isPending || qty <= 0} onClick={() => move.mutate()}>Registrar movimentação</Button>
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Histórico</p>
          <ul className="max-h-56 space-y-1 overflow-y-auto text-sm">
            {moves.data?.length === 0 && <li className="text-slate-500">Sem movimentações.</li>}
            {moves.data?.map((m) => (
              <li key={m.id} className="flex justify-between gap-2 border-b border-[#1E2E48] py-1.5">
                <span className="truncate text-slate-400">{fmtDateTime(m.created_at)} · {m.reason}</span>
                <span className={m.quantity >= 0 ? "text-emerald-300" : "text-rose-300"}>{m.quantity > 0 ? "+" : ""}{m.quantity} → {m.balance_after}</span>
              </li>
            ))}
          </ul>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function Products() {
  const ctx = useCtx();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState("");
  const [active, setActive] = useState("true");
  const [formOpen, setFormOpen] = useState(params.get("new") === "1");
  const [editing, setEditing] = useState<Product | null>(null);
  const [stockOf, setStockOf] = useState<Product | null>(null);
  const stockModule = ctx.moduleOn("stock");
  const slug = ctx.data?.settings.catalog_enabled ? ctx.data.settings.catalog_slug : null;
  const catalogUrl = slug ? `${window.location.origin}/c/${slug}` : null;
  const share = (p: Product) => window.open(`https://wa.me/?text=${encodeURIComponent(`${p.name} — ${money(p.price)}\n${p.description ?? ""}\nVeja o catálogo: ${catalogUrl}`)}`, "_blank");
  const qs = new URLSearchParams({ ...(q ? { q } : {}), ...(active ? { active } : {}) });
  const list = useQuery({ queryKey: ["products", qs.toString()], queryFn: () => apiGet<Product[]>(`/products?${qs}`) });

  return (
    <div>
      <PageHeader eyebrow="Gestão comercial" title="Produtos & Catálogo" subtitle="Produtos com ou sem estoque físico — ideal também para revenda por catálogo e encomenda."
        actions={<>
          {catalogUrl && <Button variant="outline" data-testid="btn-copy-catalog" onClick={() => { void navigator.clipboard?.writeText(catalogUrl); toast.success("Link do catálogo copiado"); }}><Share2 className="size-4" /> Copiar link do catálogo</Button>}
          {ctx.can("products.manage") && <Button data-testid="btn-new-product" onClick={() => { setEditing(null); setFormOpen(true); }}><Plus className="size-4" /> Novo produto</Button>}
        </>} />
      <Panel className="mb-4 flex flex-col gap-3 p-3 md:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" />
          <Input data-testid="input-search-products" className="pl-9" placeholder="Buscar por nome, código ou categoria" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select data-testid="select-filter-product-status" className={`${nativeSelect} md:w-40`} value={active} onChange={(e) => setActive(e.target.value)}>
          <option value="true">Ativos</option><option value="false">Inativos</option><option value="">Todos</option>
        </select>
      </Panel>
      {list.data && list.data.length === 0 ? (
        <Empty testId="products-empty" title="Nenhum produto encontrado" hint="Cadastre produtos com custo e preço para acompanhar a margem de lucro." />
      ) : (
        <Panel className="overflow-hidden">
          <Table>
            <TableHeader><TableRow>
              <TableHead>Produto</TableHead><TableHead className="hidden md:table-cell">Categoria</TableHead>
              <TableHead className="hidden sm:table-cell text-right">Custo</TableHead><TableHead className="text-right">Preço</TableHead>
              <TableHead className="text-right">Margem</TableHead>{stockModule && <TableHead className="text-right">Estoque</TableHead>}<TableHead />
            </TableRow></TableHeader>
            <TableBody>
              {list.data?.map((p) => (
                <TableRow key={p.id} data-testid={`product-row-${p.id}`}>
                  <TableCell>
                    <div className="flex items-center gap-3">
                      {p.image_url ? <img src={p.image_url} alt="" className="size-9 rounded-lg object-cover" /> : <div className="grid size-9 place-items-center rounded-lg bg-[#1E293B] text-slate-500"><Boxes className="size-4" /></div>}
                      <div className="min-w-0"><p className="truncate font-medium text-slate-100">{p.name}</p><p className="text-xs text-slate-500">{p.code || "sem código"} · {p.unit}{!p.active && " · inativo"}</p></div>
                    </div>
                  </TableCell>
                  <TableCell className="hidden text-slate-400 md:table-cell">{p.category || "—"}</TableCell>
                  <TableCell className="hidden text-right text-slate-400 sm:table-cell">{money(p.cost)}</TableCell>
                  <TableCell className="text-right font-semibold text-white">{money(p.price)}</TableCell>
                  <TableCell className="text-right"><Pill tone={p.margin_pct >= 30 ? "success" : p.margin_pct >= 10 ? "warning" : "danger"}>{p.margin_pct}%</Pill></TableCell>
                  {stockModule && (
                    <TableCell className="text-right">
                      {p.track_stock
                        ? <button data-testid={`product-stock-btn-${p.id}`} disabled={!ctx.can("stock.manage")} onClick={() => setStockOf(p)} className={`rounded-md px-2 py-0.5 text-sm font-semibold transition-colors duration-150 hover:bg-[#1E293B] ${p.low_stock ? "text-amber-300" : "text-slate-200"}`}>{p.stock_qty}</button>
                        : <span className="text-xs text-slate-500">sem controle</span>}
                    </TableCell>
                  )}
                  <TableCell className="text-right">
                    {catalogUrl && p.active && p.in_catalog !== false && <Button size="icon-sm" variant="ghost" aria-label="Enviar pelo WhatsApp" data-testid={`product-share-btn-${p.id}`} onClick={() => share(p)}><Share2 className="size-4 text-emerald-300" /></Button>}
                    {ctx.can("products.manage") && <Button size="icon-sm" variant="ghost" aria-label="Editar" data-testid={`product-edit-btn-${p.id}`} onClick={() => { setEditing(p); setFormOpen(true); }}><Pencil className="size-4" /></Button>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>
      )}
      <ProductForm open={formOpen} initial={editing} stockModule={stockModule} onOpenChange={(o) => { setFormOpen(o); if (!o && params.has("new")) setParams({}, { replace: true }); }} />
      <StockDialog product={stockOf} onClose={() => setStockOf(null)} />
    </div>
  );
}
