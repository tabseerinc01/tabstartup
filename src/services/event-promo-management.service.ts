import 'server-only';

import { createHash } from 'node:crypto';
import { Timestamp } from 'firebase-admin/firestore';
import { getFirebaseAdmin } from '@/firebase/admin';

import {
  EVENT_COLLECTIONS,
  EVENT_SCHEMA_VERSION,
  type EventRecord,
  type EventPromoCode,
  type EventAuditLog,
  type EventTicketType,
} from '@/lib/event-types';

import {
  validateEventPromoInput,
} from '@/lib/event-promo-input';

import {
  isValidEventDocumentId,
} from '@/lib/event-validation';

import {
  requireEventAdmin,
  evaluateEventManagementAccess,
} from '@/services/event-authorization.service';

import {
  assertCurrentEventAdmin,
  EventManagementError,
} from '@/services/event-management.service';

export class EventPromoManagementError extends Error {
  constructor(public readonly code: string) {
    super(code);
    this.name = 'EventPromoManagementError';
  }
}

export function getEventPromoCodeId(
  eventId: string,
  code: string
): string {
  return createHash('sha256')
    .update(JSON.stringify([eventId, code]))
    .digest('hex');
}

export async function saveManagedEventPromo(
  idToken: string,
  eventId: string,
  input: unknown,
  expectedUpdatedAtMs: number | null
): Promise<EventPromoCode> {
  const permission = 'event:manage_promos';

  const context = await requireEventAdmin(
    idToken,
    permission
  );

  if (
    !isValidEventDocumentId(eventId) ||
    /^__.*__$/.test(eventId)
  ) {
    throw new EventManagementError('INVALID_EVENT_ID');
  }

  const config = validateEventPromoInput(input);
  const { adminDb } = getFirebaseAdmin();

  const promoCodeId = getEventPromoCodeId(
    eventId,
    config.code
  );

  const eventRef = adminDb
    .collection(EVENT_COLLECTIONS.events)
    .doc(eventId);

  const promoRef = adminDb
    .collection(EVENT_COLLECTIONS.promoCodes)
    .doc(promoCodeId);

  return adminDb.runTransaction(async tx => {
    await assertCurrentEventAdmin(
      tx,
      context,
      idToken
    );

    const [eventSnap, promoSnap] =
      await tx.getAll(eventRef, promoRef);

    if (!eventSnap.exists) {
      throw new EventManagementError('EVENT_NOT_FOUND');
    }

    const event = eventSnap.data() as EventRecord;

    if (
      event.eventId !== eventId ||
      event.schemaVersion !== EVENT_SCHEMA_VERSION ||
      !evaluateEventManagementAccess(
        context.account,
        permission,
        event
      ).allowed
    ) {
      throw new EventManagementError('EVENT_ACCESS_DENIED');
    }

    if (
      event.status !== 'published' ||
      event.endsAt.toMillis() <= Date.now()
    ) {
      throw new EventManagementError('EVENT_STATUS_CONFLICT');
    }

    const previous = promoSnap.exists
      ? promoSnap.data() as EventPromoCode
      : null;

    if (previous) {
      if (
        previous.eventId !== eventId ||
        previous.promoCodeId !== promoCodeId ||
        previous.code !== config.code ||
        previous.schemaVersion !== EVENT_SCHEMA_VERSION
      ) {
        throw new EventPromoManagementError('INVALID_PROMO_DATA');
      }

      if (expectedUpdatedAtMs === null) {
        throw new EventPromoManagementError('PROMO_ALREADY_EXISTS');
      }

      if (
        previous.updatedAt.toMillis() !== expectedUpdatedAtMs
      ) {
        throw new EventPromoManagementError('PROMO_VERSION_CONFLICT');
      }
    } else if (expectedUpdatedAtMs !== null) {
      throw new EventPromoManagementError('PROMO_NOT_FOUND');
    }

    const reservedUses = previous?.reservedUses ?? 0;
    const consumedUses = previous?.consumedUses ?? 0;
    const committedUses = reservedUses + consumedUses;

    if (
      !Number.isSafeInteger(reservedUses) ||
      !Number.isSafeInteger(consumedUses) ||
      !Number.isSafeInteger(committedUses) ||
      reservedUses < 0 ||
      consumedUses < 0
    ) {
      throw new EventPromoManagementError('INVALID_PROMO_COUNTERS');
    }

    if (
      config.maxUses !== null &&
      config.maxUses < committedUses
    ) {
      throw new EventPromoManagementError('PROMO_LIMIT_BELOW_USAGE');
    }

    if (config.ticketTypeIds !== null) {
      const refs = config.ticketTypeIds.map(id =>
        adminDb.collection(EVENT_COLLECTIONS.ticketTypes).doc(id)
      );

      const tickets = await tx.getAll(...refs);

      for (const snap of tickets) {
        const ticket = snap.data() as EventTicketType | undefined;

        if (
          !ticket ||
          ticket.eventId !== eventId ||
          ticket.ticketTypeId !== snap.id ||
          ticket.schemaVersion !== EVENT_SCHEMA_VERSION ||
          ticket.pricingType !== 'paid'
        ) {
          throw new EventPromoManagementError('INVALID_PROMO_TICKET');
        }
      }
    }

    const now = Timestamp.fromMillis(
      Math.max(
        Date.now(),
        previous ? previous.updatedAt.toMillis() + 1 : 0
      )
    );

    const promo: EventPromoCode = {
      promoCodeId,
      eventId,
      code: config.code,
      discount: config.discount,
      ticketTypeIds: config.ticketTypeIds,
      active: config.active,
      maxUses: config.maxUses,
      reservedUses,
      consumedUses,

      reservedDiscountMinor:
        previous?.reservedDiscountMinor ?? {
          BDT: 0,
          USD: 0,
        },

      consumedDiscountMinor:
        previous?.consumedDiscountMinor ?? {
          BDT: 0,
          USD: 0,
        },
      startsAt: config.startsAtMs === null
        ? null
        : Timestamp.fromMillis(config.startsAtMs),
      expiresAt: config.expiresAtMs === null
        ? null
        : Timestamp.fromMillis(config.expiresAtMs),
      createdByUid: previous?.createdByUid ?? context.uid,
      updatedByUid: context.uid,
      createdAt: previous?.createdAt ?? now,
      updatedAt: now,
      schemaVersion: EVENT_SCHEMA_VERSION,
    };

    if (previous) {
      tx.set(promoRef, promo);
    } else {
      tx.create(promoRef, promo);
    }

    const auditRef = adminDb
      .collection(EVENT_COLLECTIONS.auditLogs)
      .doc();

    const audit: EventAuditLog = {
      auditId: auditRef.id,
      eventId,
      action: previous
        ? 'promo_code_updated'
        : 'promo_code_created',
      actorType: 'admin',
      actorUid: context.uid,
      resourceType: 'promo_code',
      resourceId: promoCodeId,
      reason: null,
      createdAt: now,
    };

    tx.create(auditRef, audit);

    return promo;
  });
}


export async function listManagedEventPromos(
  idToken: string,
  eventId: string
): Promise<EventPromoCode[]> {
  const permission = 'event:manage_promos';

  const context = await requireEventAdmin(
    idToken,
    permission
  );

  if (
    !isValidEventDocumentId(eventId) ||
    /^__.*__$/.test(eventId)
  ) {
    throw new EventManagementError('INVALID_EVENT_ID');
  }

  const { adminDb } = getFirebaseAdmin();

  return adminDb.runTransaction(async tx => {
    await assertCurrentEventAdmin(
      tx,
      context,
      idToken
    );

    const eventSnap = await tx.get(
      adminDb.collection(EVENT_COLLECTIONS.events)
        .doc(eventId)
    );

    if (!eventSnap.exists) {
      throw new EventManagementError('EVENT_NOT_FOUND');
    }

    const event = eventSnap.data() as EventRecord;

    if (
      event.eventId !== eventId ||
      event.schemaVersion !== EVENT_SCHEMA_VERSION ||
      !evaluateEventManagementAccess(
        context.account,
        permission,
        event
      ).allowed
    ) {
      throw new EventManagementError('EVENT_ACCESS_DENIED');
    }

    const snapshot = await tx.get(
      adminDb.collection(EVENT_COLLECTIONS.promoCodes)
        .where('eventId', '==', eventId)
    );

    return snapshot.docs.map(doc => {
      const promo = doc.data() as EventPromoCode;

      if (
        promo.eventId !== eventId ||
        promo.promoCodeId !== doc.id ||
        promo.schemaVersion !== EVENT_SCHEMA_VERSION ||
        getEventPromoCodeId(eventId, promo.code) !== doc.id
      ) {
        throw new EventPromoManagementError(
          'INVALID_PROMO_DATA'
        );
      }

      return promo;
    }).sort((a, b) =>
      b.createdAt.toMillis() - a.createdAt.toMillis()
    );
  });
}
