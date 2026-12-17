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


export function normalizeWhatsAppContact(input: unknown): string {
  if (typeof input !== 'string' || input.trim().length > 40) {
    throw new Error('INVALID_PHONE_NUMBER');
  }

  const raw = input.trim();
  const compact = raw.replace(/[ ()-]/g, '');

  return normalizePhoneNumber(
    /^01[0-9]{9}$/.test(compact)
      ? '+88' + compact
      : raw
  );
}

export function isValidWhatsAppContact(input: unknown): boolean {
  try {
    normalizeWhatsAppContact(input);
    return true;
  } catch {
    return false;
  }
}
