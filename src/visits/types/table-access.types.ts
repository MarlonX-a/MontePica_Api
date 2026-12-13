export type ClientTableStatus = 'free' | 'occupied';

export interface ClientTableRow {
  tableId: string;
  tableCode: string;
  status: ClientTableStatus;
}

export interface ResolveQrFindMesaRow extends ClientTableRow {
  active: boolean;
  operating: boolean;
}

export interface JoinFindMesaRow {
  id: string;
}

export interface JoinFindJornadaOperativaRow {
  id: string;
}

export interface JoinLockMesaRow {
  id: string;
  code: string;
  active: boolean;
  qrHash: string | null;
  qrVersion: number;
}

export type JoinTarget = { qrToken: string } | { tableId: string };

export interface JoinedTable {
  tableId: string;
  tableCode: string;
  visitId: string;
  openedVisit: boolean;
  /** QR version proven by the request; null for manual requests. */
  qrVersion: number | null;
}
