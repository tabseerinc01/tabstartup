import { parsePhoneNumberFromString } from 'libphonenumber-js/max';

export function normalizePhoneNumber(input: unknown): string {
  if (typeof input !== 'string') {
    throw new Error('INVALID_PHONE_NUMBER');
  }

  const value = input.trim();

  if (
    value.length > 40 ||
    !/^\+[0-9 ()-]+$/.test(value)
  ) {
    throw new Error('INVALID_PHONE_NUMBER');
  }

  const phone = parsePhoneNumberFromString(value, {
    extract: false,
  });

  if (!phone || !phone.isValid() || phone.ext) {
    throw new Error('INVALID_PHONE_NUMBER');
  }

  return phone.number;
}

export function isValidPhoneNumber(input: unknown): boolean {
  try {
    normalizePhoneNumber(input);
    return true;
  } catch {
    return false;
  }
}
