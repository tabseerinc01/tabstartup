import 'server-only';

import { createHash } from 'node:crypto';

import type {
  EventOrder,
} from '@/lib/event-types';

import {
  calculateTicketTotalMinor,
} from '@/lib/event-validation';

export function isValidEventOrderFinancials(
  order: EventOrder
): boolean {
  if (
    !Array.isArray(order.items) ||
    order.items.length !== 1
  ) {
    return false;
  }

  const item = order.items[0];

  if (
    !item ||
    !Number.isSafeInteger(item.quantity) ||
    item.quantity < 1 ||
    item.quantity > 20 ||
    !Number.isSafeInteger(item.unitAmountMinor) ||
    item.unitAmountMinor < 0 ||
    !Number.isSafeInteger(item.totalAmountMinor) ||
    item.totalAmountMinor < 0 ||
    !Number.isSafeInteger(order.totalAmountMinor) ||
    order.totalAmountMinor !== item.totalAmountMinor
  ) {
    return false;
  }

  let originalTotal: number;

  try {
    originalTotal = calculateTicketTotalMinor(
      item.unitAmountMinor,
      item.quantity
    );
  } catch {
    return false;
  }

  const promo = order.promoDiscount;

  if (promo === undefined) {
    return (
      originalTotal === order.totalAmountMinor &&
      order.paymentRequired === (originalTotal > 0)
    );
  }

  if (
    !promo ||
    typeof promo !== 'object' ||
    typeof promo.code !== 'string' ||
    !/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(promo.code) ||
    typeof promo.promoCodeId !== 'string' ||
    !/^[a-f0-9]{64}$/.test(promo.promoCodeId) ||
    (
      promo.currency !== 'BDT' &&
      promo.currency !== 'USD'
    ) ||
    item.unitAmountMinor <= 0 ||
    promo.originalUnitAmountMinor !==
      item.unitAmountMinor ||
    promo.originalTotalAmountMinor !==
      originalTotal ||
    !Number.isSafeInteger(promo.discountAmountMinor) ||
    promo.discountAmountMinor <= 0 ||
    promo.discountAmountMinor > originalTotal ||
    promo.discountAmountMinor % item.quantity !== 0 ||
    !Number.isSafeInteger(promo.payableAmountMinor) ||
    promo.payableAmountMinor < 0 ||
    promo.payableAmountMinor !==
      originalTotal - promo.discountAmountMinor ||
    promo.payableAmountMinor !== order.totalAmountMinor
  ) {
    return false;
  }

  const expectedPromoId = createHash('sha256')
    .update(JSON.stringify([order.eventId, promo.code]))
    .digest('hex');

  if (promo.promoCodeId !== expectedPromoId) {
    return false;
  }

  if (promo.payableAmountMinor === 0) {
    return (
      order.paymentRequired === false &&
      order.currency === null &&
      order.provider === null &&
      order.verificationMode === null &&
      order.paymentOrderId === null
    );
  }

  return (
    order.paymentRequired === true &&
    order.currency === promo.currency
  );
}
