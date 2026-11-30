"""Pydantic v2 request/response models. Mirrored by hand in frontend/src/lib/types.ts."""

from typing import Literal, Optional

from pydantic import BaseModel, EmailStr, Field, field_validator

CommMode = Literal["auto", "manual", "none"]
PaymentType = Literal["cash", "installments", "deferred"]


class CompanyCreate(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    document: Optional[str] = Field(default=None, max_length=30)
    segment: str = Field(default="varejo", max_length=60)
    phone: Optional[str] = Field(default=None, max_length=30)


class CompanyUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=120)
    document: Optional[str] = Field(default=None, max_length=30)
    segment: Optional[str] = Field(default=None, max_length=60)
    phone: Optional[str] = Field(default=None, max_length=30)


class OwnerSettingsUpdate(BaseModel):
    modules: Optional[dict[str, bool]] = None
    messaging_block: Optional[bool] = None
    default_comm_mode: Optional[CommMode] = None
    stock_auto_deduct: Optional[bool] = None
    allow_negative_stock: Optional[bool] = None
    collection_window_start: Optional[str] = Field(default=None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    collection_window_end: Optional[str] = Field(default=None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    skip_sundays_holidays: Optional[bool] = None
    catalog_enabled: Optional[bool] = None
    catalog_slug: Optional[str] = Field(default=None, pattern=r"^[a-z0-9][a-z0-9-]{2,39}$")
    catalog_whatsapp: Optional[str] = Field(default=None, max_length=30)


class ClientIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    phone: Optional[str] = Field(default=None, max_length=30)
    whatsapp: Optional[str] = Field(default=None, max_length=30)
    email: Optional[EmailStr] = None
    address: Optional[str] = Field(default=None, max_length=300)
    document: Optional[str] = Field(default=None, max_length=30)
    notes: Optional[str] = Field(default=None, max_length=2000)

    @field_validator("email", mode="before")
    @classmethod
    def blank_email(cls, v):
        return v or None


class ClientCommUpdate(BaseModel):
    comm_mode: CommMode
    reason: Optional[str] = Field(default=None, max_length=300)


class ProductIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    code: Optional[str] = Field(default=None, max_length=40)
    category: Optional[str] = Field(default=None, max_length=60)
    description: Optional[str] = Field(default=None, max_length=2000)
    image_url: Optional[str] = Field(default=None, max_length=1000)
    cost: float = Field(default=0, ge=0)
    price: float = Field(ge=0)
    unit: str = Field(default="un", max_length=10)
    track_stock: bool = False
    min_stock: float = Field(default=0, ge=0)
    active: bool = True
    in_catalog: bool = True

    @field_validator("image_url", mode="before")
    @classmethod
    def _http_image(cls, v):
        v = (v or "").strip() or None
        if v and not v.lower().startswith(("https://", "http://")):
            raise ValueError("A imagem deve ser um link http(s)")
        return v

class StockMoveIn(BaseModel):
    type: Literal["in", "out", "adjust"]
    quantity: float = Field(gt=0)
    reason: Optional[str] = Field(default=None, max_length=300)
    branch_id: Optional[str] = None


class SaleItemIn(BaseModel):
    product_id: str
    quantity: float = Field(gt=0)
    unit_price: Optional[float] = Field(default=None, ge=0)


class InstallmentIn(BaseModel):
    amount: float = Field(gt=0)
    due_date: str  # YYYY-MM-DD


class SaleCreate(BaseModel):
    client_id: str
    date: Optional[str] = None
    items: list[SaleItemIn] = Field(min_length=1)
    discount: float = Field(default=0, ge=0)
    payment_method: str = "pix"
    payment_type: PaymentType = "cash"
    installments: Optional[list[InstallmentIn]] = None
    paid_now: bool = False  # for cash sales: register the full payment immediately
    comm_mode: Optional[CommMode] = None
    branch_id: Optional[str] = None
    notes: Optional[str] = Field(default=None, max_length=2000)
    idempotency_key: Optional[str] = Field(default=None, max_length=80)


class SaleCancel(BaseModel):
    reason: str = Field(min_length=3, max_length=300)


class InstallmentReschedule(BaseModel):
    due_date: str
    reason: str = Field(min_length=3, max_length=300)


class PaymentIn(BaseModel):
    installment_id: str
    amount: float = Field(gt=0)
    method: str = "pix"
    paid_at: Optional[str] = None
    notes: Optional[str] = Field(default=None, max_length=500)
    idempotency_key: Optional[str] = Field(default=None, max_length=80)


class PaymentReverse(BaseModel):
    reason: str = Field(min_length=3, max_length=300)


class MemberInvite(BaseModel):
    email: EmailStr
    role: str
    name: Optional[str] = Field(default=None, max_length=120)


class MemberUpdate(BaseModel):
    role: Optional[str] = None
    status: Optional[Literal["active", "blocked"]] = None
    permissions: Optional[list[str]] = None
    reset_permissions: bool = False
    discount_limit_pct: Optional[float] = Field(default=None, ge=0, le=100)


class PlanUpdate(BaseModel):
    name: Optional[str] = None
    price: Optional[float] = Field(default=None, ge=0)
    active: Optional[bool] = None
    limits: Optional[dict[str, int]] = None
    modules: Optional[list[str]] = None


class AdminCompanyUpdate(BaseModel):
    status: Optional[Literal["active", "suspended", "cancelled"]] = None
    plan_id: Optional[str] = None
    subscription_status: Optional[Literal["trialing", "active", "past_due", "cancelled"]] = None
    extend_trial_days: Optional[int] = Field(default=None, ge=1, le=60)
    reason: Optional[str] = Field(default=None, max_length=300)


class FinanceEntryIn(BaseModel):
    type: Literal["expense", "income"]
    description: str = Field(min_length=2, max_length=200)
    category: str = Field(default="Outros", max_length=60)
    amount: float = Field(gt=0)
    due_date: str
    paid: bool = False
    paid_at: Optional[str] = None
    method: str = "pix"
    notes: Optional[str] = Field(default=None, max_length=1000)


class FinanceEntryPay(BaseModel):
    paid_at: Optional[str] = None
    method: str = "pix"


class CollectionRuleIn(BaseModel):
    sale_id: str
    start_date: str
    send_time: str = Field(default="09:00", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    frequency: Literal["daily", "every_2", "every_3", "weekly", "custom"] = "every_3"
    custom_days: Optional[int] = Field(default=None, ge=1, le=60)
    max_messages: int = Field(default=5, ge=1, le=60)
    tolerance_days: int = Field(default=0, ge=0, le=60)
    template: Optional[str] = Field(default=None, max_length=1000)


class CollectionRuleUpdate(BaseModel):
    start_date: Optional[str] = None
    send_time: Optional[str] = Field(default=None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    frequency: Optional[Literal["daily", "every_2", "every_3", "weekly", "custom"]] = None
    custom_days: Optional[int] = Field(default=None, ge=1, le=60)
    max_messages: Optional[int] = Field(default=None, ge=1, le=60)
    tolerance_days: Optional[int] = Field(default=None, ge=0, le=60)
    template: Optional[str] = Field(default=None, max_length=1000)
    status: Optional[Literal["active", "paused", "cancelled"]] = None


class BranchIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    kind: Literal["branch", "department"] = "branch"
    parent_id: Optional[str] = None
    address: Optional[str] = Field(default=None, max_length=300)
    active: bool = True
