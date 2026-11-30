"""Static platform definitions kept in code (ship on every publish):
roles, permissions, modules, default plans and integration descriptors."""

# ---- Permissions -----------------------------------------------------------
PERMISSIONS: dict[str, str] = {
    "dashboard.view": "Ver painel e indicadores",
    "clients.view": "Ver clientes",
    "clients.manage": "Cadastrar, editar e arquivar clientes",
    "clients.communication": "Alterar preferências de comunicação",
    "products.view": "Ver produtos",
    "products.manage": "Cadastrar e editar produtos",
    "stock.manage": "Movimentar estoque",
    "sales.view": "Ver vendas",
    "sales.create": "Registrar vendas",
    "sales.edit": "Corrigir vencimentos de vendas",
    "sales.cancel": "Cancelar vendas",
    "payments.register": "Registrar pagamentos",
    "payments.reverse": "Estornar pagamentos",
    "team.view": "Ver equipe",
    "team.manage": "Convidar e gerenciar funcionários",
    "audit.view": "Ver trilha de auditoria",
    "settings.manage": "Editar dados da empresa",
    "settings.owner": "Configurações exclusivas do proprietário (módulos, bloqueio geral)",
    "finance.view": "Ver financeiro e relatórios",
    "finance.manage": "Lançar despesas e receitas",
    "collections.view": "Ver cobranças e calendário",
    "collections.manage": "Configurar e enviar cobranças",
    "branches.manage": "Gerenciar filiais e departamentos",
    "ai.assistant": "Usar o assistente gerencial (IA)",
    "ai.admin": "Usar o administrador inteligente (IA)",
}

OWNER_ONLY = {"settings.owner"}

# Highest first. Each role's defaults; a member may carry a custom permission list.
ROLES: list[str] = ["owner", "admin", "manager", "finance", "seller", "stock", "operator"]
ROLE_LABELS = {
    "owner": "Proprietário", "admin": "Administrador", "manager": "Gerente",
    "finance": "Financeiro", "seller": "Vendedor", "stock": "Estoquista", "operator": "Operador",
}
RANK = {r: len(ROLES) - i for i, r in enumerate(ROLES)}

_ALL = set(PERMISSIONS)
ROLE_PERMISSIONS: dict[str, set[str]] = {
    "owner": _ALL,
    "admin": _ALL - OWNER_ONLY,
    "manager": {
        "dashboard.view", "clients.view", "clients.manage", "clients.communication",
        "products.view", "products.manage", "stock.manage", "sales.view", "sales.create",
        "sales.edit", "sales.cancel", "payments.register", "team.view", "audit.view",
        "finance.view", "collections.view", "collections.manage", "ai.assistant",
    },
    "finance": {
        "dashboard.view", "clients.view", "clients.communication", "sales.view", "sales.edit",
        "payments.register", "payments.reverse", "audit.view",
        "finance.view", "finance.manage", "collections.view", "collections.manage", "ai.assistant",
    },
    "seller": {"dashboard.view", "clients.view", "clients.manage", "products.view", "sales.view", "sales.create"},
    "stock": {"products.view", "products.manage", "stock.manage"},
    "operator": {"clients.view", "products.view", "sales.view"},
}

# ---- Modules ---------------------------------------------------------------
# available=False -> the module is planned for a later phase and cannot be enabled yet.
MODULES: dict[str, dict] = {
    "stock": {"label": "Controle de estoque", "available": True},
    "finance": {"label": "Financeiro", "available": True},
    "collections": {"label": "Cobranças automáticas", "available": True},
    "ai": {"label": "Inteligência artificial", "available": True},
    "branches": {"label": "Filiais e departamentos", "available": True},
}

# Permission -> module it belongs to (module must be enabled for the company).
PERMISSION_MODULE = {
    "stock.manage": "stock", "finance.view": "finance", "finance.manage": "finance",
    "collections.view": "collections", "collections.manage": "collections",
    "ai.assistant": "ai", "ai.admin": "ai", "branches.manage": "branches",
}

# ---- Plans (seeded with $setOnInsert; prices editable by Nexora admins) ------
DEFAULT_PLANS = [
    {
        "id": "basic", "name": "Básico", "price": 29.90, "sort": 1, "active": True,
        "limits": {"users": 1, "clients": 200, "sales_month": 300, "messages_month": 0,
                   "ai_requests_month": 0, "storage_mb": 500},
        "modules": ["stock"],
    },
    {
        "id": "professional", "name": "Profissional", "price": 49.90, "sort": 2, "active": True,
        "limits": {"users": 5, "clients": 2000, "sales_month": 3000, "messages_month": 1000,
                   "ai_requests_month": 300, "storage_mb": 5000},
        "modules": ["stock", "finance", "collections", "ai"],
    },
    {
        "id": "premium", "name": "Premium", "price": 79.90, "sort": 3, "active": True,
        "limits": {"users": 25, "clients": 20000, "sales_month": 30000, "messages_month": 10000,
                   "ai_requests_month": 3000, "storage_mb": 50000},
        "modules": ["stock", "finance", "collections", "ai", "branches"],
    },
]
TRIAL_PLAN = "professional"
TRIAL_DAYS = 7

# ---- External integrations (state is real: no credentials configured yet) -----
INTEGRATIONS = [
    {"key": "whatsapp", "name": "WhatsApp Business (API oficial)", "category": "Mensagens",
     "description": "Envio e recebimento de mensagens, modelos aprovados e status de entrega. Requer conta Meta Business, número verificado e token de acesso."},
    {"key": "pix", "name": "Pix", "category": "Pagamentos",
     "description": "Cobranças Pix com QR Code e confirmação automática. Depende de um provedor (Mercado Pago, Asaas ou banco)."},
    {"key": "mercadopago", "name": "Mercado Pago", "category": "Pagamentos",
     "description": "Links de pagamento, Pix e webhooks de confirmação. Requer access token da conta da empresa."},
    {"key": "asaas", "name": "Asaas", "category": "Pagamentos",
     "description": "Cobranças, boletos, Pix e conciliação. Requer chave de API da conta Asaas."},
    {"key": "openai", "name": "IA (GPT-5)", "category": "Inteligência artificial",
     "description": "Assistente gerencial e administrador inteligente ativos via chave Emergent LLM. Negociação com clientes depende do WhatsApp oficial."},
]

COMM_MODES = {"auto": "Cobrança automática", "manual": "Somente manual", "none": "Não enviar mensagens"}
PAYMENT_METHODS = {"pix": "Pix", "cash": "Dinheiro", "credit_card": "Cartão de crédito",
                   "debit_card": "Cartão de débito", "boleto": "Boleto", "transfer": "Transferência",
                   "store_credit": "Crediário / a prazo", "other": "Outro"}

EXPENSE_CATEGORIES = ["Fornecedores", "Aluguel", "Salários", "Impostos", "Marketing", "Transporte",
                      "Energia/Água/Internet", "Taxas e tarifas", "Retirada do proprietário", "Outros"]
INCOME_CATEGORIES = ["Serviços", "Aporte", "Rendimentos", "Reembolso", "Outros"]
COLLECTION_FREQUENCIES = {"daily": 1, "every_2": 2, "every_3": 3, "weekly": 7}
DEFAULT_COLLECTION_TEMPLATE = (
    "Olá, {cliente}! Aqui é da {empresa}. Consta em aberto {valor_vencido} referente à compra #{venda} "
    "(vencimento {vencimento}). Saldo total da compra: {saldo}. Podemos combinar o pagamento? "
    "Se já pagou, desconsidere. Para não receber mais lembretes, responda SAIR."
)
