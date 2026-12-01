import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { RichText } from "@/pages/Ai";
import { AlertTriangle, ArrowRight, CalendarClock, Loader2, Package, Plus, RefreshCw, Sparkles, TrendingUp, UserPlus } from "lucide-react";
import { Empty, PageHeader, Panel, Pill } from "@/components/common/ui-kit";
import { Button, buttonVariants } from "@/components/ui/button";
import { ApiError, apiGet, apiPost, errorMessage } from "@/lib/api";
import { SALE_STATUS, fmtDate, money } from "@/lib/format";
import type { DailySummary, Dashboard as DashboardData, Integration } from "@/lib/types";
import { useCtx, useMe } from "@/hooks/useCtx";
import { cn } from "@/lib/utils";

function Kpi({ label, value, hint, accent, testId, big }: { label: string; value: string; hint?: string; accent: string; testId: string; big?: boolean }) {
  return (
    <Panel testId={testId} className={cn("relative overflow-hidden p-5 nx-rise", big && "sm:col-span-2")}>
      <div className={cn("absolute inset-x-0 top-0 h-px", accent)} />
      <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">{label}</p>
      <p className={cn("mt-3 font-heading font-bold tracking-tight text-white", big ? "text-3xl sm:text-4xl" : "text-2xl")} data-testid={`${testId}-value`}>{value}</p>
      {hint && <p className="mt-1.5 text-xs text-slate-500">{hint}</p>}
    </Panel>
  );
}

export default function Dashboard() {
  const ctx = useCtx();
  const me = useMe();
  const enabled = ctx.can("dashboard.view");
  const dash = useQuery({ queryKey: ["dashboard"], queryFn: () => apiGet<DashboardData>("/dashboard"), enabled });
  const integ = useQuery({ queryKey: ["integrations"], queryFn: () => apiGet<Integration[]>("/integrations"), enabled: Boolean(ctx.data) });
  const d = dash.data && !dash.isError ? dash.data : null;
  const qc = useQueryClient();
  const aiOn = ctx.can("ai.assistant") && ctx.can("finance.view") && ctx.moduleOn("ai");
  const daily = useQuery({ queryKey: ["daily-summary"], queryFn: () => apiGet<DailySummary | null>("/ai/daily-summary"), enabled: aiOn });
  const genDaily = useMutation({ mutationFn: () => apiPost<DailySummary>("/ai/daily-summary/generate"), onSuccess: () => void qc.invalidateQueries({ queryKey: ["daily-summary"] }), onError: (e) => toast.error(errorMessage(e)) });

  const noCompany = me.data?.companies.length === 0 || (ctx.error instanceof ApiError && ctx.error.status === 409);
  if (noCompany && me.data?.user.platform_admin) {
    return (
      <Empty testId="no-company-admin" title="Você ainda não tem empresa cadastrada"
        hint="Como membro da equipe Nexora, você pode acessar o painel administrativo ou cadastrar uma empresa própria."
        action={<div className="flex gap-2"><Link to="/app/admin" className={buttonVariants()}>Nexora Admin</Link><a href="/onboarding?new=1" className={buttonVariants({ variant: "outline" })}>Cadastrar empresa</a></div>} />
    );
  }
  if (ctx.data && !enabled) {
    return <Empty testId="dashboard-no-access" title={`Olá! Você acessa como ${ctx.data.role_label}.`} hint="Use o menu para abrir os módulos liberados para o seu perfil." />;
  }

  return (
    <div>
      <PageHeader
        eyebrow="Visão geral"
        title={ctx.data?.company.name ?? "Painel"}
        subtitle={d ? `Indicadores reais da sua empresa · hoje ${fmtDate(d.today)}` : "Carregando indicadores…"}
        actions={
          <>
            {ctx.can("clients.manage") && <Link to="/app/clients?new=1" data-testid="quick-new-client" className={buttonVariants({ variant: "outline" })}><UserPlus className="size-4" /> Cliente</Link>}
            {ctx.can("products.manage") && <Link to="/app/products?new=1" data-testid="quick-new-product" className={buttonVariants({ variant: "outline" })}><Package className="size-4" /> Produto</Link>}
            {ctx.can("sales.create") && <Link to="/app/sales/new" data-testid="quick-new-sale" className={buttonVariants()}><Plus className="size-4" /> Nova venda</Link>}
          </>
        }
      />

      {aiOn && (
        <Panel className="relative mb-6 overflow-hidden p-5" testId="daily-summary-card">
          <div className="nx-beam pointer-events-none absolute inset-0 opacity-30" />
          <div className="relative flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 font-heading font-semibold text-white"><Sparkles className="size-4 text-cyan-300" /> Resumo do dia (IA)</p>
            <div className="flex items-center gap-2">
              {daily.data && <span className="text-xs text-slate-500">{daily.data.source === "cron" ? "gerado às 7h" : "gerado manualmente"} · {fmtDate(daily.data.date)}</span>}
              <Button size="sm" variant="outline" data-testid="daily-summary-generate-btn" disabled={genDaily.isPending} onClick={() => genDaily.mutate()}>{genDaily.isPending ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />} {daily.data ? "Atualizar" : "Gerar agora"}</Button>
            </div>
          </div>
          <div className="relative mt-3 text-sm leading-relaxed text-slate-300" data-testid="daily-summary-text">
            {daily.data ? <RichText text={daily.data.text} /> : <p className="text-slate-500">O resumo é gerado automaticamente todas as manhãs às 7h com vendas de ontem, vencimentos do dia e quem cobrar.</p>}
          </div>
        </Panel>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi big testId="kpi-total-vendido" label="Total vendido (faturamento)" value={money(d?.total_sold)} hint={`${d?.sales_count ?? 0} venda(s) não canceladas`} accent="bg-gradient-to-r from-blue-500 to-cyan-400" />
        <Kpi testId="kpi-total-recebido" label="Total recebido" value={money(d?.total_received)} hint="Pagamentos confirmados" accent="bg-emerald-400" />
        <Kpi testId="kpi-pendente" label="Total pendente" value={money(d?.total_pending)} hint="Saldo a receber" accent="bg-amber-400" />
        <Kpi testId="kpi-em-atraso" label="Em atraso" value={money(d?.total_overdue)} hint={`${d?.overdue_installments ?? 0} parcela(s) vencida(s)`} accent="bg-rose-400" />
        <Kpi testId="kpi-previsao" label="Previsão 30 dias" value={money(d?.forecast_30d)} hint={`${d?.forecast_installments ?? 0} parcela(s) a vencer`} accent="bg-cyan-400" />
        <Kpi testId="kpi-vendas-mes" label="Vendido no mês" value={money(d?.sold_month)} accent="bg-blue-400" />
        <Kpi testId="kpi-recebido-mes" label="Recebido no mês" value={money(d?.received_month)} accent="bg-emerald-400" />
        <Kpi testId="kpi-lucro-estimado" label="Lucro bruto estimado (mês)" value={money(d?.estimated_profit_month)} hint="Vendas do mês − custo dos produtos" accent="bg-violet-400" />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        <Panel className="p-5" testId="recent-sales-widget">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-heading text-lg font-semibold text-white">Vendas recentes</h2>
            <Link to="/app/sales" className="flex items-center gap-1 text-sm text-sky-400 hover:text-sky-300">Ver todas <ArrowRight className="size-3.5" /></Link>
          </div>
          {d && d.recent_sales.length === 0 && <Empty title="Nenhuma venda registrada" hint="Cadastre um cliente e um produto, depois registre sua primeira venda." />}
          <ul className="divide-y divide-[#1E2E48]">
            {d?.recent_sales.map((s) => (
              <li key={s.id}>
                <Link to={`/app/sales/${s.id}`} data-testid={`recent-sale-${s.number}`} className="flex items-center justify-between gap-3 py-3 transition-colors duration-150 hover:text-white">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-100">#{s.number} · {s.client_name}</p>
                    <p className="text-xs text-slate-500">{fmtDate(s.date)} · {s.paid_count}/{s.installments.length} paga(s)</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <span className="font-heading text-sm font-semibold text-white">{money(s.total)}</span>
                    <Pill tone={SALE_STATUS[s.display_status].tone}>{SALE_STATUS[s.display_status].label}</Pill>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>

        <div className="space-y-6">
          <Panel className="p-5" testId="upcoming-widget">
            <h2 className="mb-3 flex items-center gap-2 font-heading text-lg font-semibold text-white"><CalendarClock className="size-4 text-cyan-300" /> Vencimentos</h2>
            {d && d.upcoming.length === 0 && <p className="text-sm text-slate-500">Nenhuma parcela vencida ou a vencer em 30 dias.</p>}
            <ul className="space-y-2">
              {d?.upcoming.map((u) => (
                <li key={`${u.sale_id}-${u.installment_number}`}>
                  <Link to={`/app/sales/${u.sale_id}`} className="flex items-center justify-between rounded-lg border border-[#1E2E48] px-3 py-2 text-sm transition-colors duration-150 hover:border-blue-500/50">
                    <span className="min-w-0 truncate text-slate-200">{u.client_name} <span className="text-slate-500">· #{u.number} p{u.installment_number}</span></span>
                    <span className={cn("shrink-0 text-xs font-semibold", u.overdue ? "text-rose-300" : "text-slate-300")}>{fmtDate(u.due_date)} · {money(u.remaining)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Panel>

          {d && d.low_stock > 0 && (
            <Link to="/app/products" data-testid="low-stock-alert" className="flex items-center gap-3 rounded-2xl border border-amber-400/30 bg-amber-500/10 p-4 text-sm text-amber-200">
              <AlertTriangle className="size-5" /> {d.low_stock} produto(s) com estoque no mínimo ou abaixo.
            </Link>
          )}

          <Panel className="p-5" testId="integrations-status-card">
            <h2 className="mb-3 flex items-center gap-2 font-heading text-lg font-semibold text-white"><TrendingUp className="size-4 text-cyan-300" /> Integrações</h2>
            <ul className="space-y-2">
              {integ.data?.map((i) => (
                <li key={i.key} className="flex items-center justify-between text-sm" data-testid={`integration-status-${i.key}`}>
                  <span className="text-slate-300">{i.name}</span>
                  <Pill tone={i.status === "active" ? "success" : "warning"}>{i.status === "active" ? "Ativa" : "Pendente de configuração"}</Pill>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>
    </div>
  );
}
