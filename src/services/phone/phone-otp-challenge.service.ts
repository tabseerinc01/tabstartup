import 'server-only';
import { evaluatePhoneVerificationAuthority } from './phone-verification-authority.service';

import { Timestamp } from 'firebase-admin/firestore';

import { getFirebaseAdmin } from '@/firebase/admin';

import {
  PHONE_OTP_CHALLENGES,
  PHONE_VERIFICATIONS,
  PHONE_OTP_SCHEMA_VERSION,
  PHONE_OTP_POLICY,
} from './phone-otp-schema';

import {
  generatePhoneOtp,
  generatePhoneOtpChallengeId,
  hashPhoneOtp,
} from './phone-otp-crypto.service';

import {
  requirePhoneOtpAccount,
  assertPhoneOtpAccount,
} from './phone-otp-account.service';

import {
  preparePhoneOtpRateLimit,
} from './phone-otp-rate-limit.service';

import {
  getPhoneOtpProvider,
} from './phone-otp-provider.service';

export async function requestPhoneOtp(
  idToken: string,
  ip: string
) {
  const binding = await requirePhoneOtpAccount(idToken);

  const provider = getPhoneOtpProvider();

  const { adminDb } = getFirebaseAdmin();

  const challengeId = generatePhoneOtpChallengeId();
  const code = generatePhoneOtp();

  const codeHash = hashPhoneOtp(
    binding,
    challengeId,
    code
  );

  const ref = adminDb
    .collection(PHONE_OTP_CHALLENGES)
    .doc(binding.uid);

  const reservation = await adminDb.runTransaction(
    async transaction => {
      const account = await assertPhoneOtpAccount(
        transaction,
        adminDb,
        binding
      );

      const [previousSnap, authoritySnap] =
          await transaction.getAll(
            ref,
            adminDb.collection(PHONE_VERIFICATIONS).doc(binding.uid)
          );
      const previous = previousSnap.data();

      const nowMs = Date.now();

      const evaluation = evaluatePhoneVerificationAuthority(
          binding,
          account.identitySnap.data()!,
          account.activationSnap.data(),
          authoritySnap.data(),
          nowMs
        );

        if (evaluation.status === 'needs_review') {
          throw new Error('INVALID_PHONE_VERIFICATION_AUTHORITY');
        }

        if (evaluation.status === 'verified') {
          throw new Error('PHONE_ALREADY_VERIFIED');
        }

      if (previousSnap.exists) {
        if (
          !previous ||
          previous.uid !== binding.uid ||
          previous.schemaVersion !==
            PHONE_OTP_SCHEMA_VERSION ||
          !(previous.createdAt instanceof Timestamp) ||
          previous.createdAt.toMillis() <= 0 ||
          previous.createdAt.toMillis() > nowMs
        ) {
          throw new Error('INVALID_PHONE_OTP_CHALLENGE');
        }

        if (
          nowMs - previous.createdAt.toMillis() <
          PHONE_OTP_POLICY.resendCooldownMs
        ) {
          throw new Error('PHONE_OTP_RESEND_COOLDOWN');
        }
      }

      const rateLimit = await preparePhoneOtpRateLimit(
        transaction,
        adminDb,
        binding,
        ip,
        'send',
        nowMs
      );

      if (!rateLimit.allowed) {
        throw new Error('PHONE_OTP_RATE_LIMITED');
      }

      const expiresAt =
        nowMs + PHONE_OTP_POLICY.expiryMs;

      rateLimit.apply();

      transaction.set(ref, {
        ...binding,
        schemaVersion: PHONE_OTP_SCHEMA_VERSION,
        challengeId,
        codeHash,
        status: 'pending_delivery',
        attempts: 0,
        provider: provider.name,
        providerMessageId: null,
        createdAt: Timestamp.fromMillis(nowMs),
        updatedAt: Timestamp.fromMillis(nowMs),
        expiresAt: Timestamp.fromMillis(expiresAt),
        sentAt: null,
        consumedAt: null,
      });

      return { expiresAt };
    }
  );

  async function updateDeliveryState(
    status: 'sent' | 'delivery_failed',
    providerMessageId: string | null
  ) {
    await adminDb.runTransaction(async transaction => {
      if (status === 'sent') {
        await assertPhoneOtpAccount(
          transaction,
          adminDb,
          binding
        );
      }

      const snapshot = await transaction.get(ref);
      const data = snapshot.data();

      if (
        !data ||
        data.challengeId !== challengeId ||
        data.status !== 'pending_delivery'
      ) {
        throw new Error('PHONE_OTP_CHALLENGE_CHANGED');
      }

      const nowMs = Date.now();

      if (
        status === 'sent' &&
        nowMs >= reservation.expiresAt
      ) {
        throw new Error('PHONE_OTP_EXPIRED');
      }

      transaction.update(ref, {
        status,
        providerMessageId,
        updatedAt: Timestamp.fromMillis(nowMs),
        sentAt: status === 'sent'
          ? Timestamp.fromMillis(nowMs)
          : null,
      });
    });
  }

  try {
    const current = await requirePhoneOtpAccount(idToken);

    if (
      current.uid !== binding.uid ||
      current.email !== binding.email ||
      current.phoneNumber !== binding.phoneNumber ||
      current.authCreationTime !== binding.authCreationTime ||
      current.lifecycleFence !== binding.lifecycleFence
    ) {
      throw new Error('PHONE_OTP_ACCOUNT_CHANGED');
    }

    const delivery = await provider.sendOtp({
      phoneNumber: binding.phoneNumber,
      code,
      challengeId,
    });

    if (
      typeof delivery.providerMessageId !== 'string' ||
      !delivery.providerMessageId.trim() ||
      delivery.providerMessageId.length > 256
    ) {
      throw new Error('INVALID_PHONE_OTP_DELIVERY');
    }

    await updateDeliveryState(
      'sent',
      delivery.providerMessageId
    );

  } catch {
    await updateDeliveryState(
      'delivery_failed',
      null
    ).catch(() => {});

    throw new Error('PHONE_OTP_DELIVERY_FAILED');
  }

  return {
    challengeId,
    expiresAt: reservation.expiresAt,
    resendAfterSeconds:
      PHONE_OTP_POLICY.resendCooldownMs / 1000,
  };
}
