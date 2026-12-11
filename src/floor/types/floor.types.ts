export interface FloorTableRow {
  tableId: string;
  tableCode: string;
  visitId: string | null;
  openedAt: Date | null;
}

export interface VisitCountRow {
  visitId: string;
  count: number;
}

export interface AccountBalanceRow {
  id: string;
  visitId: string;
  participantId: string;
  alias: string;
  status: string;
  billRequestedAt: Date | null;
  totalCents: number;
  paidCents: number;
  /** Paid plus zero-total settlements: what no longer has to be collected. */
  resolvedCents: number;
}

export interface FloorParticipantRow {
  id: string;
  alias: string;
  status: string;
  accessMethod: 'qr' | 'manual';
  requestedAt: Date;
}

export interface FloorOrderItemRow {
  id: string;
  versionId: string;
  productId: string;
  productName: string;
  quantity: number;
  unitPriceCents: number;
  subtotalCents: number;
  notes: string | null;
}

export interface FloorOrderRow {
  id: string;
  versionId: string;
  participantId: string;
  alias: string;
  status: string;
  version: number;
  submittedAt: Date;
  notes: string | null;
  totalCents: number;
  currency: string;
  createdByStaff: boolean;
}

export interface FloorPendingTransferRow {
  paymentId: string;
  accountId: string;
  amountCents: number;
  submittedAt: Date;
}

export interface FloorCancellationRequestRow {
  id: string;
  orderId: string;
  reason: string;
  requestedAt: Date;
}
