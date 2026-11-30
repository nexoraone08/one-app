import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Crown } from "lucide-react";
import { Empty, PageHeader, Panel, Pill, nativeSelect } from "@/components/common/ui-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { apiGet, apiPatch, errorMessage } from "@/lib/api";
import { fmtDate, fmtDateTime, money } from "@/lib/format";
import type { AdminCompany, AdminOverview, AuditEntry, Plan } from "@/lib/types";
import { useMe } from "@/hooks/useCtx";

const SUB_LABEL: Record<string, string> = { trialing: "Em teste", trial_expired: "Teste expirado", active: "Ativa", past_due: "Inadimplente", cancelled: "Cancelada" };

function PlanEditor({ plan }: { plan: Plan }) {
  const qc = useQueryClient();
  const [price, setPrice] = useState(plan.price);
  const [limits, setLimits] = useState(plan.limits);
  const save = useMutation({
    mutationFn: () => apiPatch(`/admin/plans/${plan.id}`, { price, limits }),
    onSuccess: () => { toast.success(`Plano ${plan.name} atualizado`); void qc.invalidateQueries({ queryKey: ["admin"] }); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Panel className="space-y-3 p-4" testId={`plan-editor-${plan.id}`}>
      <div className="flex items-center justify-between"><p className="font-heading font-semibold text-white">{plan.name}</p><Pill tone="ai">{plan.modules.join(", ")}</Pill></div>
      <label className="block text-xs text-slate-400">Preço mensal (R$)<Input data-testid={`plan-price-${plan.id}`} type="number" step="0.01" value={price} onChange={(e) => setPrice(Number(e.target.value))} /></label>
      <div className="grid grid-cols-2 gap-2">
        {(Object.keys(plan.limits) as (keyof Plan["limits"])[]).map((k) => (
          <label key={k} className="text-xs text-slate-400">{k}<Input type="number" data-testid={`plan-limit-${plan.id}-${k}`} value={limits[k] ?? 0} onChange={(e) => setLimits({ ...limits, [k]: Number(e.target.value) })} /></label>
        ))}
      </div>
      <Button size="sm" data-testid={`plan-save-${plan.id}`} disabled={save.isPending} onClick={() => save.mutate()}>Salvar plano</Button>
    </Panel>
  );
}

export default function Admin() {
  const me = useMe();
  const qc = useQueryClient();
  const isAdmin = Boolean(me.data?.user.platform_admin);
  const ov = useQuery({ queryKey: ["admin", "overview"], queryFn: () => apiGet<AdminOverview>("/admin/overview"), enabled: isAdmin });
  const companies = useQuery({ queryKey: ["admin", "companies"], queryFn: () => apiGet<AdminCompany[]>("/admin/companies"), enabled: isAdmin });
  const plans = useQuery({ queryKey: ["admin", "plans"], queryFn: () => apiGet<Plan[]>("/admin/plans"), enabled: isAdmin });
  const logs = useQuery({ queryKey: ["admin", "logs"], queryFn: () => apiGet<AuditEntry[]>("/admin/logs"), enabled: isAdmin });
  const update = useMutation({
    mutationFn: (p: { id: string; body: Record<string, unknown> }) => apiPatch(`/admin/companies/${p.id}`, p.body),
    onSuccess: () => { toast.success("Conta atualizada"); void qc.invalidateQueries({ queryKey: ["admin"] }); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (me.data && !isAdmin) return <Empty testId="admin-forbidden" title="Área exclusiva da equipe Nexora" hint="Você não tem acesso a este painel." />;
  const o = ov.data;

  return (
    <div>
      <PageHeader eyebrow="Plataforma" title="Nexora Admin" subtitle="Painel exclusivo da equipe Nexora — separado do painel de cada empresa cliente." actions={<Pill tone="warning"><Crown className="size-3" /> Super admin</Pill>} />
      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {([
          ["Empresas", o?.companies_total, `${o?.companies_active ?? 0} ativas · ${o?.new_companies_30d ?? 0} novas em 30d`],
          ["Receita recorrente (MRR)", money(o?.mrr), `${o?.paying ?? 0} assinatura(s) paga(s)`],
          ["Em teste", o?.trialing, `${o?.trial_expired ?? 0} teste(s) expirado(s)`],
          ["Inadimplência / suspensões", `${o?.past_due ?? 0} / ${o?.companies_suspended ?? 0}`, `${o?.companies_cancelled ?? 0} cancelada(s)`],
          ["Usuários", o?.users_total, "Contas na plataforma"],
          ["Vendas registradas", o?.sales_total, "Todas as empresas"],
          ["Consumo de IA (mês)", o?.ai_usage_month, "Módulo de IA ainda não ativo"],
          ["Mensagens (mês)", o?.messages_month, "WhatsApp pendente de configuração"],
        ] as const).map(([k, v, h]) => (
          <Panel key={k} className="p-4" testId={`admin-kpi-${k.split(" ")[0].toLowerCase()}`}>
            <p className="text-xs uppercase tracking-wider text-slate-500">{k}</p>
            <p className="mt-2 font-heading text-2xl font-bold text-white">{v ?? "—"}</p>
            <p className="text-xs text-slate-500">{h}</p>
          </Panel>
        ))}
      </div>

      <Tabs defaultValue="companies">
        <TabsList>
          <TabsTrigger value="companies" data-testid="admin-tab-companies">Empresas</TabsTrigger>
          <TabsTrigger value="plans" data-testid="admin-tab-plans">Planos</TabsTrigger>
          <TabsTrigger value="logs" data-testid="admin-tab-logs">Logs</TabsTrigger>
        </TabsList>
        <TabsContent value="companies" className="mt-4">
          <Panel className="overflow-hidden">
            <Table>
              <TableHeader><TableRow><TableHead>Empresa</TableHead><TableHead>Plano / assinatura</TableHead><TableHead className="hidden md:table-cell">Uso</TableHead><TableHead>Conta</TableHead><TableHead>Ações</TableHead></TableRow></TableHeader>
              <TableBody>
                {companies.data?.map((c) => (
                  <TableRow key={c.id} data-testid={`admin-company-row-${c.id}`}>
                    <TableCell><p className="font-medium text-slate-100">{c.name}</p><p className="text-xs text-slate-500">{c.owner_email} · {fmtDate(c.created_at)}</p></TableCell>
                    <TableCell>
                      <select className={`${nativeSelect} mb-1 h-8 w-36`} data-testid={`admin-plan-select-${c.id}`} value={c.subscription.plan_id} onChange={(e) => update.mutate({ id: c.id, body: { plan_id: e.target.value } })}>
                        {plans.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                      <p className="text-xs text-slate-400">{SUB_LABEL[c.subscription.status] ?? c.subscription.status}{c.subscription.status === "trialing" && ` · ${c.subscription.trial_days_left}d`}</p>
                    </TableCell>
                    <TableCell className="hidden text-xs text-slate-400 md:table-cell">{c.members} usuário(s) · {c.clients} clientes · {c.sales} vendas</TableCell>
                    <TableCell><Pill tone={c.status === "active" ? "success" : "danger"}>{c.status === "active" ? "Ativa" : c.status === "suspended" ? "Suspensa" : "Cancelada"}</Pill></TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        <Button size="xs" variant="outline" data-testid={`admin-extend-trial-${c.id}`} onClick={() => update.mutate({ id: c.id, body: { extend_trial_days: 7 } })}>+7d teste</Button>
                        {c.status === "active"
                          ? <Button size="xs" variant="destructive" data-testid={`admin-suspend-${c.id}`} onClick={() => confirm(`Suspender ${c.name}?`) && update.mutate({ id: c.id, body: { status: "suspended", reason: "manual" } })}>Suspender</Button>
                          : <Button size="xs" data-testid={`admin-reactivate-${c.id}`} onClick={() => update.mutate({ id: c.id, body: { status: "active" } })}>Reativar</Button>}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Panel>
        </TabsContent>
        <TabsContent value="plans" className="mt-4">
          <p className="mb-3 text-sm text-slate-400">Valores de referência editáveis. Alterações valem para as próximas cobranças (gateway pendente de configuração).</p>
          <div className="grid gap-4 lg:grid-cols-3">{plans.data?.map((p) => <PlanEditor key={`${p.id}-${p.price}`} plan={p} />)}</div>
        </TabsContent>
        <TabsContent value="logs" className="mt-4">
          <Panel className="divide-y divide-[#1E2E48]">
            {logs.data?.length === 0 && <p className="p-4 text-sm text-slate-500">Nenhuma ação administrativa registrada.</p>}
            {logs.data?.map((l) => <div key={l.id} className="p-3 text-sm"><p className="text-slate-200">{l.summary}</p><p className="text-xs text-slate-500">{fmtDateTime(l.created_at)} · {l.actor_name}</p></div>)}
          </Panel>
        </TabsContent>
      </Tabs>
    </div>
  );
}
