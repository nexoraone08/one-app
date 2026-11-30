import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download, Lock, OctagonX, Plug } from "lucide-react";
import { Field, PageHeader, Panel, Pill, nativeSelect } from "@/components/common/ui-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { apiGet, apiPatch, errorMessage } from "@/lib/api";
import { COMM_LABELS, fmtDate, money } from "@/lib/format";
import type { CommMode, Integration } from "@/lib/types";
import { useCatalog, useCtx } from "@/hooks/useCtx";
import { cn } from "@/lib/utils";

export default function Settings() {
  const ctx = useCtx();
  const cat = useCatalog();
  const qc = useQueryClient();
  const integ = useQuery({ queryKey: ["integrations"], queryFn: () => apiGet<Integration[]>("/integrations"), enabled: Boolean(ctx.data) });
  const [profile, setProfile] = useState({ name: "", document: "", segment: "", phone: "" });
  useEffect(() => {
    if (ctx.data) {
      const c = ctx.data.company;
      setProfile({ name: c.name, document: c.document ?? "", segment: c.segment ?? "", phone: c.phone ?? "" });
    }
  }, [ctx.data]);
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["context"] }); void qc.invalidateQueries({ queryKey: ["me"] }); };
  const onError = (e: unknown) => toast.error(errorMessage(e));
  const saveProfile = useMutation({ mutationFn: () => apiPatch("/company", { ...profile, document: profile.document || null, phone: profile.phone || null }), onSuccess: () => { toast.success("Dados salvos"); refresh(); }, onError });
  const owner = useMutation({ mutationFn: (body: Record<string, unknown>) => apiPatch("/company/owner-settings", body), onSuccess: () => { toast.success("Configuração aplicada e registrada"); refresh(); }, onError });

  const d = ctx.data;
  const isOwner = ctx.can("settings.owner");
  const downloadMyData = async () => {
    try {
      const data = await apiGet<unknown>("/lgpd/my-data");
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const a = document.createElement("a"); a.href = url; a.download = "meus-dados-nexora.json"; a.click(); URL.revokeObjectURL(url);
    } catch (e) { onError(e); }
  };

  return (
    <div>
      <PageHeader eyebrow="Sistema" title="Configurações" subtitle="Dados da empresa, módulos, comunicação, plano e integrações." />
      <div className="grid gap-6 xl:grid-cols-2">
        <div className="space-y-6">
          {isOwner && d && (
            <Panel className={cn("p-5", d.settings.messaging_block && "border-rose-400/40")} testId="messaging-block-card">
              <div className="flex items-start justify-between gap-4">
                <div className="flex gap-3">
                  <OctagonX className={cn("mt-0.5 size-5 shrink-0", d.settings.messaging_block ? "text-rose-300" : "text-slate-500")} />
                  <div>
                    <p className="font-heading font-semibold text-white">Bloqueio geral de mensagens automáticas</p>
                    <p className="mt-1 text-sm text-slate-400">Interrompe imediatamente todas as mensagens automáticas da empresa. Prevalece sobre qualquer agendamento, IA ou automação.</p>
                  </div>
                </div>
                <Switch data-testid="toggle-global-messaging-block" checked={d.settings.messaging_block} disabled={owner.isPending}
                  onCheckedChange={(v: boolean) => owner.mutate({ messaging_block: v })} />
              </div>
              {d.settings.messaging_block && <Pill tone="danger" className="mt-3" testId="messaging-block-active">Bloqueio ativo</Pill>}
            </Panel>
          )}

          {d && d.modules.collections && (
            <Panel className="space-y-3 p-5" testId="collection-settings-card">
              <p className="font-heading font-semibold text-white">Regras de envio das cobranças</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Horário permitido — início"><Input data-testid="input-window-start" type="time" disabled={!isOwner} defaultValue={d.settings.collection_window_start} onBlur={(e) => e.target.value !== d.settings.collection_window_start && owner.mutate({ collection_window_start: e.target.value })} /></Field>
                <Field label="Horário permitido — fim"><Input data-testid="input-window-end" type="time" disabled={!isOwner} defaultValue={d.settings.collection_window_end} onBlur={(e) => e.target.value !== d.settings.collection_window_end && owner.mutate({ collection_window_end: e.target.value })} /></Field>
              </div>
              <label className="flex items-center justify-between gap-2 text-sm text-slate-300">Não enviar em domingos e feriados nacionais (passa para o próximo dia útil)
                <Switch data-testid="toggle-skip-holidays" checked={d.settings.skip_sundays_holidays} disabled={!isOwner} onCheckedChange={(v: boolean) => owner.mutate({ skip_sundays_holidays: v })} />
              </label>
            </Panel>
          )}

          {d && (
            <Panel className="space-y-3 p-5" testId="catalog-settings-card">
              <div className="flex items-center justify-between gap-3">
                <div><p className="font-heading font-semibold text-white">Catálogo público</p><p className="text-xs text-slate-500">Link aberto para clientes verem produtos e pedirem pelo WhatsApp. Custos nunca aparecem.</p></div>
                <Switch data-testid="toggle-catalog-enabled" checked={d.settings.catalog_enabled} disabled={!isOwner || owner.isPending} onCheckedChange={(v: boolean) => owner.mutate({ catalog_enabled: v })} />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Endereço (slug)" hint="letras minúsculas, números e hífen"><Input data-testid="input-catalog-slug" disabled={!isOwner} defaultValue={d.settings.catalog_slug ?? ""} placeholder="minha-loja"
                  onBlur={(e) => { const v = e.target.value.trim().toLowerCase(); if (v && v !== d.settings.catalog_slug) owner.mutate({ catalog_slug: v }); }} /></Field>
                <Field label="WhatsApp para pedidos"><Input data-testid="input-catalog-whatsapp" disabled={!isOwner} defaultValue={d.settings.catalog_whatsapp ?? ""} placeholder="(11) 99999-0000"
                  onBlur={(e) => e.target.value !== (d.settings.catalog_whatsapp ?? "") && owner.mutate({ catalog_whatsapp: e.target.value })} /></Field>
              </div>
              {d.settings.catalog_enabled && d.settings.catalog_slug && (
                <a data-testid="catalog-public-link" href={`/c/${d.settings.catalog_slug}`} target="_blank" rel="noreferrer" className="block truncate text-sm text-sky-400 hover:text-sky-300">{window.location.origin}/c/{d.settings.catalog_slug}</a>
              )}
            </Panel>
          )}

          <Panel className="space-y-4 p-5">
            <p className="font-heading font-semibold text-white">Dados da empresa</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Nome"><Input data-testid="settings-company-name" value={profile.name} disabled={!ctx.can("settings.manage")} onChange={(e) => setProfile({ ...profile, name: e.target.value })} /></Field>
              <Field label="CPF/CNPJ"><Input data-testid="settings-company-document" value={profile.document} disabled={!ctx.can("settings.manage")} onChange={(e) => setProfile({ ...profile, document: e.target.value })} /></Field>
              <Field label="Telefone"><Input data-testid="settings-company-phone" value={profile.phone} disabled={!ctx.can("settings.manage")} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} /></Field>
              <Field label="Segmento"><Input data-testid="settings-company-segment" value={profile.segment} disabled={!ctx.can("settings.manage")} onChange={(e) => setProfile({ ...profile, segment: e.target.value })} /></Field>
            </div>
            {ctx.can("settings.manage") && <Button data-testid="btn-save-settings" disabled={saveProfile.isPending} onClick={() => saveProfile.mutate()}>Salvar dados</Button>}
          </Panel>

          {d && (
            <Panel className="space-y-4 p-5" testId="owner-settings-card">
              <div className="flex items-center justify-between">
                <p className="font-heading font-semibold text-white">Módulos e preferências</p>
                {!isOwner && <Pill tone="muted"><Lock className="size-3" /> Exclusivo do proprietário</Pill>}
              </div>
              <ul className="space-y-2">
                {cat.data?.modules.map((m) => {
                  const inPlan = d.plan.modules.includes(m.key);
                  return (
                    <li key={m.key} className="flex items-center justify-between gap-3 rounded-lg border border-[#1E2E48] px-3 py-2.5" data-testid={`module-row-${m.key}`}>
                      <div>
                        <p className="text-sm text-slate-200">{m.label}</p>
                        <p className="text-xs text-slate-500">{!m.available ? "Em desenvolvimento — próximas fases" : !inPlan ? "Não incluído no seu plano" : "Disponível no seu plano"}</p>
                      </div>
                      <Switch data-testid={`toggle-module-${m.key}`} checked={Boolean(d.modules[m.key])} disabled={!isOwner || !m.available || !inPlan || owner.isPending}
                        onCheckedChange={(v: boolean) => owner.mutate({ modules: { [m.key]: v } })} />
                    </li>
                  );
                })}
              </ul>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Comunicação padrão de novos clientes">
                  <select data-testid="select-default-comm" className={nativeSelect} disabled={!isOwner} value={d.settings.default_comm_mode} onChange={(e) => owner.mutate({ default_comm_mode: e.target.value as CommMode })}>
                    {Object.entries(COMM_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                </Field>
                <div className="space-y-2 pt-5">
                  <label className="flex items-center justify-between gap-2 text-sm text-slate-300">Baixa automática de estoque na venda
                    <Switch data-testid="toggle-stock-auto-deduct" checked={d.settings.stock_auto_deduct} disabled={!isOwner || !d.modules.stock} onCheckedChange={(v: boolean) => owner.mutate({ stock_auto_deduct: v })} />
                  </label>
                  <label className="flex items-center justify-between gap-2 text-sm text-slate-300">Permitir estoque negativo
                    <Switch data-testid="toggle-allow-negative" checked={d.settings.allow_negative_stock} disabled={!isOwner || !d.modules.stock} onCheckedChange={(v: boolean) => owner.mutate({ allow_negative_stock: v })} />
                  </label>
                </div>
              </div>
            </Panel>
          )}
        </div>

        <div className="space-y-6">
          {d && (
            <Panel className="p-5" testId="plan-card">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Assinatura NEXORA ONE</p>
              <div className="mt-2 flex items-end justify-between">
                <p className="font-heading text-2xl font-bold text-white">Plano {d.plan.name}</p>
                <p className="text-slate-300">{money(d.plan.price)}<span className="text-xs text-slate-500">/mês</span></p>
              </div>
              <p className="mt-1 text-sm text-slate-400">
                {d.subscription.status === "trialing" ? `Teste grátis até ${fmtDate(d.subscription.trial_ends_at)}` : `Situação: ${d.subscription.status}`}
              </p>
              <div className="mt-4 grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
                {([["Usuários", d.plan.limits.users], ["Clientes", d.plan.limits.clients], ["Vendas/mês", d.plan.limits.sales_month], ["Mensagens/mês", d.plan.limits.messages_month], ["IA/mês", d.plan.limits.ai_requests_month], ["Armazenamento", `${d.plan.limits.storage_mb ?? 0} MB`]] as const).map(([k, v]) => (
                  <div key={k} className="rounded-lg border border-[#1E2E48] p-2"><p className="text-[10px] uppercase tracking-wider text-slate-500">{k}</p><p className="font-semibold text-slate-200">{v ?? "—"}</p></div>
                ))}
              </div>
              <p className="mt-4 rounded-lg border border-amber-400/20 bg-amber-400/5 p-3 text-xs text-amber-100/80">Contratação e pagamento da assinatura: gateway pendente de configuração. Nenhuma cobrança será feita sem sua autorização. Esta assinatura é separada das cobranças que sua empresa faz aos clientes.</p>
            </Panel>
          )}

          <Panel className="p-5" testId="integrations-card">
            <p className="mb-3 flex items-center gap-2 font-heading font-semibold text-white"><Plug className="size-4 text-cyan-300" /> Integrações</p>
            <ul className="space-y-3">
              {integ.data?.map((i) => (
                <li key={i.key} className="rounded-xl border border-[#1E2E48] p-3" data-testid={`card-integration-${i.key}`}>
                  <div className="flex items-center justify-between gap-2"><p className="text-sm font-medium text-slate-100">{i.name}</p><Pill tone={i.status === "active" ? "success" : "warning"}>{i.status === "active" ? "Ativa" : "Pendente de configuração"}</Pill></div>
                  <p className="mt-1 text-xs text-slate-500">{i.category} · {i.description}</p>
                </li>
              ))}
            </ul>
          </Panel>

          <Panel className="p-5">
            <p className="font-heading font-semibold text-white">Privacidade (LGPD)</p>
            <p className="mt-1 text-sm text-slate-400">Baixe os dados pessoais que a plataforma mantém sobre você. Dados de clientes podem ser exportados na ficha de cada cliente.</p>
            <Button variant="outline" className="mt-3" data-testid="btn-download-my-data" onClick={() => void downloadMyData()}><Download className="size-4" /> Baixar meus dados</Button>
          </Panel>
        </div>
      </div>
    </div>
  );
}
