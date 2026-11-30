import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Building2, Loader2 } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { Field, Panel, nativeSelect } from "@/components/common/ui-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiPost, errorMessage, setActiveCompany } from "@/lib/api";
import { useMe } from "@/hooks/useCtx";
import type { CompanyCreate } from "@/lib/types";

const SEGMENTS = [
  ["autonomo", "Vendedor autônomo / catálogo"], ["varejo", "Comércio / varejo"], ["servicos", "Serviços"],
  ["atacado", "Atacado / distribuição"], ["industria", "Indústria"], ["outro", "Outro"],
];

export default function Onboarding() {
  const me = useMe();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [form, setForm] = useState<CompanyCreate>({ name: "", document: "", segment: "autonomo", phone: "" });
  const create = useMutation({
    mutationFn: (body: CompanyCreate) => apiPost<{ id: string; name: string }>("/companies", body),
    onSuccess: (c) => {
      setActiveCompany(c.id);
      qc.clear();
      toast.success(`Empresa ${c.name} criada. Seu teste de 7 dias começou.`);
      navigate("/app", { replace: true });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const firstTime = me.data && me.data.companies.length === 0;
  if (me.data && !firstTime && !new URLSearchParams(window.location.search).has("new")) return <Navigate to="/app" replace />;

  return (
    <div className="nx-grid-bg flex min-h-screen flex-col items-center justify-center bg-[#0B0F19] px-4 py-10">
      <Logo className="mb-8" />
      <Panel className="w-full max-w-lg p-6 sm:p-8 nx-rise">
        <div className="mb-6 flex items-center gap-3">
          <div className="grid size-11 place-items-center rounded-xl bg-blue-600/15 text-blue-300"><Building2 className="size-5" /></div>
          <div>
            <h1 className="font-heading text-xl font-bold text-white">Cadastre sua empresa</h1>
            <p className="text-sm text-slate-400">Olá{me.data?.user.name ? `, ${me.data.user.name}` : ""}! Você será o proprietário desta conta.</p>
          </div>
        </div>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate({ ...form, document: form.document || null, phone: form.phone || null });
          }}
        >
          <Field label="Nome da empresa ou negócio *">
            <Input data-testid="onboarding-name-input" required minLength={2} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ex.: Ana Cosméticos" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="CPF/CNPJ (opcional)">
              <Input data-testid="onboarding-document-input" value={form.document ?? ""} onChange={(e) => setForm({ ...form, document: e.target.value })} />
            </Field>
            <Field label="Telefone (opcional)">
              <Input data-testid="onboarding-phone-input" value={form.phone ?? ""} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </Field>
          </div>
          <Field label="Segmento">
            <select data-testid="onboarding-segment-select" className={nativeSelect} value={form.segment} onChange={(e) => setForm({ ...form, segment: e.target.value })}>
              {SEGMENTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
          <p className="rounded-lg border border-cyan-400/20 bg-cyan-400/5 p-3 text-xs leading-relaxed text-cyan-100/80">
            Teste grátis de 7 dias no plano Profissional. Nenhum pagamento é solicitado agora — a assinatura com a Nexora é separada das cobranças que você faz aos seus clientes.
          </p>
          <Button data-testid="onboarding-submit-btn" type="submit" size="lg" disabled={create.isPending} className="h-11">
            {create.isPending && <Loader2 className="size-4 animate-spin" />} Criar empresa e começar
          </Button>
        </form>
      </Panel>
    </div>
  );
}
