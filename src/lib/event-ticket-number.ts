export const EVENT_TICKET_PREFIX_PATTERN =
  /^[A-Z]{2}$/;

export const SHORT_EVENT_TICKET_NUMBER_PATTERN =
  /^[A-Z]{2}-[0-9]{4}-[0-9]{4}$/;

export const LEGACY_EVENT_TICKET_NUMBER_PATTERN =
  /^TS-[A-F0-9]{64}$/;

export function isValidEventTicketPrefix(
  value: unknown
): value is string {
  return (
    typeof value === 'string' &&
    value.length === 2 &&
    EVENT_TICKET_PREFIX_PATTERN.test(value)
  );
}

export function isValidEventTicketNumber(
  value: unknown
): value is string {
  return (
    typeof value === 'string' &&
    (
      (
        value.length === 12 &&
        SHORT_EVENT_TICKET_NUMBER_PATTERN.test(value)
      ) ||
      (
        value.length === 67 &&
        LEGACY_EVENT_TICKET_NUMBER_PATTERN.test(value)
      )
    )
  );
}

export function isEventTicketNumberCompatible(
  ticketId: string,
  ticketNumber: unknown
): boolean {
  if (
    !/^ticket_[a-f0-9]{64}$/.test(ticketId) ||
    ticketId.length !== 71 ||
    !isValidEventTicketNumber(ticketNumber)
  ) {
    return false;
  }

  if (ticketNumber.length === 67) {
    return ticketNumber ===
      'TS-' + ticketId.slice(7).toUpperCase();
  }

  return true;
}

export function formatShortEventTicketNumber(
  prefix: string,
  serial: number
): string {
  if (
    !isValidEventTicketPrefix(prefix) ||
    !Number.isSafeInteger(serial) ||
    serial < 1 ||
    serial > 99999999
  ) {
    throw new Error('INVALID_EVENT_TICKET_NUMBER');
  }

  const digits = String(serial).padStart(8, '0');

  return prefix + '-' +
    digits.slice(0, 4) + '-' +
    digits.slice(4);
}
