import { Link } from "react-router-dom";
import { useAuth } from "@clerk/react";
import { ArrowRight, Boxes, CircleDollarSign, LockKeyhole, Receipt, ShieldCheck, Sparkles, Users } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const MODULES = [
  { icon: Users, title: "Clientes", text: "Cadastro, histórico de compras, dívidas independentes e preferências de comunicação." },
  { icon: Boxes, title: "Produtos & Catálogo", text: "Custo, preço, margem e estoque opcional — ideal também para venda por catálogo." },
  { icon: Receipt, title: "Vendas & Parcelas", text: "À vista, parcelado ou a prazo, com pagamentos parciais e quitação por parcela." },
  { icon: CircleDollarSign, title: "Indicadores reais", text: "Vendido, recebido, pendente e em atraso — sem confundir faturamento com lucro." },
  { icon: ShieldCheck, title: "Auditoria completa", text: "Toda alteração, cancelamento e estorno fica registrado com autor e data." },
  { icon: LockKeyhole, title: "Multiempresa seguro", text: "Cada empresa com dados isolados, perfis e permissões por funcionário." },
];

const PLANS = [
  { name: "Básico", price: "29,90", note: "Para vendedores autônomos" },
  { name: "Profissional", price: "49,90", note: "Equipes e cobranças", featured: true },
  { name: "Premium", price: "79,90", note: "Filiais e operação completa" },
];

export default function Landing() {
  // Entry links must be visible even while (or if) the auth script is still loading.
  const { isLoaded, isSignedIn } = useAuth();
  const signedIn = isLoaded && Boolean(isSignedIn);
  const cta = (
    <>
      {!signedIn ? (
        <Link to="/sign-in" data-testid="login-google-btn" className={cn(buttonVariants({ size: "lg" }), "h-11 gap-2 px-6 transition-transform duration-150 hover:-translate-y-0.5")}>
          Começar teste grátis de 7 dias <ArrowRight className="size-4" />
        </Link>
      ) : (
        <Link to="/app" data-testid="go-to-app-btn" className={cn(buttonVariants({ size: "lg" }), "h-11 gap-2 px-6")}>
          Abrir minha empresa <ArrowRight className="size-4" />
        </Link>
      )}
    </>
  );

  return (
    <div className="min-h-screen bg-[#0B0F19] text-slate-200">
      <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-[#101827]/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-5">
          <Logo />
          <nav className="flex items-center gap-2">
            <a href="#modulos" className="hidden text-sm text-slate-400 transition-colors duration-150 hover:text-white sm:inline">Módulos</a>
            <a href="#planos" className="hidden px-3 text-sm text-slate-400 transition-colors duration-150 hover:text-white sm:inline">Planos</a>
            {!signedIn ? (
              <Link to="/sign-in" data-testid="header-sign-in-btn" className={buttonVariants({ variant: "outline", size: "sm" })}>Entrar</Link>
            ) : (
              <Link to="/app" data-testid="header-app-btn" className={buttonVariants({ size: "sm" })}>Painel</Link>
            )}
          </nav>
        </div>
      </header>

      <section className="nx-grid-bg relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,rgba(37,99,235,0.22),transparent_55%),radial-gradient(ellipse_at_bottom_right,rgba(6,182,212,0.12),transparent_50%)]" />
        <div className="relative mx-auto grid max-w-7xl gap-12 px-5 py-20 lg:grid-cols-[1.25fr_1fr] lg:py-28">
          <div className="nx-rise">
            <span className="inline-flex items-center gap-2 rounded-full border border-cyan-400/30 bg-cyan-400/10 px-3 py-1 text-xs font-semibold tracking-wide text-cyan-300">
              <Sparkles className="size-3.5" /> Nexora AI · Gestão empresarial inteligente
            </span>
            <h1 className="mt-6 font-heading text-4xl font-extrabold leading-[1.05] text-white sm:text-6xl" data-testid="hero-title">
              Sua empresa.<br />Tudo conectado.<br />
              <span className="bg-gradient-to-r from-blue-500 to-cyan-300 bg-clip-text text-transparent">Uma inteligência.</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-slate-400">
              Menos trabalho operacional. Mais controle. Mais crescimento. Do vendedor autônomo à empresa com equipes e filiais — clientes, produtos, vendas e recebimentos em um só lugar.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              {cta}
              <span className="text-sm text-slate-500">Acesso com sua conta Google</span>
            </div>
          </div>

          <div className="relative hidden lg:block">
            <div className="nx-beam absolute -inset-px rounded-3xl" />
            <div className="relative rounded-3xl border border-[#1E2E48] bg-[#101827]/90 p-6 backdrop-blur">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Exemplo ilustrativo de painel</p>
              <div className="mt-4 grid grid-cols-2 gap-3">
                {[["Total vendido", "text-cyan-300"], ["Recebido", "text-emerald-300"], ["Pendente", "text-amber-300"], ["Em atraso", "text-rose-300"]].map(([l, c]) => (
                  <div key={l} className="rounded-xl border border-[#1E2E48] bg-[#131D2E] p-4">
                    <p className="text-xs text-slate-500">{l}</p>
                    <div className={cn("mt-2 h-6 w-24 rounded bg-current opacity-20", c)} />
                  </div>
                ))}
              </div>
              <div className="mt-4 space-y-2">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="flex items-center justify-between rounded-lg border border-[#1E2E48] px-3 py-2.5">
                    <div className="h-3 w-32 rounded bg-slate-700/60" />
                    <span className="rounded-full border border-cyan-400/30 px-2 text-[10px] text-cyan-300">{i}/4 pagas</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="modulos" className="mx-auto max-w-7xl px-5 py-20">
        <h2 className="font-heading text-3xl font-bold text-white">Organizado por módulos</h2>
        <p className="mt-2 max-w-xl text-slate-400">Use só o que precisa. Ative estoque, cobranças, IA e filiais quando sua operação crescer.</p>
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {MODULES.map(({ icon: Icon, title, text }, i) => (
            <div key={title} className={cn("group rounded-2xl border border-[#1E2E48] bg-[#131D2E] p-6 transition-colors duration-150 hover:border-blue-500/60", i === 0 && "lg:row-span-1")}>
              <Icon className="size-6 text-cyan-300 transition-transform duration-150 group-hover:-translate-y-0.5" />
              <h3 className="mt-4 font-heading text-lg font-semibold text-white">{title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-400">{text}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="planos" className="border-t border-[#1E293B] bg-[#101827]">
        <div className="mx-auto max-w-7xl px-5 py-20">
          <h2 className="font-heading text-3xl font-bold text-white">Planos mensais</h2>
          <p className="mt-2 text-slate-400">7 dias de teste grátis. Valores de referência, sujeitos a ajuste. Nenhuma cobrança é feita durante o teste.</p>
          <div className="mt-10 grid gap-4 md:grid-cols-3">
            {PLANS.map((p) => (
              <div key={p.name} className={cn("rounded-2xl border p-6", p.featured ? "border-blue-500/60 bg-blue-600/10" : "border-[#1E2E48] bg-[#131D2E]")}>
                <p className="font-heading text-lg font-semibold text-white">{p.name}</p>
                <p className="mt-1 text-sm text-slate-400">{p.note}</p>
                <p className="mt-6 font-heading text-3xl font-bold text-white">R$ {p.price}<span className="text-sm font-normal text-slate-500">/mês</span></p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <footer className="border-t border-[#1E293B] py-8">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-3 px-5 sm:flex-row sm:items-center">
          <Logo compact />
          <p className="text-xs text-slate-500">NEXORA ONE · Nexora AI · Dados tratados conforme a LGPD.</p>
        </div>
      </footer>
    </div>
  );
}
