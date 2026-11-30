const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export const money = (v: number | null | undefined) => brl.format(v ?? 0);

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = iso.length === 10 ? new Date(`${iso}T12:00:00`) : new Date(iso);
  return d.toLocaleDateString("pt-BR");
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

/** Adds `months` to a YYYY-MM-DD date, clamping to the month's last day. */
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  const t = new Date(`${iso}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + days);
  return t.toISOString().slice(0, 10);
}

/** Splits total into n installments in cents; the last absorbs the rounding remainder. */
export function splitAmount(total: number, n: number): number[] {
  const cents = Math.round(total * 100);
  const base = Math.floor(cents / n);
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? cents - base * (n - 1) : base) / 100);
}

export const COMM_LABELS: Record<string, string> = {
  auto: "Cobrança automática",
  manual: "Somente manual",
  none: "Não enviar mensagens",
};

export const PAYMENT_LABELS: Record<string, string> = {
  pix: "Pix", cash: "Dinheiro", credit_card: "Cartão de crédito", debit_card: "Cartão de débito",
  boleto: "Boleto", transfer: "Transferência", store_credit: "Crediário / a prazo", other: "Outro",
};

export const PAYMENT_TYPE_LABELS: Record<string, string> = {
  cash: "À vista", installments: "Parcelado", deferred: "A prazo",
};

export const SALE_STATUS: Record<string, { label: string; tone: Tone }> = {
  open: { label: "Em aberto", tone: "info" },
  partial: { label: "Parcial", tone: "warning" },
  paid: { label: "Quitada", tone: "success" },
  overdue: { label: "Em atraso", tone: "danger" },
  cancelled: { label: "Cancelada", tone: "muted" },
};

export const INSTALLMENT_STATUS: Record<string, { label: string; tone: Tone }> = {
  pending: { label: "Pendente", tone: "info" },
  partial: { label: "Parcial", tone: "warning" },
  paid: { label: "Paga", tone: "success" },
  overdue: { label: "Vencida", tone: "danger" },
};

export type Tone = "info" | "success" | "warning" | "danger" | "muted" | "ai";

export function waLink(phone: string | null | undefined, text: string): string | null {
  const digits = (phone ?? "").replace(/\D/g, "");
  if (digits.length < 10) return null;
  const full = digits.length <= 11 ? `55${digits}` : digits;
  return `https://wa.me/${full}?text=${encodeURIComponent(text)}`;
}

export function newKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
