import 'server-only';

import {
  Timestamp,
  type Firestore,
  type Transaction,
} from 'firebase-admin/firestore';

import { isIP } from 'node:net';

import {
  PHONE_OTP_RATE_LIMITS,
  PHONE_OTP_SCHEMA_VERSION,
  PHONE_OTP_POLICY,
  type PhoneOtpBinding,
} from './phone-otp-schema';

import {
  hashPhoneOtpRateLimitKey,
} from './phone-otp-crypto.service';

export async function preparePhoneOtpRateLimit(
  transaction: Transaction,
  db: Firestore,
  binding: PhoneOtpBinding,
  ip: string,
  action: 'send' | 'verify',
  nowMs: number
) {
  if (
    !isIP(ip) ||
    !Number.isSafeInteger(nowMs) ||
    nowMs <= 0 ||
    (action !== 'send' && action !== 'verify')
  ) {
    throw new Error('INVALID_PHONE_OTP_RATE_INPUT');
  }

  const scopes = [
    {
      scope: 'account' as const,
      value: binding.uid,
      limit: action === 'send'
        ? PHONE_OTP_POLICY.maxSendsPerAccount
        : 25,
    },
    {
      scope: 'phone' as const,
      value: binding.phoneNumber,
      limit: action === 'send'
        ? PHONE_OTP_POLICY.maxSendsPerPhone
        : 25,
    },
    {
      scope: 'ip' as const,
      value: ip,
      limit: action === 'send'
        ? PHONE_OTP_POLICY.maxSendsPerIp
        : 100,
    },
  ];

  const entries = scopes.map(entry => ({
    ...entry,
    ref: db.collection(PHONE_OTP_RATE_LIMITS).doc(
      hashPhoneOtpRateLimitKey(
        entry.scope,
        JSON.stringify([action, entry.value])
      )
    ),
  }));

  const snapshots = await transaction.getAll(
    ...entries.map(entry => entry.ref)
  );

  let retryAfterSeconds = 0;

  const updates = entries.map((entry, index) => {
    const snapshot = snapshots[index];

    if (
      !snapshot ||
      snapshot.ref.path !== entry.ref.path
    ) {
      throw new Error('INVALID_PHONE_OTP_RATE_STATE');
    }

    let count = 0;
    let expiresAt =
      nowMs + PHONE_OTP_POLICY.rateLimitWindowMs;

    if (snapshot.exists) {
      const data = snapshot.data();

      if (
        !data ||
        data.schemaVersion !== PHONE_OTP_SCHEMA_VERSION ||
        !Number.isSafeInteger(data.count) ||
        data.count < 1 ||
        !(data.expiresAt instanceof Timestamp) ||
        !(data.updatedAt instanceof Timestamp) ||
        data.updatedAt.toMillis() <= 0 ||
        data.updatedAt.toMillis() > nowMs ||
        data.expiresAt.toMillis() <=
          data.updatedAt.toMillis() ||
        data.expiresAt.toMillis() -
          data.updatedAt.toMillis() >
          PHONE_OTP_POLICY.rateLimitWindowMs
      ) {
        throw new Error('INVALID_PHONE_OTP_RATE_STATE');
      }

      if (data.expiresAt.toMillis() > nowMs) {
        count = data.count;
        expiresAt = data.expiresAt.toMillis();
      }
    }

    if (count >= entry.limit) {
      retryAfterSeconds = Math.max(
        retryAfterSeconds,
        Math.ceil((expiresAt - nowMs) / 1000)
      );
    }

    return {
      ref: entry.ref,
      data: {
        schemaVersion: PHONE_OTP_SCHEMA_VERSION,
        count: count + 1,
        expiresAt: Timestamp.fromMillis(expiresAt),
        updatedAt: Timestamp.fromMillis(nowMs),
      },
    };
  });

  return {
    allowed: retryAfterSeconds === 0,
    retryAfterSeconds,

    apply() {
      if (retryAfterSeconds > 0) {
        throw new Error('PHONE_OTP_RATE_LIMITED');
      }

      for (const update of updates) {
        transaction.set(update.ref, update.data);
      }
    },
  };
}
