import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Boxes, CheckCircle2, MessageCircle, Minus, Plus, Search, ShoppingBag, Trash2 } from "lucide-react";
import { LogoMark } from "@/components/brand/Logo";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { apiGet } from "@/lib/api";
import { money, waLink } from "@/lib/format";
import type { CatalogProduct, PublicCatalog } from "@/lib/types";
import { cn } from "@/lib/utils";

type Cart = Record<string, number>;
const MAX_QTY = 999;

function loadCart(slug: string): Cart {
  try {
    const raw = JSON.parse(localStorage.getItem(`nx-cart-${slug}`) ?? "{}") as unknown;
    if (!raw || typeof raw !== "object") return {};
    return Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter(([, v]) => typeof v === "number" && v > 0)) as Cart;
  } catch {
    return {};
  }
}

function buildOrderMessage(lines: { p: CatalogProduct; qty: number }[], total: number, name: string, notes: string): string {
  const items = lines.map(({ p, qty }, i) => `${i + 1}. ${qty} ${p.unit} × ${p.name}${p.code ? ` (cód. ${p.code})` : ""}${p.availability === "on_order" ? " [sob encomenda]" : ""} — ${money(p.price)} = ${money(p.price * qty)}`);
  return [
    "Olá! Gostaria de fazer um pedido pelo catálogo:",
    "",
    ...items,
    "",
    `*Total estimado: ${money(total)}*`,
    name.trim() ? `Nome: ${name.trim()}` : "",
    notes.trim() ? `Observações: ${notes.trim()}` : "",
    "",
    "Aguardo a confirmação de disponibilidade, entrega e forma de pagamento.",
  ].filter((l, i, arr) => l !== "" || (arr[i - 1] ?? "") !== "").join("\n");
}

function QtyStepper({ qty, onChange, testid }: { qty: number; onChange: (n: number) => void; testid: string }) {
  return (
    <div className="inline-flex h-9 items-center rounded-lg border border-[#26354F] bg-[#0F1726]" data-testid={testid}>
      <button type="button" aria-label="Diminuir" data-testid={`${testid}-dec`} onClick={() => onChange(qty - 1)} className="grid h-full w-9 place-items-center text-slate-300 transition-colors duration-150 hover:text-white"><Minus className="size-4" /></button>
      <span className="min-w-8 text-center font-heading text-sm font-semibold text-white" data-testid={`${testid}-value`}>{qty}</span>
      <button type="button" aria-label="Aumentar" data-testid={`${testid}-inc`} disabled={qty >= MAX_QTY} onClick={() => onChange(qty + 1)} className="grid h-full w-9 place-items-center text-slate-300 transition-colors duration-150 hover:text-white disabled:opacity-40"><Plus className="size-4" /></button>
    </div>
  );
}

export default function PublicCatalogPage() {
  const { slug = "" } = useParams();
  const q = useQuery({ queryKey: ["public-catalog", slug], queryFn: () => apiGet<PublicCatalog>(`/public/catalog/${slug}`), retry: false });
  const [search, setSearch] = useState("");
  const [cat, setCat] = useState("");
  const [cart, setCart] = useState<Cart>(() => loadCart(slug));
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");
  const [sent, setSent] = useState(false);

  useEffect(() => { localStorage.setItem(`nx-cart-${slug}`, JSON.stringify(cart)); }, [cart, slug]);

  const products = useMemo(() => q.data?.products ?? [], [q.data]);
  const items = useMemo(() => products.filter((p) => (!cat || p.category === cat) && p.name.toLowerCase().includes(search.toLowerCase())), [products, search, cat]);
  const cats = [...new Set(products.map((p) => p.category).filter(Boolean))] as string[];
  // Only products still published in the catalog count; prices always come from the live catalog.
  const lines = useMemo(() => products.filter((p) => (cart[p.id] ?? 0) > 0).map((p) => ({ p, qty: cart[p.id] })), [products, cart]);
  const count = lines.reduce((s, l) => s + l.qty, 0);
  const total = lines.reduce((s, l) => s + l.p.price * l.qty, 0);

  const setQty = (id: string, n: number) => setCart((c) => {
    const next = { ...c };
    if (n <= 0) delete next[id]; else next[id] = Math.min(n, MAX_QTY);
    return next;
  });

  if (q.isError) return <div className="grid min-h-screen place-items-center bg-[#0B0F19] p-6 text-center text-slate-400" data-testid="catalog-not-found">Catálogo não encontrado ou não publicado.</div>;
  const d = q.data;
  const orderLink = lines.length ? waLink(d?.whatsapp, buildOrderMessage(lines, total, name, notes)) : null;

  const sendOrder = () => {
    setCart({});
    setNotes("");
    setSent(true);
  };

  return (
    <div className="min-h-screen bg-[#0B0F19] text-slate-200">
      <header className="nx-grid-bg border-b border-[#1E293B]">
        <div className="mx-auto max-w-6xl px-5 py-10">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-400/80">Catálogo</p>
          <h1 className="mt-1 font-heading text-3xl font-bold text-white sm:text-4xl" data-testid="catalog-company">{d?.company ?? "…"}</h1>
          <p className="mt-2 text-sm text-slate-400">Monte seu pedido e envie tudo de uma vez pelo WhatsApp.</p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" /><Input data-testid="catalog-search" className="pl-9" placeholder="Buscar produto" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
            {cats.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {["", ...cats].map((c) => <button key={c || "all"} data-testid={`catalog-cat-${c || "all"}`} onClick={() => setCat(c)} className={cn("rounded-full border px-3 py-1 text-sm transition-colors duration-150", cat === c ? "border-blue-500 bg-blue-600/20 text-white" : "border-[#26354F] text-slate-400")}>{c || "Todos"}</button>)}
              </div>
            )}
          </div>
        </div>
      </header>
      <main className="mx-auto grid max-w-6xl gap-4 px-5 py-8 pb-28 sm:grid-cols-2 lg:grid-cols-3">
        {d && items.length === 0 && <p className="text-slate-500">Nenhum produto encontrado.</p>}
        {items.map((p) => {
          const qty = cart[p.id] ?? 0;
          return (
            <article key={p.id} data-testid={`catalog-product-${p.id}`} className={cn("group flex flex-col overflow-hidden rounded-2xl border bg-[#131D2E] transition-colors duration-150 hover:border-blue-500/50", qty ? "border-emerald-500/50" : "border-[#1E2E48]")}>
              {p.image_url ? <img src={p.image_url} alt={p.name} className="aspect-[4/3] w-full object-cover" /> : <div className="grid aspect-[4/3] place-items-center bg-[#101827] text-slate-600"><Boxes className="size-10" /></div>}
              <div className="flex flex-1 flex-col gap-2 p-4">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-heading font-semibold text-white">{p.name}</h2>
                  {p.availability === "on_order" && <span className="shrink-0 rounded-full border border-amber-400/30 px-2 text-[10px] text-amber-300">Sob encomenda</span>}
                </div>
                {p.description && <p className="line-clamp-3 text-sm text-slate-400">{p.description}</p>}
                <p className="mt-auto font-heading text-xl font-bold text-white">{money(p.price)}<span className="text-xs font-normal text-slate-500"> / {p.unit}</span></p>
                {qty === 0 ? (
                  <button type="button" data-testid={`catalog-add-${p.id}`} onClick={() => { setQty(p.id, 1); setSent(false); }} className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-blue-600 text-sm font-medium text-white transition-[background-color,transform] duration-150 hover:bg-blue-500 active:scale-[0.98]"><ShoppingBag className="size-4" /> Adicionar ao pedido</button>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <QtyStepper qty={qty} onChange={(n) => setQty(p.id, n)} testid={`catalog-qty-${p.id}`} />
                    <span className="text-sm text-emerald-300" data-testid={`catalog-line-total-${p.id}`}>{money(p.price * qty)}</span>
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </main>

      {count > 0 && !open && (
        <div className="nx-rise fixed inset-x-0 bottom-0 z-40 p-4">
          <button type="button" data-testid="catalog-cart-open" onClick={() => setOpen(true)} className="mx-auto flex w-full max-w-xl items-center justify-between gap-3 rounded-2xl border border-emerald-400/30 bg-emerald-600/95 px-5 py-3.5 text-white shadow-2xl shadow-emerald-900/40 backdrop-blur transition-[background-color,transform] duration-150 hover:bg-emerald-500 active:scale-[0.99]">
            <span className="flex items-center gap-2 font-medium"><ShoppingBag className="size-5" /> Ver pedido <span className="rounded-full bg-white/20 px-2 text-xs" data-testid="catalog-cart-count">{count} {count === 1 ? "item" : "itens"}</span></span>
            <span className="font-heading text-lg font-bold" data-testid="catalog-cart-bar-total">{money(total)}</span>
          </button>
        </div>
      )}

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="border-[#1E293B] bg-[#0F1726] text-slate-200 data-[side=right]:w-full data-[side=right]:sm:max-w-md" data-testid="catalog-cart-sheet">
          <SheetHeader>
            <SheetTitle className="font-heading text-white">Seu pedido</SheetTitle>
            <SheetDescription className="text-slate-400">Revise os itens e envie para {d?.company ?? "a loja"} pelo WhatsApp.</SheetDescription>
          </SheetHeader>
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-4">
            {sent && lines.length === 0 ? (
              <div className="flex flex-col items-center gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-6 text-center" data-testid="catalog-order-sent">
                <CheckCircle2 className="size-10 text-emerald-400" />
                <p className="font-medium text-white">Pedido aberto no WhatsApp</p>
                <p className="text-sm text-slate-400">Confirme o envio da mensagem no WhatsApp. A loja responderá com disponibilidade, entrega e forma de pagamento.</p>
                <button type="button" data-testid="catalog-new-order" onClick={() => { setSent(false); setOpen(false); }} className="mt-1 text-sm text-cyan-300 hover:text-cyan-200">Continuar comprando</button>
              </div>
            ) : lines.length === 0 ? (
              <p className="text-sm text-slate-500" data-testid="catalog-cart-empty">Seu pedido está vazio.</p>
            ) : (
              <>
                <ul className="flex flex-col divide-y divide-[#1E293B]">
                  {lines.map(({ p, qty }) => (
                    <li key={p.id} className="flex flex-col gap-2 py-3" data-testid={`catalog-cart-item-${p.id}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-medium text-white">{p.name}</p>
                          <p className="text-xs text-slate-500">{money(p.price)} / {p.unit}{p.availability === "on_order" ? " · sob encomenda" : ""}</p>
                        </div>
                        <button type="button" aria-label="Remover" data-testid={`catalog-cart-remove-${p.id}`} onClick={() => setQty(p.id, 0)} className="text-slate-500 transition-colors duration-150 hover:text-rose-400"><Trash2 className="size-4" /></button>
                      </div>
                      <div className="flex items-center justify-between">
                        <QtyStepper qty={qty} onChange={(n) => setQty(p.id, n)} testid={`catalog-cart-qty-${p.id}`} />
                        <span className="font-heading font-semibold text-white">{money(p.price * qty)}</span>
                      </div>
                    </li>
                  ))}
                </ul>
                <div className="flex items-center justify-between rounded-xl border border-[#1E2E48] bg-[#131D2E] px-4 py-3">
                  <span className="text-sm text-slate-400">Total estimado</span>
                  <span className="font-heading text-xl font-bold text-white" data-testid="catalog-cart-total">{money(total)}</span>
                </div>
                <label className="flex flex-col gap-1.5 text-sm">
                  <span className="text-slate-300">Seu nome</span>
                  <Input data-testid="catalog-cart-name" maxLength={80} placeholder="Como a loja deve te chamar" value={name} onChange={(e) => setName(e.target.value)} />
                </label>
                <label className="flex flex-col gap-1.5 text-sm">
                  <span className="text-slate-300">Observações <span className="text-slate-500">(opcional)</span></span>
                  <Textarea data-testid="catalog-cart-notes" maxLength={500} rows={3} placeholder="Endereço de entrega, cor, tamanho, horário…" value={notes} onChange={(e) => setNotes(e.target.value)} />
                </label>
                <p className="text-xs text-slate-500">Os valores são uma estimativa; a loja confirma o pedido e o pagamento pelo WhatsApp.</p>
                {orderLink ? (
                  <a href={orderLink} target="_blank" rel="noreferrer" data-testid="catalog-cart-send" onClick={sendOrder} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-emerald-600 font-medium text-white transition-[background-color,transform] duration-150 hover:bg-emerald-500 active:scale-[0.99]"><MessageCircle className="size-5" /> Enviar pedido pelo WhatsApp</a>
                ) : (
                  <p className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-3 text-sm text-amber-200" data-testid="catalog-cart-no-whatsapp">Esta loja ainda não informou um WhatsApp para pedidos.</p>
                )}
                <button type="button" data-testid="catalog-cart-clear" onClick={() => setCart({})} className="text-sm text-slate-500 transition-colors duration-150 hover:text-rose-400">Esvaziar pedido</button>
              </>
            )}
          </div>
        </SheetContent>
      </Sheet>

      <footer className="flex items-center justify-center gap-2 pb-8 text-xs text-slate-600"><LogoMark className="h-5 w-5" /> Catálogo criado com NEXORA ONE</footer>
    </div>
  );
}
