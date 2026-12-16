import type {
  EventPromoDiscount,
} from '@/lib/event-types';

export interface AdminEventPromo {
  promoCodeId: string;
  eventId: string;
  code: string;
  discount: EventPromoDiscount;
  ticketTypeIds: string[] | null;
  active: boolean;
  maxUses: number | null;
  reservedUses: number;
  consumedUses: number;
  reservedDiscountMinor: {
    BDT: number;
    USD: number;
  };
  consumedDiscountMinor: {
    BDT: number;
    USD: number;
  };
  startsAt: number | null;
  expiresAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface AdminEventPromoPayload {
  code: string;
  discount: EventPromoDiscount;
  ticketTypeIds: string[] | null;
  active: boolean;
  maxUses: number | null;
  startsAtMs: number | null;
  expiresAtMs: number | null;
}

export interface AdminPromoTicket {
  ticketType: {
    ticketTypeId: string;
    name: string;
    pricingType: 'free' | 'paid';
    status: string;
    price: {
      bdtAmountMinor: number;
      usdAmountMinor: number;
    };
  };
}

export function promoMoney(
  amountMinor: number,
  currency: 'BDT' | 'USD'
): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
  }).format(amountMinor / 100);
}

export function promoErrorLabel(
  error: unknown
): string {
  const code =
    error instanceof Error && 'code' in error
      ? String(error.code)
      : '';

  switch (code) {
    case 'PROMO_ALREADY_EXISTS':
      return 'This promo code already exists.';
    case 'PROMO_VERSION_CONFLICT':
      return 'This promo code has changed. Reload before editing.';
    case 'PROMO_LIMIT_BELOW_USAGE':
      return 'Usage limit cannot be lower than reserved and consumed tickets.';
    case 'INVALID_PROMO_TICKET':
      return 'Select valid paid ticket categories.';
    case 'PROMO_NOT_FOUND':
      return 'Promo code not found.';
    case 'INVALID_PROMO_INPUT':
      return error instanceof Error
        ? error.message
        : 'Invalid promo configuration.';
    default:
      return error instanceof Error
        ? error.message
        : 'Unable to complete the promo request.';
  }
}


export interface PromoFormValues {
  code: string;
  discountType: 'percentage' | 'fixed';
  percentage: string;
  bdtAmount: string;
  usdAmount: string;
  allTickets: boolean;
  ticketTypeIds: string[];
  active: boolean;
  maxUses: string;
  startsAt: string;
  expiresAt: string;
}

export function defaultPromoFormValues(): PromoFormValues {
  return {
    code: '',
    discountType: 'percentage',
    percentage: '',
    bdtAmount: '',
    usdAmount: '',
    allTickets: true,
    ticketTypeIds: [],
    active: true,
    maxUses: '',
    startsAt: '',
    expiresAt: '',
  };
}

function localPromoDate(value: number | null): string {
  if (value === null) return '';

  const date = new Date(value);

  return new Date(
    value - date.getTimezoneOffset() * 60000
  ).toISOString().slice(0, 16);
}

export function restorePromoForm(
  promo: AdminEventPromo
): PromoFormValues {
  return {
    code: promo.code,
    discountType: promo.discount.type,
    percentage:
      promo.discount.type === 'percentage'
        ? String(promo.discount.percentage)
        : '',
    bdtAmount:
      promo.discount.type === 'fixed'
        ? String(promo.discount.bdtAmountMinor / 100)
        : '',
    usdAmount:
      promo.discount.type === 'fixed'
        ? String(promo.discount.usdAmountMinor / 100)
        : '',
    allTickets: promo.ticketTypeIds === null,
    ticketTypeIds: [...(promo.ticketTypeIds ?? [])],
    active: promo.active,
    maxUses:
      promo.maxUses === null ? '' : String(promo.maxUses),
    startsAt: localPromoDate(promo.startsAt),
    expiresAt: localPromoDate(promo.expiresAt),
  };
}

function readPromoMoney(value: string): number {
  const text = value.trim();

  if (text === '') return 0;

  if (!/^\d+(\.\d{1,2})?$/.test(text)) {
    throw new Error('Enter a valid discount amount.');
  }

  const [whole, fraction = ''] = text.split('.');

  const minor =
    Number(whole) * 100 +
    Number(fraction.padEnd(2, '0'));

  if (!Number.isSafeInteger(minor) || minor < 0) {
    throw new Error('Invalid discount amount.');
  }

  return minor;
}

function readPromoDate(value: string): number | null {
  if (!value) return null;

  const timestamp = new Date(value).getTime();

  if (!Number.isSafeInteger(timestamp) || timestamp <= 0) {
    throw new Error('Invalid promo date.');
  }

  return timestamp;
}

export function buildPromoPayload(
  form: PromoFormValues
): AdminEventPromoPayload {
  const code = form.code.trim().toUpperCase();

  if (!/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(code)) {
    throw new Error(
      'Promo code must contain 3 to 32 valid characters.'
    );
  }

  let discount: EventPromoDiscount;

  if (form.discountType === 'percentage') {
    const percentage = Number(form.percentage);

    if (
      !Number.isInteger(percentage) ||
      percentage < 1 ||
      percentage > 100
    ) {
      throw new Error('Percentage must be between 1 and 100.');
    }

    discount = {
      type: 'percentage',
      percentage,
    };
  } else {
    const bdtAmountMinor = readPromoMoney(form.bdtAmount);
    const usdAmountMinor = readPromoMoney(form.usdAmount);

    if (bdtAmountMinor === 0 && usdAmountMinor === 0) {
      throw new Error('Enter a discount amount.');
    }

    discount = {
      type: 'fixed',
      bdtAmountMinor,
      usdAmountMinor,
    };
  }

  const maxUses = form.maxUses.trim() === ''
    ? null
    : Number(form.maxUses);

  if (
    maxUses !== null &&
    (!Number.isSafeInteger(maxUses) || maxUses < 1)
  ) {
    throw new Error('Enter a valid maximum ticket usage.');
  }

  const ticketTypeIds = form.allTickets
    ? null
    : [...new Set(form.ticketTypeIds)];

  if (ticketTypeIds !== null && ticketTypeIds.length === 0) {
    throw new Error('Select at least one paid ticket category.');
  }

  const startsAtMs = readPromoDate(form.startsAt);
  const expiresAtMs = readPromoDate(form.expiresAt);

  if (
    startsAtMs !== null &&
    expiresAtMs !== null &&
    startsAtMs >= expiresAtMs
  ) {
    throw new Error('Expiry must be after the start date.');
  }

  return {
    code,
    discount,
    ticketTypeIds,
    active: form.active,
    maxUses,
    startsAtMs,
    expiresAtMs,
  };
}
