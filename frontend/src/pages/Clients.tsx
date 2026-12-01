import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Archive, ArchiveRestore, Download, MessageCircle, Pencil, Plus, Receipt, Search } from "lucide-react";
import { Empty, Field, PageHeader, Panel, Pill, nativeSelect } from "@/components/common/ui-kit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { apiDelete, apiGet, apiPatch, apiPost, apiPut, errorMessage } from "@/lib/api";
import { COMM_LABELS, SALE_STATUS, fmtDate, fmtDateTime, money, waLink } from "@/lib/format";
import type { Client, ClientDetail, ClientIn, CommMode, PortalLink, PortalLinkStatus } from "@/lib/types";
import { useCtx } from "@/hooks/useCtx";

const EMPTY: ClientIn = { name: "", phone: "", whatsapp: "", email: "", address: "", document: "", notes: "" };
const COMM_TONE = { auto: "ai", manual: "info", none: "danger" } as const;

function ClientForm({ open, onOpenChange, initial }: { open: boolean; onOpenChange: (o: boolean) => void; initial: Client | null }) {
  const qc = useQueryClient();
  const [form, setForm] = useState<ClientIn>(EMPTY);
  useEffect(() => {
    if (open) setForm(initial ? { ...EMPTY, ...Object.fromEntries(Object.entries(initial).map(([k, v]) => [k, v ?? ""])) } as ClientIn : EMPTY);
  }, [open, initial]);
  const save = useMutation({
    mutationFn: (body: ClientIn) => (initial ? apiPut<Client>(`/clients/${initial.id}`, body) : apiPost<Client>("/clients", body)),
    onSuccess: () => {
      toast.success(initial ? "Cliente atualizado" : "Cliente cadastrado");
      void qc.invalidateQueries({ queryKey: ["clients"] });
      void qc.invalidateQueries({ queryKey: ["client"] });
      onOpenChange(false);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const set = (k: keyof ClientIn) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>{initial ? "Editar cliente" : "Novo cliente"}</DialogTitle></DialogHeader>
        <form
          id="client-form"
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            const clean = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, typeof v === "string" && v.trim() === "" && k !== "name" ? null : v])) as unknown as ClientIn;
            save.mutate(clean);
          }}
        >
          <div className="sm:col-span-2"><Field label="Nome *"><Input data-testid="client-name-input" required minLength={2} value={form.name} onChange={set("name")} /></Field></div>
          <Field label="Telefone"><Input data-testid="client-phone-input" value={form.phone ?? ""} onChange={set("phone")} /></Field>
          <Field label="WhatsApp"><Input data-testid="client-whatsapp-input" value={form.whatsapp ?? ""} onChange={set("whatsapp")} placeholder="(11) 99999-0000" /></Field>
          <Field label="E-mail"><Input data-testid="client-email-input" type="email" value={form.email ?? ""} onChange={set("email")} /></Field>
          <Field label="CPF/CNPJ (opcional)"><Input data-testid="client-document-input" value={form.document ?? ""} onChange={set("document")} /></Field>
          <div className="sm:col-span-2"><Field label="Endereço (opcional)"><Input data-testid="client-address-input" value={form.address ?? ""} onChange={set("address")} /></Field></div>
          <div className="sm:col-span-2"><Field label="Observações"><Textarea data-testid="client-notes-input" value={form.notes ?? ""} onChange={set("notes")} /></Field></div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} data-testid="client-form-cancel">Cancelar</Button>
          <Button type="submit" form="client-form" disabled={save.isPending} data-testid="client-form-submit">Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ClientDrawer({ id, onClose, onEdit }: { id: string | null; onClose: () => void; onEdit: (c: Client) => void }) {
  const ctx = useCtx();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data: c } = useQuery({ queryKey: ["client", id], queryFn: () => apiGet<ClientDetail>(`/clients/${id}`), enabled: Boolean(id) });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["client", id] });
    void qc.invalidateQueries({ queryKey: ["clients"] });
  };
  const archive = useMutation({
    mutationFn: (archived: boolean) => apiPost(`/clients/${id}/archive?archived=${archived}`),
    onSuccess: (_d, archived) => { toast.success(archived ? "Cliente arquivado" : "Cliente restaurado"); refresh(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const comm = useMutation({
    mutationFn: (mode: CommMode) => apiPatch(`/clients/${id}/communication`, { comm_mode: mode }),
    onSuccess: () => { toast.success("Preferência de comunicação registrada"); refresh(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const exportData = async () => {
    try {
      const data = await apiGet<ClientDetail>(`/clients/${id}/export`);
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url; a.download = `cliente-${data.name.replace(/\s+/g, "-").toLowerCase()}-lgpd.json`; a.click();
      URL.revokeObjectURL(url);
    } catch (e) { toast.error(errorMessage(e)); }
  };
  const portal = useQuery({ queryKey: ["portal", id], queryFn: () => apiGet<PortalLinkStatus>(`/clients/${id}/portal-link`), enabled: Boolean(id) });
  const [linkState, setLinkState] = useState<{ clientId: string; url: string } | null>(null);
  // A generated link belongs to exactly one client: never show it in another client's drawer.
  const portalUrl = linkState && linkState.clientId === id ? linkState.url : null;
  const setPortalUrl = (url: string | null) => setLinkState(url && id ? { clientId: id, url } : null);
  const makeLink = useMutation({
    // The client id travels with the request, so a late response can only ever tag its own client.
    mutationFn: (clientId: string) => apiPost<PortalLink>(`/clients/${clientId}/portal-link`).then((l) => ({ l, clientId })),
    onSuccess: ({ l, clientId }) => { const url = `${window.location.origin}${l.path}`; setLinkState({ clientId, url }); void navigator.clipboard?.writeText(url); toast.success("Link gerado e copiado (o anterior foi revogado)"); void qc.invalidateQueries({ queryKey: ["portal", clientId] }); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const revokeLink = useMutation({
    mutationFn: () => apiDelete(`/clients/${id}/portal-link`),
    onSuccess: () => { setPortalUrl(null); toast.success("Link revogado"); void qc.invalidateQueries({ queryKey: ["portal", id] }); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const wa = c ? waLink(c.whatsapp || c.phone, `Olá, ${c.name}! Aqui é da ${ctx.data?.company.name ?? "nossa loja"}. ${c.balance > 0 ? `Consta um saldo em aberto de ${money(c.balance)}. Podemos combinar o pagamento?` : ""}`) : null;

  return (
    <Sheet open={Boolean(id)} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto border-l border-[#1E293B] bg-[#101827] sm:max-w-xl">
        <SheetHeader><SheetTitle className="font-heading text-xl" data-testid="client-drawer-name">{c?.name ?? "Cliente"}</SheetTitle></SheetHeader>
        {c && (
          <div className="space-y-5 px-4 pb-8">
            <div className="flex flex-wrap gap-2">
              {c.archived && <Pill tone="muted">Arquivado</Pill>}
              <Pill tone={COMM_TONE[c.comm_mode]} testId="client-drawer-comm">{COMM_LABELS[c.comm_mode]}</Pill>
              <span className="text-xs text-slate-500">Cliente desde {fmtDate(c.created_at)}</span>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <Panel className="p-3"><p className="text-[10px] uppercase tracking-wider text-slate-500">Comprado</p><p className="font-heading font-semibold text-white">{money(c.total_bought)}</p></Panel>
              <Panel className="p-3"><p className="text-[10px] uppercase tracking-wider text-slate-500">Saldo devedor</p><p className="font-heading font-semibold text-amber-300" data-testid="client-drawer-balance">{money(c.balance)}</p></Panel>
              <Panel className="p-3"><p className="text-[10px] uppercase tracking-wider text-slate-500">Vendas</p><p className="font-heading font-semibold text-white">{c.sales_count}</p></Panel>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              {([["Telefone", c.phone], ["WhatsApp", c.whatsapp], ["E-mail", c.email], ["Documento", c.document], ["Endereço", c.address]] as const).map(([k, v]) => (
                <div key={k} className="min-w-0"><dt className="text-xs text-slate-500">{k}</dt><dd className="truncate text-slate-200">{v || "—"}</dd></div>
              ))}
            </dl>
            {c.notes && <p className="rounded-lg border border-[#1E2E48] p-3 text-sm text-slate-300">{c.notes}</p>}

            <div className="flex flex-wrap gap-2">
              {ctx.can("sales.create") && !c.archived && <Button size="sm" data-testid="client-drawer-new-sale" onClick={() => navigate(`/app/sales/new?client=${c.id}`)}><Receipt className="size-4" /> Nova venda</Button>}
              {ctx.can("clients.manage") && <Button size="sm" variant="outline" data-testid="client-drawer-edit-btn" onClick={() => onEdit(c)}><Pencil className="size-4" /> Editar</Button>}
              {ctx.can("clients.manage") && (
                <Button size="sm" variant="outline" data-testid="client-drawer-archive-btn" disabled={archive.isPending} onClick={() => archive.mutate(!c.archived)}>
                  {c.archived ? <><ArchiveRestore className="size-4" /> Restaurar</> : <><Archive className="size-4" /> Arquivar</>}
                </Button>
              )}
              {wa && <a href={wa} target="_blank" rel="noreferrer" data-testid="client-drawer-whatsapp-btn" className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-emerald-400/30 px-2.5 text-sm text-emerald-300 transition-colors duration-150 hover:bg-emerald-500/10"><MessageCircle className="size-4" /> Abrir WhatsApp</a>}
              {ctx.can("clients.manage") && <Button size="sm" variant="ghost" data-testid="client-drawer-export-btn" onClick={() => void exportData()}><Download className="size-4" /> Dados (LGPD)</Button>}
            </div>
            {wa && <p className="-mt-3 text-xs text-slate-500">O WhatsApp abre com a mensagem preenchida; o envio é feito por você. Integração oficial: pendente de configuração.</p>}

            <Panel className="space-y-2 p-4" testId="client-portal-card">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Área do Cliente</p>
              <p className="text-xs text-slate-500">{portal.data?.active ? `Link ativo até ${fmtDate(portal.data.expires_at)}. Por segurança, o link só é exibido quando gerado.` : "Gere um link seguro para o cliente consultar compras, parcelas, pagamentos e recibos."}</p>
              {portalUrl && <p className="break-all rounded bg-[#0B0F19] p-2 font-mono text-xs text-cyan-200" data-testid="client-portal-url">{portalUrl}</p>}
              <div className="flex flex-wrap gap-2">
                {ctx.can("clients.manage") && <Button size="sm" variant="outline" data-testid="client-portal-generate-btn" disabled={makeLink.isPending} onClick={() => id && makeLink.mutate(id)}>{portal.data?.active ? "Gerar novo link" : "Gerar link"}</Button>}
                {portalUrl && waLink(c.whatsapp || c.phone, "") && <a data-testid="client-portal-wa-btn" target="_blank" rel="noreferrer" href={waLink(c.whatsapp || c.phone, `Olá, ${c.name}! Acompanhe suas compras e parcelas na ${ctx.data?.company.name ?? "loja"}: ${portalUrl}`) ?? "#"} className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-emerald-400/30 px-2.5 text-sm text-emerald-300"><MessageCircle className="size-4" /> Enviar link</a>}
                {portal.data?.active && ctx.can("clients.manage") && <Button size="sm" variant="ghost" data-testid="client-portal-revoke-btn" onClick={() => revokeLink.mutate()}>Revogar</Button>}
              </div>
            </Panel>

            <Panel className="p-4">
              <Field label="Preferência de comunicação" hint="Tem prioridade sobre qualquer automação. Toda alteração é registrada.">
                <select data-testid="client-comm-select" className={nativeSelect} value={c.comm_mode} disabled={!ctx.can("clients.communication") || comm.isPending}
                  onChange={(e) => comm.mutate(e.target.value as CommMode)}>
                  {Object.entries(COMM_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </Field>
              {c.comm_log.length > 0 && (
                <ul className="mt-3 space-y-1 text-xs text-slate-500">
                  {c.comm_log.slice(0, 4).map((l) => <li key={l.id}>{fmtDateTime(l.created_at)} · {l.actor_name}: {l.summary}</li>)}
                </ul>
              )}
            </Panel>

            <div>
              <h3 className="mb-2 font-heading text-sm font-semibold text-white">Vendas e dívidas</h3>
              {c.sales.length === 0 && <p className="text-sm text-slate-500">Nenhuma venda.</p>}
              <ul className="space-y-2">
                {c.sales.map((s) => (
                  <li key={s.id}>
                    <Link to={`/app/sales/${s.id}`} className="flex items-center justify-between rounded-lg border border-[#1E2E48] px-3 py-2 text-sm transition-colors duration-150 hover:border-blue-500/50">
                      <span className="text-slate-200">#{s.number} · {fmtDate(s.date)}</span>
                      <span className="flex items-center gap-2"><span className="text-slate-400">saldo {money(s.status === "cancelled" ? 0 : s.balance)}</span><Pill tone={SALE_STATUS[s.status].tone}>{SALE_STATUS[s.status].label}</Pill></span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="mb-2 font-heading text-sm font-semibold text-white">Pagamentos</h3>
              {c.payments.length === 0 && <p className="text-sm text-slate-500">Nenhum pagamento registrado.</p>}
              <ul className="space-y-1 text-sm">
                {c.payments.map((p) => (
                  <li key={p.id} className="flex justify-between border-b border-[#1E2E48] py-1.5">
                    <span className="text-slate-300">{fmtDate(p.paid_at)} · venda #{p.sale_number} p{p.installment_number}</span>
                    <span className={p.status === "reversed" ? "text-slate-500 line-through" : "text-emerald-300"}>{money(p.amount)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

export default function Clients() {
  const ctx = useCtx();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("active");
  const [comm, setComm] = useState("");
  const [debt, setDebt] = useState(false);
  const [formOpen, setFormOpen] = useState(params.get("new") === "1");
  const [editing, setEditing] = useState<Client | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const qs = new URLSearchParams({ status, ...(q ? { q } : {}), ...(comm ? { comm_mode: comm } : {}), ...(debt ? { debt: "true" } : {}) });
  const list = useQuery({ queryKey: ["clients", qs.toString()], queryFn: () => apiGet<Client[]>(`/clients?${qs}`) });

  return (
    <div>
      <PageHeader eyebrow="Gestão comercial" title="Clientes" subtitle="Cada venda do cliente tem saldo próprio — quitar uma não altera as outras."
        actions={ctx.can("clients.manage") && <Button data-testid="btn-new-client" onClick={() => { setEditing(null); setFormOpen(true); }}><Plus className="size-4" /> Novo cliente</Button>} />
      <Panel className="mb-4 flex flex-col gap-3 p-3 md:flex-row md:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" />
          <Input data-testid="input-search-clients" className="pl-9" placeholder="Buscar por nome, telefone, e-mail ou documento" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select data-testid="select-filter-status" className={`${nativeSelect} md:w-40`} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="active">Ativos</option><option value="archived">Arquivados</option><option value="all">Todos</option>
        </select>
        <select data-testid="select-filter-comm" className={`${nativeSelect} md:w-52`} value={comm} onChange={(e) => setComm(e.target.value)}>
          <option value="">Toda comunicação</option>
          {Object.entries(COMM_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <label className="flex items-center gap-2 whitespace-nowrap text-sm text-slate-300">
          <input data-testid="filter-debt-checkbox" type="checkbox" className="accent-blue-600" checked={debt} onChange={(e) => setDebt(e.target.checked)} /> Com saldo devedor
        </label>
      </Panel>

      {list.data && list.data.length === 0 ? (
        <Empty testId="clients-empty" title="Nenhum cliente encontrado" hint="Cadastre seu primeiro cliente para começar a registrar vendas." />
      ) : (
        <Panel className="overflow-hidden">
          <Table>
            <TableHeader><TableRow>
              <TableHead>Nome</TableHead><TableHead className="hidden md:table-cell">Contato</TableHead>
              <TableHead className="hidden lg:table-cell">Comunicação</TableHead><TableHead className="text-right">Comprado</TableHead><TableHead className="text-right">Saldo</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {list.data?.map((c) => (
                <TableRow key={c.id} data-testid={`client-row-${c.id}`} className="cursor-pointer transition-colors duration-150" onClick={() => setSelected(c.id)}>
                  <TableCell><p className="font-medium text-slate-100">{c.name}</p>{c.archived && <Pill tone="muted" className="mt-1">Arquivado</Pill>}</TableCell>
                  <TableCell className="hidden text-slate-400 md:table-cell">{c.whatsapp || c.phone || c.email || "—"}</TableCell>
                  <TableCell className="hidden lg:table-cell"><Pill tone={COMM_TONE[c.comm_mode]}>{COMM_LABELS[c.comm_mode]}</Pill></TableCell>
                  <TableCell className="text-right text-slate-300">{money(c.total_bought)}</TableCell>
                  <TableCell className={`text-right font-semibold ${c.balance > 0 ? "text-amber-300" : "text-slate-500"}`}>{money(c.balance)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>
      )}

      <ClientForm open={formOpen} initial={editing} onOpenChange={(o) => { setFormOpen(o); if (!o && params.has("new")) setParams({}, { replace: true }); }} />
      <ClientDrawer id={selected} onClose={() => setSelected(null)} onEdit={(c) => { setEditing(c); setFormOpen(true); }} />
    </div>
  );
}
