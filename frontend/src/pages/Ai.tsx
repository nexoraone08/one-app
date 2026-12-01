import { Bot } from "lucide-react";
import { PageHeader, Pill } from "@/components/common/ui-kit";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AssistantThread } from "@/components/ai/AssistantChat";
import AdminAgent from "@/components/ai/AdminAgent";
import { useCtx } from "@/hooks/useCtx";

export { RichText } from "@/components/ai/AssistantChat";

export default function AiPage() {
  const ctx = useCtx();
  const admin = ctx.can("ai.admin");
  return (
    <div>
      <PageHeader eyebrow="Inteligência artificial · GPT-5" title="Assistentes de IA" subtitle="Respostas com dados reais da empresa e administração por linguagem natural (texto ou voz) com confirmação, auditoria e desfazer."
        actions={<Pill tone="ai"><Bot className="size-3" /> IA ativa</Pill>} />
      <Tabs defaultValue="assistant">
        <TabsList>
          <TabsTrigger value="assistant" data-testid="ai-tab-assistant">Assistente gerencial</TabsTrigger>
          {admin && <TabsTrigger value="admin" data-testid="ai-tab-admin">Administrador inteligente</TabsTrigger>}
        </TabsList>
        <TabsContent value="assistant" className="mt-4"><AssistantThread /></TabsContent>
        {admin && <TabsContent value="admin" className="mt-4"><AdminAgent /></TabsContent>}
      </Tabs>
    </div>
  );
}
