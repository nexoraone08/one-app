# NEXORA ONE — living spec

SaaS multiempresa de gestão (Nexora AI). UI em pt-BR, tema escuro (#101827 / #2563EB / #06B6D4), Sora + Inter.
Implemented: **Phase 1 (foundation) + Phase 2 (commercial)**. Phases 3–9 are planned (sidebar shows "Em breve" → /app/roadmap/:module, nothing simulated).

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
