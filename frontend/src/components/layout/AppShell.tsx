import { useState } from "react";
import { Link, NavLink, Navigate, Outlet, useLocation } from "react-router-dom";
import ChatDock from "@/components/ai/ChatDock";
import { useClerk, useUser } from "@clerk/react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Bot, Building2, ChevronsUpDown, CircleDollarSign, Crown, History, LayoutDashboard, LogOut, Menu, Package,
  Plus, Receipt, Settings2, ShieldAlert, UserCheck, Users, X,
} from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { Pill } from "@/components/common/ui-kit";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ApiError, getActiveCompany, setActiveCompany } from "@/lib/api";
import { endSession } from "@/lib/session";
import { useCtx, useMe } from "@/hooks/useCtx";
import { cn } from "@/lib/utils";

interface NavItem { id: string; label: string; icon: typeof Users; to: string; perm?: string; module?: string; soon?: boolean; admin?: boolean }

const GROUPS: { title: string; items: NavItem[] }[] = [
  { title: "Principal", items: [
    { id: "dashboard", label: "Visão geral", icon: LayoutDashboard, to: "/app", perm: "dashboard.view" },
    { id: "clients", label: "Clientes", icon: Users, to: "/app/clients", perm: "clients.view" },
    { id: "products", label: "Produtos & Catálogo", icon: Package, to: "/app/products", perm: "products.view" },
    { id: "sales", label: "Vendas & Pedidos", icon: Receipt, to: "/app/sales", perm: "sales.view" },
  ] },
  { title: "Gestão & Controle", items: [
    { id: "finance", label: "Financeiro", icon: CircleDollarSign, to: "/app/finance", perm: "finance.view", module: "finance" },
    { id: "collections", label: "Cobranças & Bloqueios", icon: ShieldAlert, to: "/app/collections", perm: "collections.view", module: "collections" },
    { id: "ai", label: "Assistentes de IA", icon: Bot, to: "/app/ai", perm: "ai.assistant", module: "ai" },
    { id: "branches", label: "Filiais & Departamentos", icon: Building2, to: "/app/branches", perm: "finance.view", module: "branches" },
    { id: "team", label: "Equipe & Permissões", icon: UserCheck, to: "/app/team", perm: "team.view" },
    { id: "audit", label: "Trilha de auditoria", icon: History, to: "/app/audit", perm: "audit.view" },
  ] },
  { title: "Sistema", items: [
    { id: "settings", label: "Configurações", icon: Settings2, to: "/app/settings" },
    { id: "admin", label: "Nexora Admin", icon: Crown, to: "/app/admin", admin: true },
  ] },
];

function SubscriptionBanner() {
  const { data } = useCtx();
  if (!data) return null;
  const s = data.subscription;
  if (s.status === "trialing")
    return (
      <div data-testid="trial-banner" className="border-b border-cyan-400/15 bg-cyan-400/5 px-4 py-2 text-center text-xs text-cyan-100/80">
        Teste grátis do plano {data.plan.name}: {Math.max(s.trial_days_left ?? 0, 0)} dia(s) restante(s). Nenhum valor da assinatura Nexora será cobrado durante o teste.
      </div>
    );
  if (s.status === "trial_expired" || s.status === "past_due")
    return (
      <div data-testid="trial-expired-banner" className="border-b border-amber-400/20 bg-amber-400/10 px-4 py-2 text-center text-xs text-amber-200">
        {s.status === "trial_expired" ? "Seu período de teste terminou." : "Assinatura com pagamento pendente."} Sua conta continua ativa durante o período de tolerância — a contratação de planos será liberada em breve.
      </div>
    );
  return null;
}

export default function AppShell() {
  const me = useMe();
  const ctx = useCtx();
  const qc = useQueryClient();
  const { signOut } = useClerk();
  const { user } = useUser();
  const [open, setOpen] = useState(false);
  const location = useLocation();

  const ctxErr = ctx.error instanceof ApiError ? ctx.error : null;
  if (me.data && me.data.companies.length === 0 && !me.data.user.platform_admin) return <Navigate to="/onboarding" replace />;
  if (ctxErr?.status === 409 && me.data && !me.data.user.platform_admin) return <Navigate to="/onboarding" replace />;

  const active = me.data?.companies.find((c) => c.id === (ctx.data?.company.id ?? getActiveCompany()));
  const switchTo = (id: string) => {
    setActiveCompany(id);
    qc.clear();
    window.location.assign("/app");
  };

  const visible = (item: NavItem) => {
    if (item.admin) return Boolean(me.data?.user.platform_admin);
    if (!ctx.data) return false;
    if (item.perm && !ctx.can(item.perm)) return false;
    if (item.module && !ctx.moduleOn(item.module)) return false;
    return true;
  };

  const sidebar = (
    <nav className="flex h-full flex-col gap-6 overflow-y-auto px-3 py-5">
      <Link to="/app" className="px-2" onClick={() => setOpen(false)}><Logo /></Link>
      {GROUPS.map((g) => {
        const items = g.items.filter(visible);
        if (!items.length) return null;
        return (
          <div key={g.title}>
            <p className="mb-2 px-3 text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500">{g.title}</p>
            <ul className="space-y-0.5">
              {items.map((it) => (
                <li key={it.id}>
                  <NavLink
                    to={it.to}
                    end={it.to === "/app"}
                    data-testid={`nav-${it.id}`}
                    onClick={() => setOpen(false)}
                    className={({ isActive }) => cn(
                      "group flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors duration-150",
                      isActive ? "bg-[#1E293B] text-sky-300" : "text-slate-400 hover:bg-[#131D2E] hover:text-slate-100",
                    )}
                  >
                    <it.icon className="size-4 shrink-0" />
                    <span className="flex-1 truncate">{it.label}</span>
                    {it.soon && <span className="rounded border border-slate-600/60 px-1.5 text-[9px] font-semibold uppercase tracking-wider text-slate-500">Em breve</span>}
                    {it.admin && <span className="rounded border border-amber-400/40 px-1.5 text-[9px] font-semibold uppercase tracking-wider text-amber-300">Super</span>}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      <div className="mt-auto rounded-xl border border-[#1E2E48] bg-[#131D2E] p-3 text-xs text-slate-400">
        <p className="font-semibold text-slate-200">{ctx.data?.plan.name ? `Plano ${ctx.data.plan.name}` : "NEXORA ONE"}</p>
        <p className="mt-0.5">Sua empresa. Tudo conectado.</p>
      </div>
    </nav>
  );

  return (
    <div className="min-h-screen bg-[#101827] lg:pl-[260px]">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[260px] border-r border-[#1E293B] bg-[#0B0F19] lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-[270px] border-r border-[#1E293B] bg-[#0B0F19] nx-rise">
            <button data-testid="nav-close-btn" aria-label="Fechar menu" className="absolute right-3 top-5 text-slate-400" onClick={() => setOpen(false)}><X className="size-5" /></button>
            {sidebar}
          </aside>
        </div>
      )}

      <header className="sticky top-0 z-40 flex h-16 items-center justify-between gap-3 border-b border-[#1E293B] bg-[#101827]/80 px-4 backdrop-blur-xl sm:px-6">
        <div className="flex min-w-0 items-center gap-2">
          <Button variant="ghost" size="icon" className="lg:hidden" data-testid="nav-open-btn" aria-label="Abrir menu" onClick={() => setOpen(true)}><Menu className="size-5" /></Button>
          <DropdownMenu>
            <DropdownMenuTrigger
              data-testid="company-switcher"
              className="flex min-w-0 items-center gap-2 rounded-lg border border-[#1E2E48] bg-[#131D2E] px-3 py-1.5 text-left text-sm transition-colors duration-150 hover:border-blue-500/50"
            >
              <Building2 className="size-4 shrink-0 text-cyan-300" />
              <span className="truncate font-medium text-slate-100" data-testid="active-company-name">{ctx.data?.company.name ?? active?.name ?? "Empresa"}</span>
              <ChevronsUpDown className="size-3.5 shrink-0 text-slate-500" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64">
              <DropdownMenuGroup>
                <DropdownMenuLabel>Suas empresas</DropdownMenuLabel>
                {me.data?.companies.map((c) => (
                  <DropdownMenuItem key={c.id} data-testid={`company-option-${c.id}`} onClick={() => c.id !== ctx.data?.company.id && switchTo(c.id)}>
                    <span className="flex-1 truncate">{c.name}</span>
                    {c.id === ctx.data?.company.id && <span className="text-xs text-cyan-300">ativa</span>}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem data-testid="company-new-btn" onClick={() => window.location.assign("/onboarding?new=1")}>
                <Plus className="size-4" /> Nova empresa
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {ctx.data && <Pill tone="ai" className="hidden sm:inline-flex" testId="role-badge">{ctx.data.role_label}</Pill>}
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger data-testid="user-menu-btn" className="flex items-center gap-2 rounded-full transition-opacity duration-150 hover:opacity-90">
            {user?.imageUrl
              ? <img src={user.imageUrl} alt="" className="size-8 rounded-full border border-[#26354F]" />
              : <div className="grid size-8 place-items-center rounded-full bg-blue-600 text-xs font-bold">{(me.data?.user.email ?? "?")[0]?.toUpperCase()}</div>}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuGroup>
              <DropdownMenuLabel>
                <p className="truncate font-medium text-slate-100">{me.data?.user.name ?? "Usuário"}</p>
                <p className="truncate text-xs font-normal text-slate-400">{me.data?.user.email}</p>
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem data-testid="sign-out-btn" variant="destructive" onClick={() => void endSession(() => signOut())}>
              <LogOut className="size-4" /> Sair
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      <SubscriptionBanner />
      {ctxErr?.status === 423 && (
        <div data-testid="suspended-banner" className="m-6 rounded-xl border border-rose-400/30 bg-rose-500/10 p-4 text-sm text-rose-200">
          Conta da empresa suspensa pela equipe Nexora. Entre em contato com o suporte.
        </div>
      )}
      <main key={location.pathname} className="mx-auto max-w-[1400px] px-4 py-6 pb-24 sm:px-6 lg:py-8 lg:pb-24">
        <Outlet />
      </main>
      {ctx.data && ctx.can("ai.assistant") && ctx.can("finance.view") && ctx.moduleOn("ai") && !location.pathname.startsWith("/app/ai") && <ChatDock />}
    </div>
  );
}
