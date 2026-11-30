import { Link } from "react-router-dom";
import { Logo } from "@/components/brand/Logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative grid min-h-screen bg-[#0B0F19] lg:grid-cols-[1.1fr_1fr]">
      <aside className="nx-grid-bg relative hidden flex-col justify-between overflow-hidden border-r border-[#1E293B] p-12 lg:flex">
        <div className="absolute -left-24 top-1/3 h-80 w-80 rounded-full bg-blue-600/20 blur-3xl" />
        <Link to="/"><Logo /></Link>
        <div className="relative max-w-md">
          <h2 className="font-heading text-4xl font-bold leading-tight text-white">Sua empresa.<br />Tudo conectado.<br /><span className="text-cyan-300">Uma inteligência.</span></h2>
          <p className="mt-4 text-slate-400">Menos trabalho operacional. Mais controle. Mais crescimento.</p>
        </div>
        <p className="relative text-xs text-slate-500">© Nexora AI — acesso protegido, dados isolados por empresa.</p>
      </aside>
      <main className="flex flex-col items-center justify-center gap-6 px-4 py-10">
        <Link to="/" className="lg:hidden"><Logo /></Link>
        {children}
      </main>
    </div>
  );
}
