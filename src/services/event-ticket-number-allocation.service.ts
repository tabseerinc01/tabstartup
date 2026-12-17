import 'server-only';

import type {
  Firestore,
  Transaction,
  Timestamp,
} from 'firebase-admin/firestore';

import {
  isValidEventTicketPrefix,
  formatShortEventTicketNumber,
} from '@/lib/event-ticket-number';

export const EVENT_TICKET_NUMBER_COUNTERS =
  'eventTicketNumberCounters';

export const EVENT_TICKET_NUMBER_INDEX =
  'eventTicketNumberIndex';

export async function prepareEventTicketNumbers(
  tx: Transaction,
  db: Firestore,
  prefix: unknown,
  quantity: number,
  now: Timestamp
) {
  if (
    !Number.isSafeInteger(quantity) ||
    quantity < 1 ||
    quantity > 20
  ) {
    throw new Error('INVALID_TICKET_NUMBER_QUANTITY');
  }

  // Preserve legacy issuance for unconfigured categories.
  if (prefix === undefined) {
    return null;
  }

  if (!isValidEventTicketPrefix(prefix)) {
    throw new Error('INVALID_TICKET_NUMBER_PREFIX');
  }

  const ref = db
    .collection(EVENT_TICKET_NUMBER_COUNTERS)
    .doc(prefix);

  const snapshot = await tx.get(ref);

  const lastSerial = snapshot.exists
    ? snapshot.data()?.lastSerial
    : 0;

  if (
    !Number.isSafeInteger(lastSerial) ||
    lastSerial < 0 ||
    lastSerial + quantity > 99999999 ||
    (
      snapshot.exists &&
      (
        snapshot.data()?.prefix !== prefix ||
        snapshot.data()?.schemaVersion !== 1
      )
    )
  ) {
    throw new Error('INVALID_TICKET_NUMBER_COUNTER');
  }

  const numbers = Array.from(
    { length: quantity },
    (_, index) =>
      formatShortEventTicketNumber(
        prefix,
        lastSerial + index + 1
      )
  );

  return {
    ref,
    numbers,
    data: {
      prefix,
      lastSerial: lastSerial + quantity,
      schemaVersion: 1,
      updatedAt: now,
    },
  };
}

export type EventTicketNumberAllocation =
  Awaited<ReturnType<typeof prepareEventTicketNumbers>>;
