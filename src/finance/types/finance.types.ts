export const EXPENSE_CATEGORIES = [
  'insumos',
  'sueldos',
  'servicios',
  'arriendo',
  'mantenimiento',
  'otros',
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const FINANCE_GROUP_BY = ['day', 'week', 'month'] as const;

export type FinanceGroupBy = (typeof FINANCE_GROUP_BY)[number];

export const BUSINESS_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export interface FinanceSeriesPoint {
  period: string;
  incomeCents: number;
  expensesCents: number;
  netCents: number;
}

export interface ExpenseRow {
  id: string;
  category: ExpenseCategory;
  amountCents: number;
  date: string;
  description: string | null;
  status: 'active' | 'voided';
  recordedById: string;
  recordedByName: string | null;
  createdAt: Date;
  voidedAt: Date | null;
  voidedById: string | null;
  voidedByName: string | null;
  voidReason: string | null;
}

export interface ExpenseLockRow {
  id: string;
  voidedAt: Date | null;
}

export interface BusinessClockRow {
  timeZone: string;
  today: string;
}

export interface DailyAmountRow {
  date: string;
  amount: string;
}

export interface DailyPaymentRow extends DailyAmountRow {
  method: 'cash' | 'transfer';
}

export interface DailyExpenseRow extends DailyAmountRow {
  category: ExpenseCategory;
}

export interface TopProductRow {
  productId: string;
  name: string;
  quantity: string;
  revenue: string;
}
