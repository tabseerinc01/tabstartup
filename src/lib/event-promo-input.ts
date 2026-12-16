import 'server-only';

import type {
  EventPromoDiscount,
} from '@/lib/event-types';

import {
  isValidEventDocumentId,
} from '@/lib/event-validation';

export class EventPromoInputError extends Error {
  constructor(public readonly field: string) {
    super('INVALID_PROMO_INPUT');
    this.name = 'EventPromoInputError';
  }
}

function ensure(
  condition: unknown,
  field: string
): asserts condition {
  if (!condition) {
    throw new EventPromoInputError(field);
  }
}

export function normalizeEventPromoCode(
  value: unknown
): string {
  ensure(typeof value === 'string', 'code');

  const code = value.trim().toUpperCase();

  ensure(
    /^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(code),
    'code'
  );

  return code;
}

function readDate(
  value: unknown,
  field: string
): number | null {
  if (value === null) return null;

  ensure(
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= 253402300799999,
    field
  );

  return value;
}

export function validateEventPromoInput(
  value: unknown
) {
  ensure(
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value),
    'promo'
  );

  const input = value as Record<string, unknown>;

  const allowed = [
    'code',
    'discount',
    'ticketTypeIds',
    'active',
    'maxUses',
    'startsAtMs',
    'expiresAtMs',
  ];

  ensure(
    Object.keys(input).every(
      key => allowed.includes(key)
    ),
    'promo'
  );

  const code = normalizeEventPromoCode(input.code);

  ensure(
    input.discount !== null &&
    typeof input.discount === 'object' &&
    !Array.isArray(input.discount),
    'discount'
  );

  const raw = input.discount as Record<string, unknown>;

  let discount: EventPromoDiscount;

  if (raw.type === 'percentage') {
    ensure(
      Object.keys(raw).every(
        key => ['type', 'percentage'].includes(key)
      ) &&
      typeof raw.percentage === 'number' &&
      Number.isInteger(raw.percentage) &&
      raw.percentage >= 1 &&
      raw.percentage <= 100,
      'discount.percentage'
    );

    discount = {
      type: 'percentage',
      percentage: raw.percentage,
    };
  } else {
    ensure(
      raw.type === 'fixed' &&
      Object.keys(raw).every(
        key => [
          'type',
          'bdtAmountMinor',
          'usdAmountMinor',
        ].includes(key)
      ),
      'discount.type'
    );

    const bdt = raw.bdtAmountMinor;
    const usd = raw.usdAmountMinor;

    ensure(
      typeof bdt === 'number' &&
      Number.isSafeInteger(bdt) &&
      bdt >= 0 &&
      typeof usd === 'number' &&
      Number.isSafeInteger(usd) &&
      usd >= 0 &&
      (bdt > 0 || usd > 0),
      'discount.amount'
    );

    discount = {
      type: 'fixed',
      bdtAmountMinor: bdt,
      usdAmountMinor: usd,
    };
  }

  const ids = input.ticketTypeIds;

  ensure(
    ids === null ||
    (
      Array.isArray(ids) &&
      ids.length >= 1 &&
      ids.length <= 50 &&
      ids.every(
        id =>
          typeof id === 'string' &&
          isValidEventDocumentId(id) &&
          !/^__.*__$/.test(id)
      ) &&
      new Set(ids).size === ids.length
    ),
    'ticketTypeIds'
  );

  const maxUses = input.maxUses;

  ensure(
    maxUses === null ||
    (
      typeof maxUses === 'number' &&
      Number.isSafeInteger(maxUses) &&
      maxUses >= 1
    ),
    'maxUses'
  );

  ensure(
    typeof input.active === 'boolean',
    'active'
  );

  const startsAtMs = readDate(
    input.startsAtMs,
    'startsAtMs'
  );

  const expiresAtMs = readDate(
    input.expiresAtMs,
    'expiresAtMs'
  );

  ensure(
    startsAtMs === null ||
    expiresAtMs === null ||
    startsAtMs < expiresAtMs,
    'expiresAtMs'
  );

  return {
    code,
    discount,
    ticketTypeIds: ids as string[] | null,
    active: input.active,
    maxUses,
    startsAtMs,
    expiresAtMs,
  };
}
