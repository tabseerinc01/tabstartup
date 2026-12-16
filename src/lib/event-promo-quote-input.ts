import 'server-only';

import {
  EventRegistrationInputError,
} from '@/lib/event-registration-input';

import {
  type EventTicketEligibilityInput,
} from '@/lib/event-registration-policy';

import {
  EVENT_LIMITS,
  isValidEventDocumentId,
  isValidEventSlug,
} from '@/lib/event-validation';

export interface EventPromoQuoteInput
  extends EventTicketEligibilityInput {
  currency: 'BDT' | 'USD';
  promoCode: string;
}

function ensure(
  condition: unknown,
  field: string
): asserts condition {
  if (!condition) {
    throw new EventRegistrationInputError(field);
  }
}

export function validateEventPromoQuoteInput(
  value: unknown
): EventPromoQuoteInput {
  ensure(
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value),
    'body'
  );

  const input = value as Record<string, unknown>;

  const allowed = [
    'eventSlug',
    'ticketTypeId',
    'quantity',
    'currency',
    'expectedUnitAmountMinor',
    'promoCode',
  ];

  ensure(
    Object.keys(input).every(
      key => allowed.includes(key)
    ),
    'body'
  );

  ensure(
    typeof input.eventSlug === 'string' &&
    isValidEventSlug(input.eventSlug),
    'eventSlug'
  );

  ensure(
    typeof input.ticketTypeId === 'string' &&
    isValidEventDocumentId(input.ticketTypeId) &&
    !/^__.*__$/.test(input.ticketTypeId),
    'ticketTypeId'
  );

  ensure(
    typeof input.quantity === 'number' &&
    Number.isSafeInteger(input.quantity) &&
    input.quantity >= 1 &&
    input.quantity <= EVENT_LIMITS.maxTicketsPerOrder,
    'quantity'
  );

  ensure(
    input.currency === 'BDT' ||
    input.currency === 'USD',
    'currency'
  );

  ensure(
    typeof input.expectedUnitAmountMinor === 'number' &&
    Number.isSafeInteger(input.expectedUnitAmountMinor) &&
    input.expectedUnitAmountMinor > 0,
    'expectedUnitAmountMinor'
  );

  ensure(
    typeof input.promoCode === 'string' &&
    input.promoCode.length <= 64,
    'promoCode'
  );

  const promoCode =
    input.promoCode.trim().toUpperCase();

  ensure(
    /^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(promoCode),
    'promoCode'
  );

  return {
    eventSlug: input.eventSlug,
    ticketTypeId: input.ticketTypeId,
    quantity: input.quantity,
    currency: input.currency,
    expectedUnitAmountMinor:
      input.expectedUnitAmountMinor,
    promoCode,
  };
}
