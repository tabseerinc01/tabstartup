import 'server-only';

import {
  randomInt,
  randomBytes,
  createHmac,
  timingSafeEqual,
} from 'node:crypto';

import type {
  PhoneOtpBinding,
} from './phone-otp-schema';

function getSecret(): Buffer {
  const secret = process.env.PHONE_OTP_HMAC_SECRET;

  if (
    !secret ||
    !/^[0-9a-fA-F]{64}$/.test(secret)
  ) {
    throw new Error('PHONE_OTP_SECRET_NOT_CONFIGURED');
  }

  return Buffer.from(secret, 'hex');
}

export function generatePhoneOtp(): string {
  return randomInt(0, 1000000)
    .toString()
    .padStart(6, '0');
}

export function generatePhoneOtpChallengeId(): string {
  return randomBytes(32).toString('hex');
}

export function hashPhoneOtp(
  binding: PhoneOtpBinding,
  challengeId: string,
  code: string
): string {
  if (
    !/^[0-9a-f]{64}$/.test(challengeId) ||
    !/^[0-9]{6}$/.test(code)
  ) {
    throw new Error('INVALID_PHONE_OTP_INPUT');
  }

  return createHmac('sha256', getSecret())
    .update(JSON.stringify([
      'tabstartup-phone-otp-v1',
      binding.uid,
      binding.email,
      binding.phoneNumber,
      binding.authCreationTime,
      binding.lifecycleFence,
      challengeId,
      code,
    ]))
    .digest('hex');
}

export function verifyPhoneOtpHash(
  expected: string,
  actual: string
): boolean {
  if (
    !/^[0-9a-f]{64}$/.test(expected) ||
    !/^[0-9a-f]{64}$/.test(actual)
  ) {
    return false;
  }

  return timingSafeEqual(
    Buffer.from(expected, 'hex'),
    Buffer.from(actual, 'hex')
  );
}

export function hashPhoneOtpRateLimitKey(
  scope: 'account' | 'phone' | 'ip',
  value: string
): string {
  return createHmac('sha256', getSecret())
    .update(JSON.stringify([
      'tabstartup-phone-otp-rate-limit-v1',
      scope,
      value,
    ]))
    .digest('hex');
}
