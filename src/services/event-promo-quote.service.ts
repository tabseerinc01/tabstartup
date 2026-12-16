import 'server-only';

import { Timestamp } from 'firebase-admin/firestore';
import { getFirebaseAdmin } from '@/firebase/admin';

import {
  EVENT_COLLECTIONS,
  EVENT_SCHEMA_VERSION,
  PLATFORM_EVENT_ORGANIZER_ID,
  type EventRecord,
  type EventTicketType,
  type EventTicketInventory,
  type EventPromoCode,
} from '@/lib/event-types';

import {
  EventRegistrationError,
  type EventRegistrationErrorCode,
  buildEventTicketEligibilityPlan,
} from '@/lib/event-registration-policy';

import {
  isValidEventDocumentId,
} from '@/lib/event-validation';

import {
  validateEventPromoQuoteInput,
} from '@/lib/event-promo-quote-input';

import {
  resolveEventRegistrationActor,
  revalidateEventRegistrationActor,
  type RegistrationAccessContext,
} from '@/services/event-registration.service';

import {
  validateEventPromoEligibility,
  EventPromoRedemptionError,
} from '@/services/event-promo-redemption.service';

import {
  getEventPromoCodeId,
} from '@/services/event-promo-management.service';

import {
  requirePaymentProviderEnabled,
} from '@/services/payments/payment-provider.service';

import {
  getBkashManualConfiguration,
} from '@/services/payments/bkash-manual-provider.service';

function ensure(
  condition: unknown,
  code: EventRegistrationErrorCode
): asserts condition {
  if (!condition) {
    throw new EventRegistrationError(code);
  }
}

export async function quoteEventPromo(
  rawInput: unknown,
  access: RegistrationAccessContext
) {
  const input = validateEventPromoQuoteInput(rawInput);

  const { adminDb, adminAuth } = getFirebaseAdmin();

  const { purchaserUid } =
    await resolveEventRegistrationActor(access);

  return adminDb.runTransaction(async tx => {
    await revalidateEventRegistrationActor(
      tx,
      adminDb,
      adminAuth,
      access,
      purchaserUid
    );

    const slugSnap = await tx.get(
      adminDb.collection(EVENT_COLLECTIONS.slugs)
        .doc(input.eventSlug)
    );

    ensure(slugSnap.exists, 'EVENT_NOT_FOUND');

    const claim = slugSnap.data();

    ensure(
      claim &&
      claim.schemaVersion === EVENT_SCHEMA_VERSION &&
      claim.slug === input.eventSlug &&
      claim.organizerType === 'platform' &&
      claim.organizerId === PLATFORM_EVENT_ORGANIZER_ID &&
      isValidEventDocumentId(claim.eventId) &&
      !/^__.*__$/.test(claim.eventId),
      'EVENT_DATA_INVALID'
    );

    const eventId: string = claim.eventId;

    const [
      eventSnap,
      ticketSnap,
      inventorySnap,
      publicEventSnap,
      publicTicketSnap,
    ] = await tx.getAll(
      adminDb.collection(EVENT_COLLECTIONS.events)
        .doc(eventId),
      adminDb.collection(EVENT_COLLECTIONS.ticketTypes)
        .doc(input.ticketTypeId),
      adminDb.collection(EVENT_COLLECTIONS.inventory)
        .doc(input.ticketTypeId),
      adminDb.collection(EVENT_COLLECTIONS.publicEvents)
        .doc(eventId),
      adminDb.collection(EVENT_COLLECTIONS.publicTicketTypes)
        .doc(input.ticketTypeId)
    );

    ensure(eventSnap.exists, 'EVENT_NOT_FOUND');
    ensure(ticketSnap.exists, 'TICKET_NOT_FOUND');
    ensure(inventorySnap.exists, 'INVALID_EVENT_INVENTORY');

    const event = eventSnap.data() as EventRecord;
    const ticket = ticketSnap.data() as EventTicketType;
    const inventory =
      inventorySnap.data() as EventTicketInventory;

    ensure(event.eventId === eventId, 'EVENT_DATA_INVALID');

    ensure(
      event.registrationAccess === undefined ||
      event.registrationAccess === 'public' ||
      event.registrationAccess === 'public_and_invitation',
      'REGISTRATION_NOT_OPEN'
    );

    ensure(
      ticket.access === undefined ||
      ticket.access === 'public',
      'TICKET_UNAVAILABLE'
    );

    const publicEvent = publicEventSnap.data();
    const publicTicket = publicTicketSnap.data();

    ensure(
      publicEventSnap.exists &&
      publicEvent?.eventId === eventId &&
      publicEvent?.slug === event.slug &&
      publicEvent?.visibility === 'public' &&
      publicEvent?.registrationStatus === 'open',
      'REGISTRATION_NOT_OPEN'
    );

    ensure(
      publicTicketSnap.exists &&
      publicTicket?.eventId === eventId &&
      publicTicket?.ticketTypeId === ticket.ticketTypeId,
      'TICKET_UNAVAILABLE'
    );

    const now = Timestamp.now();

    const plan = buildEventTicketEligibilityPlan(
      event,
      ticket,
      inventory,
      input,
      purchaserUid,
      now
    );

    if (
      ticket.pricingType !== 'paid' ||
      !plan.payment.paymentRequired
    ) {
      throw new EventPromoRedemptionError(
        'PROMO_TICKET_NOT_ELIGIBLE'
      );
    }

    requirePaymentProviderEnabled(plan.payment.provider);

    if (plan.payment.provider === 'bkash_manual') {
      await getBkashManualConfiguration(tx, adminDb);
    }

    const promoCodeId = getEventPromoCodeId(
      eventId,
      input.promoCode
    );

    const promoSnap = await tx.get(
      adminDb.collection(EVENT_COLLECTIONS.promoCodes)
        .doc(promoCodeId)
    );

    if (!promoSnap.exists) {
      throw new EventPromoRedemptionError(
        'PROMO_NOT_AVAILABLE'
      );
    }

    const discount = validateEventPromoEligibility(
      promoSnap.data() as EventPromoCode,
      {
        eventId,
        ticketTypeId: input.ticketTypeId,
        code: input.promoCode,
        currency: input.currency,
        quantity: input.quantity,
        unitAmountMinor: plan.item.unitAmountMinor,
        now,
      }
    );

    return {
      code: discount.code,
      currency: discount.currency,
      quantity: input.quantity,
      originalUnitAmountMinor:
        discount.originalUnitAmountMinor,
      originalTotalAmountMinor:
        discount.originalTotalAmountMinor,
      discountAmountMinor:
        discount.discountAmountMinor,
      payableAmountMinor:
        discount.payableAmountMinor,
    };
  }, { readOnly: true });
}
