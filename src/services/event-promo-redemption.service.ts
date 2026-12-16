import 'server-only';

import type {
  Firestore,
  Transaction,
  Timestamp,
} from 'firebase-admin/firestore';

import {
  EVENT_COLLECTIONS,
  EVENT_SCHEMA_VERSION,
  type EventPromoCode,
  type EventPromoRedemption,
  type EventPromoDiscountSnapshot,
} from '@/lib/event-types';

import {
  calculateEventPromoDiscount,
} from '@/lib/event-promo-discount';

import {
  getEventPromoCodeId,
} from '@/services/event-promo-management.service';

export class EventPromoRedemptionError extends Error {
  constructor(public readonly code: string) {
    super(code);
    this.name = 'EventPromoRedemptionError';
  }
}

function ensure(
  condition: unknown,
  code: string
): asserts condition {
  if (!condition) {
    throw new EventPromoRedemptionError(code);
  }
}

function validCounter(value: unknown): value is number {
  return typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0;
}

export function validateEventPromoEligibility(
  promo: EventPromoCode,
  input: {
    eventId: string;
    ticketTypeId: string;
    code: string;
    currency: 'BDT' | 'USD';
    quantity: number;
    unitAmountMinor: number;
    now: Timestamp;
  }
): EventPromoDiscountSnapshot {
  const promoCodeId = getEventPromoCodeId(
    input.eventId,
    input.code
  );

  ensure(
    promo.schemaVersion === EVENT_SCHEMA_VERSION &&
    promo.promoCodeId === promoCodeId &&
    promo.eventId === input.eventId &&
    promo.code === input.code &&
    promo.active === true,
    'PROMO_NOT_AVAILABLE'
  );

  const nowMs = input.now.toMillis();

  ensure(
    (promo.startsAt === null ||
      promo.startsAt.toMillis() <= nowMs) &&
    (promo.expiresAt === null ||
      promo.expiresAt.toMillis() > nowMs),
    'PROMO_NOT_AVAILABLE'
  );

  ensure(
    promo.ticketTypeIds === null ||
    (
      Array.isArray(promo.ticketTypeIds) &&
      promo.ticketTypeIds.includes(input.ticketTypeId)
    ),
    'PROMO_TICKET_NOT_ELIGIBLE'
  );

  ensure(
    validCounter(promo.reservedUses) &&
    validCounter(promo.consumedUses) &&
    validCounter(promo.reservedDiscountMinor?.BDT) &&
    validCounter(promo.reservedDiscountMinor?.USD) &&
    validCounter(promo.consumedDiscountMinor?.BDT) &&
    validCounter(promo.consumedDiscountMinor?.USD),
    'INVALID_PROMO_COUNTERS'
  );

  const nextUses =
    promo.reservedUses +
    promo.consumedUses +
    input.quantity;

  ensure(
    validCounter(nextUses) &&
    (
      promo.maxUses === null ||
      (
        validCounter(promo.maxUses) &&
        nextUses <= promo.maxUses
      )
    ),
    'PROMO_USAGE_LIMIT_EXCEEDED'
  );

  let calculated: ReturnType<
    typeof calculateEventPromoDiscount
  >;

  try {
    calculated = calculateEventPromoDiscount(
      promo.discount,
      input.currency,
      input.unitAmountMinor,
      input.quantity
    );
  } catch {
    throw new EventPromoRedemptionError(
      'PROMO_DISCOUNT_NOT_AVAILABLE'
    );
  }

  const discount: EventPromoDiscountSnapshot = {
    promoCodeId,
    code: promo.code,
    currency: input.currency,
    originalUnitAmountMinor:
      calculated.originalUnitAmountMinor,
    originalTotalAmountMinor:
      calculated.originalTotalAmountMinor,
    discountAmountMinor:
      calculated.discountAmountMinor,
    payableAmountMinor:
      calculated.payableAmountMinor,
  };

  return discount;
}

export async function prepareEventPromoRedemption(
  tx: Transaction,
  db: Firestore,
  input: {
    eventId: string;
    ticketTypeId: string;
    orderId: string;
    reservationId: string;
    code: string;
    currency: 'BDT' | 'USD';
    quantity: number;
    unitAmountMinor: number;
    expectedPayableAmountMinor: number;
    now: Timestamp;
  }
) {
  const promoCodeId = getEventPromoCodeId(
    input.eventId,
    input.code
  );

  const promoRef = db
    .collection(EVENT_COLLECTIONS.promoCodes)
    .doc(promoCodeId);

  const redemptionRef = db
    .collection(EVENT_COLLECTIONS.promoRedemptions)
    .doc(input.orderId);

  const [promoSnap, redemptionSnap] =
    await tx.getAll(promoRef, redemptionRef);

  ensure(
    promoSnap.exists,
    'PROMO_NOT_AVAILABLE'
  );

  ensure(
    !redemptionSnap.exists,
    'PROMO_REDEMPTION_CONFLICT'
  );

  const promo = promoSnap.data() as EventPromoCode;

  const discount = validateEventPromoEligibility(
    promo,
    input
  );

  ensure(
    discount.payableAmountMinor ===
      input.expectedPayableAmountMinor,
    'PROMO_PRICE_CHANGED'
  );

  const consumed =
    discount.payableAmountMinor === 0;

  const reservedDiscountMinor = {
    ...promo.reservedDiscountMinor,
  };

  const consumedDiscountMinor = {
    ...promo.consumedDiscountMinor,
  };

  const target = consumed
    ? consumedDiscountMinor
    : reservedDiscountMinor;

  target[input.currency] +=
    discount.discountAmountMinor;

  ensure(
    validCounter(target[input.currency]) &&
    validCounter(
      reservedDiscountMinor[input.currency] +
      consumedDiscountMinor[input.currency]
    ),
    'INVALID_PROMO_COUNTERS'
  );

  const redemption: EventPromoRedemption = {
    redemptionId: redemptionRef.id,
    promoCodeId,
    eventId: input.eventId,
    orderId: input.orderId,
    reservationId: input.reservationId,
    ticketTypeId: input.ticketTypeId,
    quantity: input.quantity,
    discount,
    status: consumed ? 'consumed' : 'reserved',
    consumedAt: consumed ? input.now : null,
    releasedAt: null,
    createdAt: input.now,
    updatedAt: input.now,
    schemaVersion: EVENT_SCHEMA_VERSION,
  };

  return {
    promoRef,
    redemptionRef,
    redemption,
    discount,
    counterUpdate: {
      reservedUses:
        promo.reservedUses +
        (consumed ? 0 : input.quantity),
      consumedUses:
        promo.consumedUses +
        (consumed ? input.quantity : 0),
      reservedDiscountMinor,
      consumedDiscountMinor,
    },
  };
}

export function applyEventPromoRedemption(
  tx: Transaction,
  plan: Awaited<
    ReturnType<typeof prepareEventPromoRedemption>
  >
): void {
  tx.update(
    plan.promoRef,
    plan.counterUpdate
  );

  tx.create(
    plan.redemptionRef,
    plan.redemption
  );
}

export async function prepareEventPromoTransition(
  tx: Transaction,
  db: Firestore,
  input: {
    order: import('@/lib/event-types').EventOrder;
    reservation: import('@/lib/event-types').EventReservation;
    targetStatus: 'consumed' | 'released';
    recovery?: boolean;
    now: Timestamp;
  }
) {
  const { order, reservation, targetStatus, now } = input;
  const discount = order.promoDiscount;
  const recovery = input.recovery === true;

  ensure(
    !recovery ||
    (
      targetStatus === 'consumed' &&
      reservation.status === 'expired' &&
      reservation.consumedAt === null &&
      reservation.releasedAt !== null
    ),
    'PROMO_REDEMPTION_CONFLICT'
  );

  const redemptionRef = db
    .collection(EVENT_COLLECTIONS.promoRedemptions)
    .doc(order.orderId);

  const redemptionSnap = await tx.get(redemptionRef);

  if (discount === undefined) {
    ensure(
      reservation.promoRedemptionId === undefined &&
      !redemptionSnap.exists,
      'PROMO_REDEMPTION_CONFLICT'
    );

    return null;
  }

  ensure(
    order.paymentRequired === true &&
    discount.payableAmountMinor > 0 &&
    reservation.promoRedemptionId === order.orderId &&
    reservation.orderId === order.orderId &&
    reservation.eventId === order.eventId &&
    reservation.reservationId === order.reservationId &&
    redemptionSnap.exists,
    'PROMO_REDEMPTION_CONFLICT'
  );

  const redemption =
    redemptionSnap.data() as EventPromoRedemption;

  const item = order.items[0];

  ensure(
    order.items.length === 1 &&
    !!item &&
    redemption.schemaVersion === EVENT_SCHEMA_VERSION &&
    redemption.redemptionId === order.orderId &&
    redemption.orderId === order.orderId &&
    redemption.eventId === order.eventId &&
    redemption.reservationId === reservation.reservationId &&
    redemption.ticketTypeId === item.ticketTypeId &&
    redemption.quantity === item.quantity &&
    redemption.promoCodeId === discount.promoCodeId &&
    redemption.status ===
      (recovery ? 'released' : 'reserved') &&
    redemption.consumedAt === null &&
    (
      recovery
        ? redemption.releasedAt !== null &&
          redemption.releasedAt.toMillis() ===
            reservation.releasedAt?.toMillis()
        : redemption.releasedAt === null
    ) &&
    redemption.updatedAt.toMillis() <= now.toMillis(),
    'PROMO_REDEMPTION_CONFLICT'
  );

  const saved = redemption.discount;

  ensure(
    !!saved &&
    saved.promoCodeId === discount.promoCodeId &&
    saved.code === discount.code &&
    saved.currency === discount.currency &&
    saved.originalUnitAmountMinor ===
      discount.originalUnitAmountMinor &&
    saved.originalTotalAmountMinor ===
      discount.originalTotalAmountMinor &&
    saved.discountAmountMinor ===
      discount.discountAmountMinor &&
    saved.payableAmountMinor ===
      discount.payableAmountMinor,
    'PROMO_REDEMPTION_CONFLICT'
  );

  const promoRef = db
    .collection(EVENT_COLLECTIONS.promoCodes)
    .doc(discount.promoCodeId);

  const promoSnap = await tx.get(promoRef);

  ensure(
    promoSnap.exists,
    'PROMO_REDEMPTION_CONFLICT'
  );

  const promo = promoSnap.data() as EventPromoCode;

  ensure(
    promo.schemaVersion === EVENT_SCHEMA_VERSION &&
    promo.promoCodeId === discount.promoCodeId &&
    promo.eventId === order.eventId &&
    promo.code === discount.code &&
    validCounter(promo.reservedUses) &&
    validCounter(promo.consumedUses) &&
    validCounter(promo.reservedDiscountMinor?.BDT) &&
    validCounter(promo.reservedDiscountMinor?.USD) &&
    validCounter(promo.consumedDiscountMinor?.BDT) &&
    validCounter(promo.consumedDiscountMinor?.USD),
    'INVALID_PROMO_COUNTERS'
  );

  const currency = discount.currency;
  const quantity = redemption.quantity;
  const amount = discount.discountAmountMinor;

  ensure(
    (currency === 'BDT' || currency === 'USD') &&
    validCounter(quantity) &&
    quantity > 0 &&
    validCounter(amount) &&
    amount > 0 &&
    (
      recovery ||
      (
        promo.reservedUses >= quantity &&
        promo.reservedDiscountMinor[currency] >= amount
      )
    ),
    'INVALID_PROMO_COUNTERS'
  );

  if (recovery) {
    const nextUses =
      promo.reservedUses +
      promo.consumedUses +
      quantity;

    ensure(
      validCounter(nextUses) &&
      (
        promo.maxUses === null ||
        (
          validCounter(promo.maxUses) &&
          promo.maxUses > 0
        )
      ),
      'INVALID_PROMO_COUNTERS'
    );

    ensure(
      promo.maxUses === null ||
      nextUses <= promo.maxUses,
      'PROMO_USAGE_LIMIT_EXCEEDED'
    );
  }

  const consumed = targetStatus === 'consumed';

  const reservedUses =
    promo.reservedUses - (recovery ? 0 : quantity);

  const consumedUses =
    promo.consumedUses + (consumed ? quantity : 0);

  const reservedDiscountMinor = {
    ...promo.reservedDiscountMinor,
  };

  const consumedDiscountMinor = {
    ...promo.consumedDiscountMinor,
  };

  if (!recovery) {
    reservedDiscountMinor[currency] -= amount;
  }

  if (consumed) {
    consumedDiscountMinor[currency] += amount;
  }

  ensure(
    validCounter(reservedUses) &&
    validCounter(consumedUses) &&
    validCounter(reservedUses + consumedUses) &&
    validCounter(reservedDiscountMinor[currency]) &&
    validCounter(consumedDiscountMinor[currency]) &&
    validCounter(
      reservedDiscountMinor[currency] +
      consumedDiscountMinor[currency]
    ),
    'INVALID_PROMO_COUNTERS'
  );

  return {
    promoRef,
    redemptionRef,

    counterUpdate: {
      reservedUses,
      consumedUses,
      reservedDiscountMinor,
      consumedDiscountMinor,
    },

    redemptionUpdate: {
      status: targetStatus,
      consumedAt: consumed ? now : null,
      releasedAt: recovery
        ? redemption.releasedAt
        : consumed ? null : now,
      updatedAt: now,
    },
  };
}

export function applyEventPromoTransition(
  tx: Transaction,
  plan: Awaited<
    ReturnType<typeof prepareEventPromoTransition>
  >
): void {
  if (plan === null) {
    return;
  }

  tx.update(
    plan.promoRef,
    plan.counterUpdate
  );

  tx.update(
    plan.redemptionRef,
    plan.redemptionUpdate
  );
}
