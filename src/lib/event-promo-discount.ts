import 'server-only';

import type {
  EventPromoDiscount,
} from '@/lib/event-types';

export function calculateEventPromoDiscount(
  discount: EventPromoDiscount,
  currency: 'BDT' | 'USD',
  unitAmountMinor: number,
  quantity: number
) {
  if (
    (currency !== 'BDT' && currency !== 'USD') ||
    !Number.isSafeInteger(unitAmountMinor) ||
    unitAmountMinor <= 0 ||
    !Number.isSafeInteger(quantity) ||
    quantity < 1 ||
    quantity > 20
  ) {
    throw new Error('INVALID_PROMO_AMOUNT');
  }

  const originalTotalAmountMinor =
    unitAmountMinor * quantity;

  if (!Number.isSafeInteger(originalTotalAmountMinor)) {
    throw new Error('INVALID_PROMO_AMOUNT');
  }

  let unitDiscountMinor: number;

  if (discount.type === 'percentage') {
    if (
      !Number.isInteger(discount.percentage) ||
      discount.percentage < 1 ||
      discount.percentage > 100
    ) {
      throw new Error('INVALID_PROMO_PERCENTAGE');
    }

    unitDiscountMinor = Number(
      BigInt(unitAmountMinor) *
      BigInt(discount.percentage) / BigInt(100)
    );
  } else if (discount.type === 'fixed') {
    const amount = currency === 'BDT'
      ? discount.bdtAmountMinor
      : discount.usdAmountMinor;

    if (
      !Number.isSafeInteger(amount) ||
      amount <= 0
    ) {
      throw new Error('INVALID_PROMO_AMOUNT');
    }

    unitDiscountMinor = Math.min(
      amount,
      unitAmountMinor
    );
  } else {
    throw new Error('INVALID_PROMO_TYPE');
  }

  const discountAmountMinor =
    unitDiscountMinor * quantity;

  if (discountAmountMinor <= 0) {
    throw new Error('INVALID_PROMO_AMOUNT');
  }

  return {
    currency,
    originalUnitAmountMinor: unitAmountMinor,
    originalTotalAmountMinor,
    unitDiscountMinor,
    discountAmountMinor,
    payableAmountMinor:
      originalTotalAmountMinor - discountAmountMinor,
  };
}
