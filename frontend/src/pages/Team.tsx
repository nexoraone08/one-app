import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Ban, MailPlus, ShieldCheck, Trash2, UserCog } from "lucide-react";
import { Field, PageHeader, Panel, Pill, nativeSelect } from "@/components/common/ui-kit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { apiDelete, apiGet, apiPatch, apiPost, errorMessage } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import type { Member, MemberUpdate, TeamResponse } from "@/lib/types";
import { useCatalog, useCtx, useMe } from "@/hooks/useCtx";

const STATUS_TONE = { invited: "warning", active: "success", blocked: "danger" } as const;
const STATUS_LABEL = { invited: "Convite pendente", active: "Ativo", blocked: "Bloqueado" };

export default function Team() {
  const ctx = useCtx();
  const me = useMe();
  const cat = useCatalog();
  const qc = useQueryClient();
  const team = useQuery({ queryKey: ["team"], queryFn: () => apiGet<TeamResponse>("/team") });
  const [inviteOpen, setInviteOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("seller");
  const [editing, setEditing] = useState<Member | null>(null);
  const [draft, setDraft] = useState<{ role: string; perms: string[]; custom: boolean; limit: string }>({ role: "", perms: [], custom: false, limit: "" });
  const manage = ctx.can("team.manage");
  const refresh = () => void qc.invalidateQueries({ queryKey: ["team"] });
  const onError = (e: unknown) => toast.error(errorMessage(e));

  const invite = useMutation({
    mutationFn: () => apiPost<Member>("/team/invite", { email, role }),
    onSuccess: (m) => { toast.success(m.status === "active" ? "Funcionário adicionado" : "Convite registrado: a pessoa entra ao acessar com este e-mail Google"); setInviteOpen(false); setEmail(""); refresh(); },
    onError,
  });
  const update = useMutation({ mutationFn: (p: { id: string; body: MemberUpdate }) => apiPatch<Member>(`/team/${p.id}`, p.body), onSuccess: () => { toast.success("Acesso atualizado"); setEditing(null); refresh(); }, onError });
  const revoke = useMutation({ mutationFn: (id: string) => apiDelete(`/team/${id}`), onSuccess: () => { toast.success("Acesso revogado"); refresh(); }, onError });

  const openEdit = (m: Member) => {
    setEditing(m);
    setDraft({ role: m.role, perms: m.effective_permissions, custom: m.custom_permissions, limit: m.discount_limit_pct == null ? "" : String(m.discount_limit_pct) });
  };
  const roles = team.data?.assignable_roles ?? [];
  const grantable = (cat.data?.permissions ?? []).filter((p) => p.key !== "settings.owner" && ctx.can(p.key));

  return (
    <div>
      <PageHeader eyebrow="Gestão & Controle" title="Equipe & Permissões" subtitle="Convide funcionários, defina perfis, permissões personalizadas e limites de desconto."
        actions={manage && <Button data-testid="btn-invite-member" onClick={() => setInviteOpen(true)}><MailPlus className="size-4" /> Convidar</Button>} />
      <Panel className="overflow-hidden">
        <Table>
          <TableHeader><TableRow><TableHead>Pessoa</TableHead><TableHead>Perfil</TableHead><TableHead className="hidden md:table-cell">Limite desconto</TableHead><TableHead>Situação</TableHead><TableHead className="hidden sm:table-cell">Desde</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>
            {team.data?.members.map((m) => (
              <TableRow key={m.id} data-testid={`member-row-${m.id}`}>
                <TableCell><p className="font-medium text-slate-100">{m.name || m.email}</p><p className="text-xs text-slate-500">{m.email}</p></TableCell>
                <TableCell><Pill tone={m.role === "owner" ? "ai" : "info"}>{m.role_label}</Pill>{m.custom_permissions && <span className="ml-1 text-[10px] text-cyan-300">personalizado</span>}</TableCell>
                <TableCell className="hidden text-slate-400 md:table-cell">{m.role === "owner" ? "—" : m.discount_limit_pct == null ? "Sem limite" : `${m.discount_limit_pct}%`}</TableCell>
                <TableCell><Pill tone={STATUS_TONE[m.status]}>{STATUS_LABEL[m.status]}</Pill></TableCell>
                <TableCell className="hidden text-slate-500 sm:table-cell">{fmtDate(m.created_at)}</TableCell>
                <TableCell className="text-right">
                  {manage && m.role !== "owner" && m.user_id !== me.data?.user.user_id && (
                    <div className="flex justify-end gap-1">
                      <Button size="icon-sm" variant="ghost" aria-label="Editar acesso" data-testid={`member-edit-btn-${m.id}`} onClick={() => openEdit(m)}><UserCog className="size-4" /></Button>
                      {m.status !== "invited" && (
                        <Button size="icon-sm" variant="ghost" aria-label={m.status === "blocked" ? "Desbloquear" : "Bloquear"} data-testid={`member-block-btn-${m.id}`}
                          onClick={() => update.mutate({ id: m.id, body: { status: m.status === "blocked" ? "active" : "blocked" } })}>
                          {m.status === "blocked" ? <ShieldCheck className="size-4" /> : <Ban className="size-4" />}
                        </Button>
                      )}
                      <Button size="icon-sm" variant="ghost" aria-label="Revogar acesso" data-testid={`member-revoke-btn-${m.id}`} onClick={() => confirm(`Revogar o acesso de ${m.email}?`) && revoke.mutate(m.id)}><Trash2 className="size-4 text-rose-300" /></Button>
                    </div>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Panel>
      <p className="mt-3 text-xs text-slate-500">Convites não enviam e-mail automático (integração de e-mail pendente). Avise a pessoa para entrar na NEXORA ONE com a conta Google do e-mail convidado.</p>

      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Convidar funcionário</DialogTitle></DialogHeader>
          <Field label="E-mail Google *"><Input data-testid="invite-email-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Field label="Perfil">
            <select data-testid="select-member-role" className={nativeSelect} value={role} onChange={(e) => setRole(e.target.value)}>
              {roles.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
            </select>
          </Field>
          <DialogFooter><Button data-testid="invite-submit-btn" disabled={invite.isPending || !email} onClick={() => invite.mutate()}>Convidar</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(editing)} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader><DialogTitle>Acesso de {editing?.name || editing?.email}</DialogTitle></DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Perfil">
              <select data-testid="edit-member-role" className={nativeSelect} value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value })}>
                {roles.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
              </select>
            </Field>
            <Field label="Limite de desconto (%)" hint="Vazio = sem limite">
              <Input data-testid="edit-member-discount" type="number" min={0} max={100} value={draft.limit} onChange={(e) => setDraft({ ...draft, limit: e.target.value })} />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-300">
            <input data-testid="edit-member-custom-toggle" type="checkbox" className="accent-blue-600" checked={draft.custom} onChange={(e) => setDraft({ ...draft, custom: e.target.checked })} /> Usar permissões personalizadas
          </label>
          {draft.custom && (
            <div className="grid max-h-64 gap-1.5 overflow-y-auto rounded-lg border border-[#1E2E48] p-3">
              {grantable.map((p) => (
                <label key={p.key} className="flex items-center gap-2 text-sm text-slate-300">
                  <input type="checkbox" data-testid={`perm-${p.key}`} className="accent-blue-600" checked={draft.perms.includes(p.key)}
                    onChange={(e) => setDraft({ ...draft, perms: e.target.checked ? [...draft.perms, p.key] : draft.perms.filter((x) => x !== p.key) })} />
                  {p.label}
                </label>
              ))}
            </div>
          )}
          <DialogFooter>
            <Button data-testid="edit-member-save" disabled={update.isPending} onClick={() => editing && update.mutate({
              id: editing.id,
              body: {
                role: draft.role !== editing.role ? draft.role : undefined,
                discount_limit_pct: draft.limit === "" ? null : Number(draft.limit),
                ...(draft.custom ? { permissions: draft.perms } : { reset_permissions: true }),
              },
            })}>Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
