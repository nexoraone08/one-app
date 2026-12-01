// Hand-written mirrors of the backend's Pydantic models / response shapes
// (backend/models/schemas.py + routers/*). Keep in sync in the same edit.

export type CommMode = "auto" | "manual" | "none";
export type PaymentType = "cash" | "installments" | "deferred";
export type SaleStatus = "open" | "partial" | "paid" | "cancelled";
export type InstallmentStatus = "pending" | "partial" | "paid" | "overdue";

export interface MeUser {
  user_id: string;
  email: string | null;
  name: string | null;
  image_url: string | null;
  platform_admin: boolean;
}
export interface MeCompany { id: string; name: string; role: string; status: string }
export interface Me { user: MeUser; companies: MeCompany[] }

export interface KeyLabel { key: string; label: string }
export interface ModuleDef { key: string; label: string; available: boolean }
export interface Catalog {
  roles: KeyLabel[];
  permissions: KeyLabel[];
  modules: ModuleDef[];
  comm_modes: KeyLabel[];
  payment_methods: KeyLabel[];
}

export interface PlanLimits {
  users?: number; clients?: number; sales_month?: number; messages_month?: number;
  ai_requests_month?: number; storage_mb?: number;
}
export interface Subscription {
  plan_id: string; status: "trialing" | "trial_expired" | "active" | "past_due" | "cancelled";
  started_at?: string; trial_ends_at?: string; trial_days_left: number | null;
}
export interface CompanySettings {
  messaging_block: boolean; default_comm_mode: CommMode;
  stock_auto_deduct: boolean; allow_negative_stock: boolean;
  collection_window_start: string; collection_window_end: string; skip_sundays_holidays: boolean;
  catalog_enabled: boolean; catalog_slug: string | null; catalog_whatsapp: string | null;
}
export interface Context {
  company: { id: string; name: string; document: string | null; segment: string | null; phone: string | null; created_at: string };
  role: string;
  role_label: string;
  permissions: string[];
  modules: Record<string, boolean>;
  settings: CompanySettings;
  subscription: Subscription;
  plan: { id: string; name: string; price: number; limits: PlanLimits; modules: string[] };
  discount_limit_pct: number | null;
}

export interface CompanyCreate { name: string; document?: string | null; segment: string; phone?: string | null }

export interface ClientIn {
  name: string; phone?: string | null; whatsapp?: string | null; email?: string | null;
  address?: string | null; document?: string | null; notes?: string | null;
}
export interface Client extends ClientIn {
  id: string; company_id: string; comm_mode: CommMode; archived: boolean; created_at: string;
  total_bought: number; balance: number; sales_count: number;
}

export interface AuditEntry {
  id: string; company_id: string | null; scope: string; actor_id: string | null; actor_name: string;
  action: string; entity: string; entity_id: string | null; summary: string;
  before: unknown; after: unknown; created_at: string;
}

export interface ProductIn {
  name: string; code?: string | null; category?: string | null; description?: string | null;
  image_url?: string | null; cost: number; price: number; unit: string; track_stock: boolean;
  min_stock: number; active: boolean; in_catalog: boolean;
}
export interface Product extends ProductIn {
  id: string; company_id: string; stock_qty: number; stock_by_branch?: Record<string, number>; margin_pct: number; low_stock: boolean; created_at: string;
}
export interface StockMovement {
  id: string; product_id: string; product_name: string; type: string; quantity: number;
  balance_after: number | null; reason: string; ref: string | null; actor_name: string; created_at: string;
}

export interface SaleItem {
  product_id: string; name: string; code: string | null; unit: string; quantity: number;
  unit_price: number; unit_cost: number; total: number;
}
export interface Installment {
  id: string; number: number; amount: number; due_date: string; paid: number; remaining: number;
  status: InstallmentStatus;
}
export interface Sale {
  id: string; number: number; company_id: string; client_id: string; client_name: string; date: string;
  items: SaleItem[]; subtotal: number; discount: number; total: number; cost_total: number;
  payment_method: string; payment_type: PaymentType; installments: Installment[];
  paid_total: number; balance: number; status: SaleStatus; display_status: SaleStatus | "overdue";
  is_overdue: boolean; paid_count: number; comm_mode: CommMode | null; notes: string | null;
  seller_id: string; seller_name: string | null; created_at: string;
  cancel_reason?: string; cancelled_at?: string; branch_id?: string | null; branch_name?: string | null;
}
export interface Payment {
  id: string; sale_id: string; sale_number: number; installment_id: string; installment_number: number;
  client_id: string; client_name: string; amount: number; method: string; paid_at: string;
  notes: string | null; status: "confirmed" | "reversed"; source: string;
  registered_by_name: string | null; created_at: string; reverse_reason?: string;
}
export interface SaleDetail extends Sale { payments: Payment[]; history: AuditEntry[] }

export interface SaleCreate {
  client_id: string; date?: string | null;
  items: { product_id: string; quantity: number; unit_price?: number | null }[];
  discount: number; payment_method: string; payment_type: PaymentType;
  installments?: { amount: number; due_date: string }[] | null;
  paid_now: boolean; comm_mode?: CommMode | null; branch_id?: string | null; notes?: string | null; idempotency_key?: string | null;
}
export interface PaymentIn {
  installment_id: string; amount: number; method: string; paid_at?: string | null;
  notes?: string | null; idempotency_key?: string | null;
}
export interface PaymentResult { payment: Payment; sale: Sale; duplicate?: boolean }

export interface ClientDetail extends Client { sales: Sale[]; payments: Payment[]; comm_log: AuditEntry[] }

export interface UpcomingInstallment {
  sale_id: string; number: number; client_name: string; installment_number: number;
  due_date: string; remaining: number; overdue: boolean;
}
export interface Dashboard {
  today: string; total_sold: number; sales_count: number; total_received: number; total_pending: number;
  total_overdue: number; overdue_installments: number; forecast_30d: number; forecast_installments: number;
  sold_month: number; received_month: number; estimated_profit_month: number;
  upcoming: UpcomingInstallment[]; recent_sales: Sale[]; low_stock: number;
  counts: { clients: number; products: number };
}

export interface Member {
  id: string; company_id: string; user_id: string | null; email: string; name: string | null;
  role: string; role_label: string; status: "invited" | "active" | "blocked";
  permissions: string[] | null; effective_permissions: string[]; custom_permissions: boolean;
  discount_limit_pct: number | null; created_at: string;
}
export interface TeamResponse { members: Member[]; assignable_roles: KeyLabel[] }
export interface MemberUpdate {
  role?: string; status?: "active" | "blocked"; permissions?: string[]; reset_permissions?: boolean;
  discount_limit_pct?: number | null;
}

export interface Integration { key: string; name: string; category: string; description: string; status: "pending_config" | "active" }

export interface Plan {
  id: string; name: string; price: number; sort: number; active: boolean; limits: PlanLimits; modules: string[];
}
export interface AdminOverview {
  companies_total: number; companies_active: number; companies_suspended: number; companies_cancelled: number;
  trialing: number; trial_expired: number; paying: number; past_due: number; mrr: number;
  new_companies_30d: number; users_total: number; sales_total: number; ai_usage_month: number;
  messages_month: number; gateway: string;
}
export interface AdminCompany {
  id: string; name: string; segment: string | null; status: "active" | "suspended" | "cancelled";
  created_at: string; owner_email: string | null; subscription: Subscription;
  members: number; clients: number; sales: number;
}

// ---- Finance (backend/routers/finance.py, models FinanceEntryIn / FinanceEntryPay) ----
export type EntryType = "expense" | "income";
export interface FinanceEntryIn {
  type: EntryType; description: string; category: string; amount: number; due_date: string;
  paid: boolean; paid_at?: string | null; method: string; notes?: string | null;
}
export interface FinanceEntry extends Omit<FinanceEntryIn, "paid"> {
  id: string; company_id: string; status: "pending" | "paid" | "cancelled";
  display_status: "pending" | "paid" | "cancelled" | "overdue"; paid_at: string | null; created_at: string;
}
export interface Receivable {
  sale_id: string; number: number; client_id: string; client_name: string; installment_id: string;
  installment_number: number; due_date: string; amount: number; paid: number; remaining: number; overdue: boolean;
}
export interface ReportPoint { period: string; inflow: number; outflow: number; billed: number; net: number; balance: number }
export interface FinanceReport {
  date_from: string; date_to: string; group: "day" | "month";
  billed: number; discounts: number; sales_count: number; received_sales: number; other_income: number;
  expenses_paid: number; expenses_pending: number; cash_net: number; gross_profit: number; estimated_profit: number;
  recovered_total: number; recovered_count: number;
  recovered_by_sale: { sale_id: string; sale_number: number; client_name: string; first_message: string; recovered: number; payments: number; messages_sent: number }[];
  series: ReportPoint[]; expenses_by_category: { category: string; total: number }[];
  top_clients: { name: string; total: number; count: number }[];
  top_products: { name: string; quantity: number; total: number }[];
  by_seller: { name: string; total: number; count: number }[];
}

// ---- Collections (backend/routers/collections.py, models CollectionRuleIn / Update) ----
export type Frequency = "daily" | "every_2" | "every_3" | "weekly" | "custom";
export interface CollectionRuleIn {
  sale_id: string; start_date: string; send_time: string; frequency: Frequency; custom_days?: number | null;
  max_messages: number; tolerance_days: number; template?: string | null;
}
export interface CollectionRuleUpdate extends Partial<Omit<CollectionRuleIn, "sale_id">> { status?: "active" | "paused" | "cancelled" }
export interface CollectionRule extends Omit<CollectionRuleIn, "sale_id" | "custom_days" | "template"> {
  id: string; company_id: string; sale_id: string; sale_number: number; client_id: string; client_name: string;
  custom_days: number | null; template: string | null;
  status: "active" | "paused" | "cancelled" | "completed"; stop_reason?: string; next_run_date: string;
  last_run_date?: string; messages_generated: number; messages_sent: number; frequency_label: string;
  current_check?: "ok" | "blocked" | "stop" | "wait"; current_reason?: string | null; created_at: string;
}
export type MessageStatus = "queued_manual" | "sent_manual" | "dismissed" | "blocked" | "failed" | "expired";
export interface CollectionMessage {
  id: string; rule_id: string; sale_id: string; sale_number: number; client_id: string; client_name: string;
  run_date: string; kind: "collection"; channel: "whatsapp_manual"; status: MessageStatus; reason: string | null;
  text: string | null; phone: string | null; created_at: string;
}
export interface CalendarDay {
  date: string; holiday: boolean;
  scheduled: { rule_id: string; sale_id: string; sale_number: number; client_name: string; send_time: string }[];
  messages: CollectionMessage[];
}
export interface CollectionCalendar { month: string; days: CalendarDay[]; paused: { rule_id: string; sale_number: number; client_name: string }[] }

// ---- AI (backend/routers/ai.py, models AskIn / ConfirmIn) ----
export type AiInputMode = "text" | "voice";
/** output_mode is reserved for future spoken replies; today it is always "text". */
export interface AiMessage { id: string; kind: "assistant"; role: "user" | "assistant"; content: string; created_at: string; input_mode?: AiInputMode; output_mode?: "text" | "voice" }
export interface TranscriptOut { text: string }
export type AiCommandStatus = "pending_confirmation" | "executing" | "executed" | "failed" | "rejected" | "cancelled" | "stale" | "clarify" | "redirect_assistant" | "answered";
export interface AiCommand {
  id: string; command: string; action: string | null; args: Record<string, unknown>; reply: string; status: AiCommandStatus;
  title: string; before?: unknown; after?: unknown; critical?: boolean; reversible?: boolean; note?: string;
  result?: { confirmado: string; items?: string[] }; error?: string | null; undone?: boolean; user_name: string; created_at: string; executed_at?: string;
}

// ---- Branches (routers/branches.py, model BranchIn) ----
export interface BranchIn { name: string; kind: "branch" | "department"; parent_id?: string | null; address?: string | null; active: boolean }
export interface Branch extends BranchIn { id: string; company_id: string; created_at: string }
export interface BranchReportRow { branch_id: string | null; name: string; kind: "branch" | "department" | "none"; active: boolean; sales: number; billed: number; received: number; pending: number; gross_profit: number }
export interface BranchReport { rows: BranchReportRow[]; consolidated: { billed: number; received: number; pending: number; gross_profit: number; sales: number } }

// ---- Public surfaces (routers/public.py) ----
export interface CatalogProduct { id: string; name: string; code: string | null; category: string | null; description: string | null; image_url: string | null; price: number; unit: string; availability: "available" | "on_order" }
export interface PublicCatalog { company: string; whatsapp: string | null; products: CatalogProduct[] }
export interface PortalLink { token: string; path: string; expires_at: string }
export interface PortalLinkStatus { active: boolean; expires_at: string | null; created_at: string | null }
export interface PortalData {
  company: { name: string; document: string | null; phone: string | null; whatsapp: string | null }; client: string;
  balance: number; total_bought: number; sales: Sale[]; expires_at: string;
  payments: { id: string; sale_id: string; sale_number: number; installment_number: number; amount: number; method: string; paid_at: string }[];
}
export interface DailySummary { company_id: string; date: string; text: string; source: "cron" | "manual"; generated_at: string }
