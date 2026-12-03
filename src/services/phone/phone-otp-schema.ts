import 'server-only';

export const PHONE_OTP_CHALLENGES =
  'accountPhoneOtpChallenges';

export const PHONE_VERIFICATIONS =
  'accountPhoneVerifications';

export const PHONE_OTP_RATE_LIMITS =
  'accountPhoneOtpRateLimits';

export const PHONE_OTP_SCHEMA_VERSION = 1;

export const PHONE_OTP_POLICY = {
  codeLength: 6,
  expiryMs: 5 * 60 * 1000,
  resendCooldownMs: 60 * 1000,
  maxVerificationAttempts: 5,
  rateLimitWindowMs: 60 * 60 * 1000,
  maxSendsPerAccount: 5,
  maxSendsPerPhone: 5,
  maxSendsPerIp: 20,
} as const;

export interface PhoneOtpBinding {
  uid: string;
  email: string;
  phoneNumber: string;
  authCreationTime: number;
  lifecycleFence: string;
}

export type PhoneOtpChallengeStatus =
  | 'pending_delivery'
  | 'sent'
  | 'delivery_failed'
  | 'consumed'
  | 'locked'
  | 'expired'
  | 'revoked';
