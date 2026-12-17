import 'server-only';

import {
  EVENT_TICKET_NUMBER_INDEX,
  type EventTicketNumberAllocation,
} from '@/services/event-ticket-number-allocation.service';

import {
  buildEventTicketQr,
  getActiveEventTicketQrVersion,
  hashEventTicketQr,
} from '@/lib/event-ticket-qr';

import {
  createHash,
} from 'node:crypto';

import type {
  Firestore,
  Transaction,
  Timestamp,
} from 'firebase-admin/firestore';

import {
  EVENT_COLLECTIONS,
  type EventRegistration,
  type EventIssuedTicket,
  type EventAuditLog,
} from '@/lib/event-types';

import {
  isValidEventDocumentId,
} from '@/lib/event-validation';

export class EventTicketIssuanceError
  extends Error {
  constructor() {
    super('INVALID_TICKET_ISSUANCE');
    this.name = 'EventTicketIssuanceError';
  }
}

type TicketIssuanceInput = {
  numberAllocation?: EventTicketNumberAllocation;
  eventId: string;

  orderId: string;

  ticketTypeId: string;

  expectedQuantity: number;

  registrations: readonly EventRegistration[];

  actor:
    | {
        type: 'participant';
        uid: string | null;
      }
    | {
        type: 'admin';
        uid: string;
      }
    | {
        type: 'system';
        uid: null;
      };

  now: Timestamp;
};

function invalid(): never {
  throw new EventTicketIssuanceError();
}

function hash(value: string): string {
  return createHash('sha256')
    .update(value, 'utf8')
    .digest('hex');
}

export function buildEventTicketId(
  registrationId: string
): string {
  if (
    !isValidEventDocumentId(
      registrationId
    )
  ) {
    return invalid();
  }

  return 'ticket_' + hash(
    JSON.stringify([
      'tabstartup-event-ticket-v1',
      registrationId,
    ])
  );
}

export function issueConfirmedEventTickets(
  tx: Transaction,
  db: Firestore,
  input: TicketIssuanceInput
): EventIssuedTicket[] {
  const {
    eventId,
    orderId,
    ticketTypeId,
    expectedQuantity,
    registrations,
    actor,
    now,
  } = input;

  if (
    !isValidEventDocumentId(eventId) ||
    !isValidEventDocumentId(orderId) ||
    !isValidEventDocumentId(ticketTypeId) ||
    !Number.isSafeInteger(expectedQuantity) ||
    expectedQuantity < 1 ||
    expectedQuantity > 20 ||
    registrations.length !== expectedQuantity ||
    !Number.isSafeInteger(now.toMillis()) ||
    now.toMillis() <= 0
  ) {
    return invalid();
  }

  if (
    actor.type === 'admin' &&
    !isValidEventDocumentId(actor.uid)
  ) {
    return invalid();
  }

  if (
    actor.uid !== null &&
    !isValidEventDocumentId(actor.uid)
  ) {
    return invalid();
  }

  const allocation = input.numberAllocation ?? null;

  if (
    allocation !== null &&
    (
      allocation.numbers.length !== expectedQuantity ||
      new Set(allocation.numbers).size !== expectedQuantity
    )
  ) {
    return invalid();
  }

  const seen = new Set<string>();

  const tickets = registrations.map(
    (registration, index) => {
      if (
        !isValidEventDocumentId(
          registration.registrationId
        ) ||
        seen.has(registration.registrationId) ||
        registration.eventId !== eventId ||
        registration.orderId !== orderId ||
        registration.ticketTypeId !== ticketTypeId ||
        registration.status !== 'confirmed' ||
        registration.confirmedAt === null ||
        registration.confirmedAt.toMillis() !==
          now.toMillis() ||
        !registration.participant ||
        (
          registration.participant.uid !== null &&
          !isValidEventDocumentId(
            registration.participant.uid
          )
        )
      ) {
        return invalid();
      }

      seen.add(registration.registrationId);

      const ticketId = buildEventTicketId(
        registration.registrationId
      );

      const ticketNumber =
        allocation?.numbers[index] ??
        (
          'TS-' +
          ticketId.slice('ticket_'.length)
            .toUpperCase()
        );

      // Store only the hash of the secure QR credential.
      const qrKeyVersion =
        getActiveEventTicketQrVersion();

      const qrTokenHash = hashEventTicketQr(
        buildEventTicketQr(ticketId, qrKeyVersion)
      );

      const ticket: EventIssuedTicket = {
        ticketId,

        ticketNumber,

        eventId,

        orderId,

        registrationId:
          registration.registrationId,

        ticketTypeId,

        attendeeUid:
          registration.participant.uid,

        attendanceMode:
          registration.attendanceMode,

        status: 'issued',

        qrTokenHash,
        qrKeyVersion,

        issuedAt: now,

        checkedInAt: null,

        createdAt: now,

        updatedAt: now,
      };

      return ticket;
    }
  );

  // Validate every registration before adding
  // ticket writes to the caller's transaction.

  if (allocation !== null) {
    tx.set(allocation.ref, allocation.data);
  }

  for (const ticket of tickets) {
    if (allocation !== null) {
      const numberRef = db
        .collection(EVENT_TICKET_NUMBER_INDEX)
        .doc(ticket.ticketNumber);

      tx.create(numberRef, {
        ticketNumber: ticket.ticketNumber,
        ticketId: ticket.ticketId,
        eventId: ticket.eventId,
        orderId: ticket.orderId,
        ticketTypeId: ticket.ticketTypeId,
        schemaVersion: 1,
        createdAt: now,
      });
    }

    const ticketRef = db
      .collection(EVENT_COLLECTIONS.tickets)
      .doc(ticket.ticketId);

    const auditRef = db
      .collection(EVENT_COLLECTIONS.auditLogs)
      .doc('issued_' + ticket.ticketId);

    const audit: EventAuditLog = {
      auditId: auditRef.id,

      eventId,

      action: 'ticket_issued',

      actorType: actor.type,

      actorUid: actor.uid,

      resourceType: 'ticket',

      resourceId: ticket.ticketId,

      reason: null,

      createdAt: now,
    };

    // Never overwrite an existing ticket or
    // its original issuance audit record.
    tx.create(ticketRef, ticket);

    tx.create(auditRef, audit);
  }

  return tickets;
}
