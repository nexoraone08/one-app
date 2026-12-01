import { useState } from "react";
import { Link } from "react-router-dom";
import { Maximize2, Sparkles } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { AssistantThread } from "@/components/ai/AssistantChat";
import AdminAgent from "@/components/ai/AdminAgent";
import { useCtx } from "@/hooks/useCtx";
import { cn } from "@/lib/utils";

type Mode = "ask" | "admin";

/** Floating AI chat available from every app screen: questions (assistant) and commands (AI administrator). */
export default function ChatDock() {
  const ctx = useCtx();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>("ask");
  const canAdmin = ctx.can("ai.admin");
  const active: Mode = canAdmin ? mode : "ask";
  return (
    <>
      {!open && (
        <button
          type="button"
          data-testid="chat-dock-open-btn"
          aria-label="Abrir chat com a IA"
          onClick={() => setOpen(true)}
          className="nx-rise fixed bottom-5 right-5 z-40 flex items-center gap-2 rounded-full border border-cyan-400/30 bg-gradient-to-br from-blue-600 to-cyan-600 px-4 py-3 font-medium text-white shadow-2xl shadow-blue-900/50 transition-[transform,box-shadow] duration-150 hover:shadow-cyan-700/40 active:scale-95"
        >
          <Sparkles className="size-5" />
          <span className="hidden sm:inline">Pergunte à IA</span>
        </button>
      )}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" data-testid="chat-dock-panel" className="gap-0 border-[#1E293B] bg-[#0F1726] p-0 text-slate-200 data-[side=right]:w-full data-[side=right]:sm:max-w-md">
          <SheetHeader className="border-b border-[#1E2E48] pr-12">
            <div className="flex items-center gap-2">
              <div className="grid size-8 place-items-center rounded-lg bg-cyan-500/15 text-cyan-300"><Sparkles className="size-4" /></div>
              <div className="min-w-0">
                <SheetTitle className="font-heading text-white">Assistente Nexora</SheetTitle>
                <SheetDescription className="text-xs text-slate-400">Texto ou voz · somente dados reais da sua empresa</SheetDescription>
              </div>
              <Link to="/app/ai" onClick={() => setOpen(false)} data-testid="chat-dock-expand-link" aria-label="Abrir página da IA" className="ml-auto text-slate-400 transition-colors duration-150 hover:text-white"><Maximize2 className="size-4" /></Link>
            </div>
            {canAdmin && (
              <div className="mt-3 grid grid-cols-2 gap-1 rounded-lg border border-[#1E2E48] bg-[#0B0F19] p-1" role="tablist">
                {([["ask", "Perguntar"], ["admin", "Comandar"]] as const).map(([m, label]) => (
                  <button key={m} type="button" role="tab" aria-selected={active === m} data-testid={`chat-dock-mode-${m}`} onClick={() => setMode(m)}
                    className={cn("rounded-md py-1.5 text-sm font-medium transition-colors duration-150", active === m ? "bg-blue-600 text-white" : "text-slate-400 hover:text-white")}>{label}</button>
                ))}
              </div>
            )}
          </SheetHeader>
          {active === "ask" ? <AssistantThread compact /> : <AdminAgent compact />}
        </SheetContent>
      </Sheet>
    </>
  );
}
