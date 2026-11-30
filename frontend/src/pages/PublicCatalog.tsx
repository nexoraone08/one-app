import { useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Boxes, MessageCircle, Search } from "lucide-react";
import { LogoMark } from "@/components/brand/Logo";
import { Input } from "@/components/ui/input";
import { apiGet } from "@/lib/api";
import { money, waLink } from "@/lib/format";
import type { PublicCatalog } from "@/lib/types";
import { cn } from "@/lib/utils";

export default function PublicCatalogPage() {
  const { slug = "" } = useParams();
  const q = useQuery({ queryKey: ["public-catalog", slug], queryFn: () => apiGet<PublicCatalog>(`/public/catalog/${slug}`), retry: false });
  const [search, setSearch] = useState("");
  const [cat, setCat] = useState("");
  const items = useMemo(() => (q.data?.products ?? []).filter((p) => (!cat || p.category === cat) && p.name.toLowerCase().includes(search.toLowerCase())), [q.data, search, cat]);
  const cats = [...new Set((q.data?.products ?? []).map((p) => p.category).filter(Boolean))] as string[];

  if (q.isError) return <div className="grid min-h-screen place-items-center bg-[#0B0F19] p-6 text-center text-slate-400" data-testid="catalog-not-found">Catálogo não encontrado ou não publicado.</div>;
  const d = q.data;
  return (
    <div className="min-h-screen bg-[#0B0F19] text-slate-200">
      <header className="nx-grid-bg border-b border-[#1E293B]">
        <div className="mx-auto max-w-6xl px-5 py-10">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-400/80">Catálogo</p>
          <h1 className="mt-1 font-heading text-3xl font-bold text-white sm:text-4xl" data-testid="catalog-company">{d?.company ?? "…"}</h1>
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
      <main className="mx-auto grid max-w-6xl gap-4 px-5 py-8 sm:grid-cols-2 lg:grid-cols-3">
        {d && items.length === 0 && <p className="text-slate-500">Nenhum produto encontrado.</p>}
        {items.map((p) => {
          const link = waLink(d?.whatsapp, `Olá! Tenho interesse em: ${p.name}${p.code ? ` (cód. ${p.code})` : ""} — ${money(p.price)}. Está disponível?`);
          return (
            <article key={p.id} data-testid={`catalog-product-${p.id}`} className="group flex flex-col overflow-hidden rounded-2xl border border-[#1E2E48] bg-[#131D2E] transition-colors duration-150 hover:border-blue-500/50">
              {p.image_url ? <img src={p.image_url} alt={p.name} className="aspect-[4/3] w-full object-cover" /> : <div className="grid aspect-[4/3] place-items-center bg-[#101827] text-slate-600"><Boxes className="size-10" /></div>}
              <div className="flex flex-1 flex-col gap-2 p-4">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-heading font-semibold text-white">{p.name}</h2>
                  {p.availability === "on_order" && <span className="shrink-0 rounded-full border border-amber-400/30 px-2 text-[10px] text-amber-300">Sob encomenda</span>}
                </div>
                {p.description && <p className="line-clamp-3 text-sm text-slate-400">{p.description}</p>}
                <p className="mt-auto font-heading text-xl font-bold text-white">{money(p.price)}<span className="text-xs font-normal text-slate-500"> / {p.unit}</span></p>
                {link && <a href={link} target="_blank" rel="noreferrer" data-testid={`catalog-order-${p.id}`} className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-emerald-600 text-sm font-medium text-white transition-colors duration-150 hover:bg-emerald-500"><MessageCircle className="size-4" /> Pedir pelo WhatsApp</a>}
              </div>
            </article>
          );
        })}
      </main>
      <footer className="flex items-center justify-center gap-2 pb-8 text-xs text-slate-600"><LogoMark className="h-5 w-5" /> Catálogo criado com NEXORA ONE</footer>
    </div>
  );
}
