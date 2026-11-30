import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Bot, CircleDollarSign, ShieldAlert } from "lucide-react";
import { PageHeader, Panel, Pill } from "@/components/common/ui-kit";

const INFO: Record<string, { title: string; phase: string; icon: typeof Bot; items: string[] }> = {
  finance: {
    title: "Financeiro", phase: "Fase 3", icon: CircleDollarSign,
    items: ["Contas a receber, recebidas, pendentes e vencidas", "Despesas e receitas avulsas", "Fluxo de caixa e lucro estimado", "Relatórios financeiros por período, cliente, produto e funcionário"],
  },
  collections: {
    title: "Cobranças & Bloqueios", phase: "Fase 4", icon: ShieldAlert,
    items: ["Cobrança individual por venda: data de início, horário, frequência e limite", "Interrupção automática ao quitar ou cancelar", "Calendário de cobranças: próximas, enviadas, falhas e pausadas", "Respeito absoluto aos modos de comunicação e ao bloqueio geral (já configuráveis hoje)"],
  },
  ai: {
    title: "Assistentes de IA", phase: "Fase 5", icon: Bot,
    items: ["Assistente gerencial com respostas baseadas em dados reais", "Administrador inteligente com confirmação, auditoria e desfazer", "Negociação de dívidas sem conceder descontos sem autorização", "Modelo previsto: GPT-5"],
  },
};

export default function Roadmap() {
  const { module = "" } = useParams();
  const info = INFO[module];
  if (!info) return <p className="text-slate-400">Módulo não encontrado.</p>;
  const Icon = info.icon;
  return (
    <div className="max-w-3xl">
      <Link to="/app" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-400 hover:text-white"><ArrowLeft className="size-4" /> Visão geral</Link>
      <PageHeader eyebrow={info.phase} title={info.title} subtitle="Este módulo está planejado e ainda não está ativo. Nenhuma funcionalidade dele está sendo simulada." actions={<Pill tone="warning" testId="roadmap-status">Em desenvolvimento</Pill>} />
      <Panel className="p-6" testId={`roadmap-${module}`}>
        <Icon className="size-8 text-cyan-300" />
        <ul className="mt-4 space-y-2">
          {info.items.map((i) => <li key={i} className="flex gap-2 text-sm text-slate-300"><span className="mt-2 size-1.5 shrink-0 rounded-full bg-cyan-400" />{i}</li>)}
        </ul>
        <p className="mt-6 text-xs text-slate-500">A estrutura de dados (parcelas, saldos, preferências de comunicação e auditoria) já está pronta para receber este módulo.</p>
      </Panel>
    </div>
  );
}
