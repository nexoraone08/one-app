import { Navigate, Route, Routes } from "react-router-dom";
import { Show, SignIn, SignUp } from "@clerk/react";
import ClerkAuthProvider from "@/components/auth/ClerkAuthProvider";
import AppShell from "@/components/layout/AppShell";
import { Toaster } from "@/components/ui/sonner";
import Landing from "@/pages/Landing";
import Onboarding from "@/pages/Onboarding";
import Dashboard from "@/pages/Dashboard";
import Clients from "@/pages/Clients";
import Products from "@/pages/Products";
import Sales from "@/pages/Sales";
import NewSale from "@/pages/NewSale";
import SaleDetailPage from "@/pages/SaleDetail";
import Team from "@/pages/Team";
import Audit from "@/pages/Audit";
import Settings from "@/pages/Settings";
import Admin from "@/pages/Admin";
import AiPage from "@/pages/Ai";
import Branches from "@/pages/Branches";
import PublicCatalogPage from "@/pages/PublicCatalog";
import PortalPage from "@/pages/Portal";
import Finance from "@/pages/Finance";
import Collections from "@/pages/Collections";
import AuthLayout from "@/pages/AuthLayout";

function Protected({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Show when="signed-in">{children}</Show>
      <Show when="signed-out"><Navigate to="/sign-in" replace /></Show>
    </>
  );
}

export default function App() {
  return (
    <ClerkAuthProvider>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/sign-in/*" element={<AuthLayout><SignIn routing="path" path="/sign-in" signUpUrl="/sign-up" withSignUp /></AuthLayout>} />
        <Route path="/sign-up/*" element={<AuthLayout><SignUp routing="path" path="/sign-up" signInUrl="/sign-in" /></AuthLayout>} />
        <Route path="/c/:slug" element={<PublicCatalogPage />} />
        <Route path="/portal/:token" element={<PortalPage />} />
        <Route path="/onboarding" element={<Protected><Onboarding /></Protected>} />
        <Route path="/app" element={<Protected><AppShell /></Protected>}>
          <Route index element={<Dashboard />} />
          <Route path="clients" element={<Clients />} />
          <Route path="products" element={<Products />} />
          <Route path="sales" element={<Sales />} />
          <Route path="sales/new" element={<NewSale />} />
          <Route path="sales/:id" element={<SaleDetailPage />} />
          <Route path="team" element={<Team />} />
          <Route path="audit" element={<Audit />} />
          <Route path="settings" element={<Settings />} />
          <Route path="admin" element={<Admin />} />
          <Route path="finance" element={<Finance />} />
          <Route path="collections" element={<Collections />} />
          <Route path="ai" element={<AiPage />} />
          <Route path="branches" element={<Branches />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Toaster richColors />
    </ClerkAuthProvider>
  );
}
