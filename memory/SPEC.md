# NEXORA ONE — living spec

SaaS multiempresa de gestão (Nexora AI). UI em pt-BR, tema escuro (#101827 / #2563EB / #06B6D4), Sora + Inter.
Implemented: Phases 1–5 + 7 (foundation, commercial, finance, collections, AI, branches) + public catalog/cart, client portal, daily AI summary. **Scope frozen by the owner (finalization/stabilization only — no new features).** Modules not built show "Em breve" (nothing simulated).

## Auth
- Emergent-managed Clerk, **Google only** (`clerk_init sign_in=["google"]`). Backend verifies Bearer token (`clerk_auth.require_user`).
- `lib/tenancy.current_user`: first sign-in fetches Clerk profile (email, verified, name) into `users`.
- Platform admin (Nexora Admin panel) = verified email in `ADMIN_EMAIL` (guarajuba20@gmail.com, ailtonrodrigues08@gmail.com). Evaluated per request.

## Multi-tenancy
- Every company doc has `company_id`; `get_ctx` resolves active membership from `X-Company-Id` header (frontend localStorage `nexora.company`), falls back to the user's first active membership. All queries scoped by `ctx["company_id"]`; cross-company ids → 404.
- No membership → 409 `no_company` → frontend sends to /onboarding. Suspended company → 423.

## Roles & permissions (code: backend/lib/catalog.py)
owner > admin > manager > finance > seller > stock > operator. Owner has all incl. `settings.owner` (modules toggle, global messaging block, default comm mode, stock settings). Members may carry a custom `permissions` list (cannot include owner-only or perms the granter lacks), `discount_limit_pct` (enforced on sale creation), status active/blocked/invited/revoked. Nobody can edit the owner or themselves; non-owners only manage lower ranks.
Invites: by email; auto-accepted on /api/me when a verified user with that email signs in (no email is sent).

## Data model (Mongo, string uuid `id`)
companies{id,name,document,segment,phone,status,owner_id,subscription{plan_id,status,trial_ends_at},modules{stock,finance,collections,ai,branches},settings{messaging_block,default_comm_mode,stock_auto_deduct,allow_negative_stock}}
memberships{id,company_id,user_id,email,role,status,permissions|null,discount_limit_pct}
users{user_id,email,email_verified,name,image_url,env}
plans{id basic|professional|premium,name,price,limits{users,clients,sales_month,messages_month,ai_requests_month,storage_mb},modules[]} — seeded $setOnInsert at startup; 7-day trial on Profissional.
clients{id,company_id,name,phone,whatsapp,email,address,document,notes,comm_mode auto|manual|none,archived}
products{id,company_id,name,code,category,description,image_url,cost,price,unit,track_stock,stock_qty,min_stock,active}
sales{id,number(seq per company),client_id,client_name,date,items[],subtotal,discount,total,cost_total,payment_method,payment_type cash|installments|deferred,installments[{id,number,amount,due_date,paid,remaining}],paid_total,balance,status open|partial|paid|cancelled,comm_mode?,idempotency_key?}
payments{id,sale_id,installment_id,amount,method,paid_at,status confirmed|reversed,source manual,idempotency_key?}
stock_movements, audit_logs (append-only; scope company|platform), counters.

## Key flows / rules
- Payment applies only to one installment of one sale (atomic conditional $inc; overpay → 409). Reverse = correction with reason; audit kept.
- Cancel sale: status cancelled, stock restored, payments kept.
- Stock auto-deduct on sale when module on + product.track_stock + setting on.
- Overdue computed on read (due_date < today in APP_TZ America/Sao_Paulo).
- Dashboard: total_sold (faturamento), total_received (payments), pending, overdue, forecast 30d, month figures, estimated gross profit (sales − cost).
- Communication mode changes are audited (`communication.client_mode`), global block audited (`communication.global_block`). Collections automation itself is Phase 4.
- Integrations (WhatsApp, Pix, Mercado Pago, Asaas, OpenAI) all report `pending_config`. Manual alternative: "Abrir WhatsApp" wa.me link with prefilled message.
- LGPD: /api/clients/{id}/export, /api/lgpd/my-data.

## Seed data
None. No demo data is created; every record is user-entered.

## Phase 3 — Financeiro (routers/finance.py)
- finance_entries{id,company_id,type expense|income,description,category,amount,due_date,status pending|paid|cancelled,paid_at,method,notes}. No delete: cancel with reason (audited).
- /api/finance/entries (GET filters type/status incl. overdue/date), POST, PUT, /{id}/pay, /{id}/cancel; /finance/categories.
- /api/finance/receivables?status=open|overdue|upcoming|received (installments of open/partial sales; received = confirmed payments).
- /api/finance/report?date_from&date_to&group=day|month: billed (faturamento), received_sales, other_income, expenses_paid/pending, cash_net, gross_profit (billed−cost), estimated_profit (gross − expenses due in period + other income), series (inflow/outflow/balance), top clients/products, by_seller, expenses_by_category.
- Perms finance.view / finance.manage; module "finance" (new companies on by default; owner toggles in Settings).

## Phase 4 — Cobranças (lib/collections.py engine + routers/collections.py)
- collection_rules: one active/paused rule per sale {start_date, send_time, frequency daily|every_2|every_3|weekly|custom(custom_days), max_messages, tolerance_days, template, status active|paused|cancelled|completed, next_run_date, messages_generated, messages_sent}.
- collection_messages: unique (rule_id, run_date) → no duplicates. status queued_manual|sent_manual|dismissed|blocked|failed|expired. channel whatsapp_manual (WhatsApp API pending).
- Engine order of checks: sale cancelled/paid → stop rule; company messaging_block → blocked; client comm_mode 'none' always wins; else sale.comm_mode or client.comm_mode must be 'auto'; archived client blocked; needs installment due ≤ today − tolerance. Never before start_date; only inside company window (collection_window_start/end); Sundays + BR national holidays (incl. Carnaval, Sexta Santa, Corpus Christi) skipped when skip_sundays_holidays. Missed slots are not replayed. Blocked slot is logged and not retried that day.
- Queue text re-rendered with CURRENT balance on read; block re-checked when marking sent (409 if blocked).
- Full payment → rules completed, queued expired. Sale cancel → rules cancelled.
- Processing: platform cron `.emergent/crons.yml` every 15 min → POST /api/cron/collections (Bearer WEBHOOK_CRON_SECRET, X-Webhook-Id dedup in cron_runs, background task) + lazy tick on GET /collections/messages.
- /collections/calendar?month=YYYY-MM: projected slots, messages per day, holidays, paused rules.
- Perms collections.view / collections.manage; module "collections".

## Phase 5 — IA (lib/ai.py, lib/ai_admin.py, routers/ai.py) — model AI_MODEL=gpt-5.6-terra via EMERGENT_LLM_KEY
- Module "ai" (plan Profissional/Premium). Perms: ai.assistant (owner/admin/manager/finance), ai.admin (owner/admin only).
- Assistente gerencial: POST /api/ai/assistant/ask (SSE `data: {delta}` … `{done}`), GET /ai/assistant/history (ai_messages). Backend builds a real-data snapshot (finance.report for week/month/last month, dashboard, top debtors, frequent clients, collections, recovered) → model may ONLY use it. Requires finance.view. Quota: plan.limits.ai_requests_month counted in ai_usage.
- Administrador inteligente: POST /ai/admin/command → LLM returns {action,args} from a closed list (pause_all_collections, resume_collections, set_collection_time, set_collection_frequency, set_global_block, set_client_comm_mode, invite_employee, change_employee_role, set_module, undo_last; query/clarify/reject). Backend `plan()` checks perms + reads current state (no writes) → ai_commands status pending_confirmation with before/after/critical/reversible.
  - POST /commands/{id}/confirm: only issuer; critical needs `confirmation` = exact company name; re-plans and 409s if state changed (stale); executes via existing route functions (same validation + audit); stores system-confirmed result. /cancel, /undo.
  - Undo rules: never lifts the global block, never restores withdrawn consent (comm mode can only become more restrictive), audit is never removed (undo adds an entry). Discounts/interest/debt forgiveness → rejected.
- Finance report adds recovered_total/recovered_count/recovered_by_sale: payments with paid_at ≥ first sent_manual collection message of that sale.
- Integrations: "openai" shows status active when EMERGENT_LLM_KEY set; others pending_config. Admin overview counts real ai_usage + sent messages.

## Phase 7 + extras
- Branches (routers/branches.py, module "branches" — plan Premium): branches{id,company_id,name,kind branch|department,parent_id,address,active}. Sales optional branch_id/branch_name; stock per branch in products.stock_by_branch.{id} (stock_qty stays the total); movements carry branch_id; sale deducts from its branch (departments use general stock); cancel restores to the same branch. GET /branches/report?date_from&date_to → per-unit + consolidated (needs finance.view). perm branches.manage (owner/admin).
- Public catalog: company.settings.catalog_enabled/catalog_slug (unique)/catalog_whatsapp (owner). GET /api/public/catalog/{slug} (no auth; no cost/stock numbers; availability on_order when tracked stock ≤0). product.in_catalog. Frontend /c/:slug, share buttons in Produtos.
- Catalog cart (frontend-only, no backend order record): "Adicionar ao pedido" + qty stepper per product, cart persisted in localStorage `nx-cart-{slug}` (only still-published products count; prices from live catalog), floating "Ver pedido" bar → side sheet with items/qty/remove/total, customer name + notes, "Enviar pedido pelo WhatsApp" opens wa.me with the full itemized order (qty × name, code, on-order flag, line totals, total) to catalog_whatsapp, then clears the cart. Without a store WhatsApp a warning replaces the send button.
- Client portal: POST/GET/DELETE /api/clients/{id}/portal-link (token_urlsafe(32), only SHA-256 stored in portal_tokens, 90-day expiry, one live link per client, audited). GET /api/public/portal/{token} → only that client's sales/installments/confirmed payments. Frontend /portal/:token with printable receipts.
- Daily AI summary: daily_summaries{company_id,date unique}. Cron `.emergent/crons.yml` daily-ai-summary 07:00 America/Sao_Paulo → POST /api/cron/daily-summary (same bearer/dedup guard) → companies with modules.ai, within AI quota. GET /api/ai/daily-summary, POST /ai/daily-summary/generate (manual, consumes quota). Shown on dashboard.
- Test company TEST_Loja Alfa was switched to Premium in the preview DB to test branches; catalog slug test-loja-alfa.

## Stabilization rules (finalization pass)
- Communication: effective mode = MOST restrictive of client comm_mode and sale override (a sale can tighten, never loosen).
- Queue: a message is sendable only if engine verdict is ok AND it is not on hold. Hold (not persisted, message stays queued so resume restores it): rule paused/cancelled or start_date in the future. A rule "completed" by max_messages still lets its last message be sent. Not-due → expired. "Abrir WhatsApp" re-fetches the queue (server re-validates + re-renders text) before opening. Sent messages store sent_date; "recuperado" uses it.
- Discount limit counts unit-price reductions below catalog price. Negative stock prohibition enforced on sales (per branch for branch sales) and on manual branch movements. Zero-total cash sale is created as paid without a payment record.
- _refresh_status uses optimistic concurrency (no lost concurrent payments).
- Daily summary requires ai.assistant + finance.view. Sale detail audit history only with audit.view. Non-owner granters: invites/role changes are capped to the granter's own permissions and discount limit.
- Catalog slug: unique partial index; Branch report "received" = payments paid in the period. Finance "já paga" has its own payment date (default today).
- CORS: wildcard never combined with credentials. Regex searches escaped. image_url must be http(s). LLM failures → 503.
- Frontend: Clerk user change clears React Query cache + active company. Landing sign-in buttons render even while Clerk loads.

## AI chat + voice (Etapas A e B, owner-authorized)
- Floating chat (components/ai/ChatDock.tsx) on every /app screen except /app/ai, shown when user has ai.assistant + finance.view and module ai is on. Uses the SAME assistant (POST /api/ai/assistant/ask, SSE) and history (GET /api/ai/assistant/history, per user+company) as the AI page; shared UI in components/ai/AssistantChat.tsx (AssistantThread, RichText, useVoiceRecorder, VoiceControls).
- Voice: browser MediaRecorder (webm/opus or mp4 on iOS), max 2 min → POST /api/ai/assistant/transcribe (multipart field "audio"; ai.assistant+finance.view; 415 bad type, 413 >10MB, 422 empty/unintelligible; consumes 1 AI quota unit "transcribe"; whisper-1, language pt, Emergent LLM key) → transcript auto-sent to ask with input_mode="voice". Replies are text; assistant messages store output_mode="text" (reserved for future "voice" replies). On the AI page, the Administrador inteligente input also has a mic: the transcript only FILLS the input for review — never auto-executed (existing plan → confirm flow).
- Assistant snapshot now also has dia_de_hoje and per-branch month results (when branches module on); prompt maps "a receber"/despesas/resultado fields and forbids claiming changes were made.

## AI operations on modules (Etapas C e D, owner-authorized) — backend/lib/ai_ops.py
- Same command endpoint POST /api/ai/admin/command (requires ai.admin). Parser (GPT) returns {action,args}; today's date is injected for relative dates. Non-string action / non-dict args → rejected.
- READS (answered immediately, status "answered", result {confirmado, items[]}, no changes): find_clients, find_products, find_sales, sale_details (parcelas+pagamentos), list_collections, list_debtors, finance_summary(today|week|month|last_month). Each checks its own perm (clients.view, products.view, sales.view, collections.view, finance.view).
- WRITES (plan → confirm → execute via existing route functions → audit; perm per action): create/update/archive_client, create/update/deactivate_product, create_sale, reschedule_installment, cancel_sale, create/update/cancel_collection, pause/resume_client_collections. "Excluir" = archive client / deactivate product (history kept; there is no hard delete in the app). CRITICAL (type company name): archive_client, deactivate_product, cancel_sale, cancel_collection. Not undoable: create_sale, cancel_sale, cancel_collection (financial history). Others undo via existing undo endpoint.
- Validation with the same Pydantic models as the screens (ClientIn, ProductIn, SaleCreate, CollectionRuleIn/Update…). Duplicates refused: client with same name/phone/WhatsApp/document, product with same name/code, collection already on sale; create_sale uses idempotency_key "ai-<command id>". Sale without a named product → clarify (sales require products). Installments: N equal parts (remainder on last), first due today+30 (or given), interval 30 days.
- Frontend: components/ai/AdminAgent.tsx (shared by /app/ai tab and the floating chat "Comandar" mode, mic fills input for review). ChatDock has "Perguntar | Comandar" when user has ai.admin.
- Smoke script: backend/tests/ai_ops_smoke.py <token> "<company name>" [base].
