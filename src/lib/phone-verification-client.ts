import type { User } from 'firebase/auth';

export interface PhoneVerificationStatus {
  enabled: boolean;
  phoneNumberPresent: boolean;
  maskedPhoneNumber: string | null;
  phoneVerified: boolean;
  verifiedAt: number | null;
  status:
    | 'not_provided'
    | 'unverified'
    | 'verified'
    | 'needs_review';
}

export interface PhoneOtpChallenge {
  challengeId: string;
  expiresAt: number;
  resendAfterSeconds: number;
}

export class PhoneVerificationError extends Error {
  constructor(public readonly status: string) {
    super(status);
    this.name = 'PhoneVerificationError';
  }
}

async function request(
  user: User,
  endpoint: 'status' | 'send' | 'verify',
  body?: Record<string, string>,
  signal?: AbortSignal
): Promise<Record<string, unknown>> {
  const token = await user.getIdToken(true);

  const response = await fetch(
    '/api/auth/phone-verification/' + endpoint,
    {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        ...(body !== undefined
          ? { 'Content-Type': 'application/json' }
          : {}),
      },
      body: body === undefined
        ? undefined
        : JSON.stringify(body),
      cache: 'no-store',
      signal,
    }
  );

  const data = await response.json();

  if (
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data)
  ) {
    throw new PhoneVerificationError(
      'invalid_response'
    );
  }

  if (!response.ok || data.success !== true) {
    throw new PhoneVerificationError(
      typeof data.status === 'string'
        ? data.status
        : 'temporarily_unavailable'
    );
  }

  return data;
}

export async function fetchPhoneVerificationStatus(
  user: User,
  signal?: AbortSignal
): Promise<PhoneVerificationStatus> {
  const data = await request(
    user,
    'status',
    undefined,
    signal
  );

  if (
    typeof data.enabled !== 'boolean' ||
    typeof data.phoneNumberPresent !== 'boolean' ||
    typeof data.phoneVerified !== 'boolean' ||
    ![
      'not_provided',
      'unverified',
      'verified',
      'needs_review',
    ].includes(String(data.status)) ||
    (
      data.phoneNumberPresent
        ? typeof data.maskedPhoneNumber !== 'string' ||
          !/^\+\**[0-9]{4}$/.test(data.maskedPhoneNumber)
        : data.maskedPhoneNumber !== null
    ) ||
    data.phoneVerified !== (data.status === 'verified') ||
    data.phoneNumberPresent !==
      (data.status !== 'not_provided') ||
    (
      data.phoneVerified
        ? typeof data.verifiedAt !== 'number' ||
          !Number.isSafeInteger(data.verifiedAt) ||
          data.verifiedAt <= 0
        : data.verifiedAt !== null
    )
  ) {
    throw new PhoneVerificationError(
      'invalid_response'
    );
  }

  return {
    enabled: data.enabled,
    phoneNumberPresent: data.phoneNumberPresent,
    maskedPhoneNumber:
      data.maskedPhoneNumber as string | null,
    phoneVerified: data.phoneVerified,
    verifiedAt: data.verifiedAt as number | null,
    status: data.status as PhoneVerificationStatus['status'],
  };
}

export async function sendPhoneVerificationOtp(
  user: User,
  signal?: AbortSignal
): Promise<PhoneOtpChallenge | null> {
  const data = await request(
    user,
    'send',
    {},
    signal
  );

  if (data.status === 'already_verified') {
    return null;
  }

  if (
    data.status !== 'sent' ||
    typeof data.challengeId !== 'string' ||
    !/^[0-9a-f]{64}$/.test(data.challengeId) ||
    typeof data.expiresAt !== 'number' ||
    !Number.isSafeInteger(data.expiresAt) ||
    data.expiresAt <= 0 ||
    typeof data.resendAfterSeconds !== 'number' ||
    !Number.isSafeInteger(data.resendAfterSeconds) ||
    data.resendAfterSeconds <= 0 ||
    data.resendAfterSeconds > 300
  ) {
    throw new PhoneVerificationError(
      'invalid_response'
    );
  }

  return {
    challengeId: data.challengeId,
    expiresAt: data.expiresAt,
    resendAfterSeconds: data.resendAfterSeconds,
  };
}

export async function verifyPhoneVerificationOtp(
  user: User,
  challengeId: string,
  code: string,
  signal?: AbortSignal
): Promise<void> {
  if (
    !/^[0-9a-f]{64}$/.test(challengeId) ||
    !/^[0-9]{6}$/.test(code)
  ) {
    throw new PhoneVerificationError(
      'invalid_request'
    );
  }

  const data = await request(
    user,
    'verify',
    { challengeId, code },
    signal
  );

  if (
    data.status !== 'verified' &&
    data.status !== 'already_verified'
  ) {
    throw new PhoneVerificationError(
      'invalid_response'
    );
  }
}
