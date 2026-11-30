import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { Empty, PageHeader, Panel, Pill, nativeSelect } from "@/components/common/ui-kit";
import { apiGet } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";
import type { AuditEntry } from "@/lib/types";

const ENTITIES = [["", "Todos os módulos"], ["sale", "Vendas e pagamentos"], ["client", "Clientes"], ["product", "Produtos e estoque"], ["member", "Equipe"], ["company", "Empresa e configurações"]];

function tone(action: string) {
  if (action.includes("cancel") || action.includes("revoked") || action.includes("reversed")) return "danger" as const;
  if (action.startsWith("payment")) return "success" as const;
  if (action.startsWith("communication")) return "ai" as const;
  return "info" as const;
}

export default function Audit() {
  const [entity, setEntity] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const list = useQuery({ queryKey: ["audit", entity], queryFn: () => apiGet<AuditEntry[]>(`/audit?limit=300${entity ? `&entity=${entity}` : ""}`) });
  return (
    <div>
      <PageHeader eyebrow="Gestão & Controle" title="Trilha de auditoria" subtitle="Registro permanente de criações, alterações, cancelamentos, pagamentos e mudanças de comunicação. Não pode ser editado nem apagado."
        actions={<select data-testid="audit-filter-entity" className={`${nativeSelect} w-56`} value={entity} onChange={(e) => setEntity(e.target.value)}>{ENTITIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>} />
      {list.data?.length === 0 && <Empty title="Nenhum evento registrado" />}
      <Panel className="divide-y divide-[#1E2E48]">
        {list.data?.map((a) => (
          <div key={a.id} data-testid={`audit-row-${a.id}`}>
            <button className="flex w-full items-start gap-3 p-4 text-left transition-colors duration-150 hover:bg-[#172235]" onClick={() => setOpen(open === a.id ? null : a.id)}>
              <Pill tone={tone(a.action)} className="mt-0.5 font-mono text-[10px]">{a.action}</Pill>
              <div className="min-w-0 flex-1">
                <p className="text-sm text-slate-200">{a.summary}</p>
                <p className="text-xs text-slate-500">{fmtDateTime(a.created_at)} · {a.actor_name}</p>
              </div>
              <ChevronDown className={`size-4 shrink-0 text-slate-500 transition-transform duration-150 ${open === a.id ? "rotate-180" : ""}`} />
            </button>
            {open === a.id && (
              <div className="grid gap-3 px-4 pb-4 md:grid-cols-2">
                <pre className="overflow-x-auto rounded-lg bg-[#0B0F19] p-3 font-mono text-xs text-rose-200/80">antes: {JSON.stringify(a.before, null, 2)}</pre>
                <pre className="overflow-x-auto rounded-lg bg-[#0B0F19] p-3 font-mono text-xs text-cyan-200/80">depois: {JSON.stringify(a.after, null, 2)}</pre>
              </div>
            )}
          </div>
        ))}
      </Panel>
    </div>
  );
}
