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
  hashPhoneOtp,
  verifyPhoneOtpHash,
} from './phone-otp-crypto.service';

import {
  requirePhoneOtpAccount,
  assertPhoneOtpAccount,
} from './phone-otp-account.service';

import {
  preparePhoneOtpRateLimit,
} from './phone-otp-rate-limit.service';

import {
  readTransactionalEmailVerification,
} from '@/services/email/email-verification-transaction.service';

export async function verifyPhoneOtp(
  idToken: string,
  challengeId: string,
  code: string,
  ip: string
) {
  if (
    typeof challengeId !== 'string' ||
    !/^[0-9a-f]{64}$/.test(challengeId) ||
    typeof code !== 'string' ||
    !/^[0-9]{6}$/.test(code)
  ) {
    throw new Error('INVALID_PHONE_OTP_INPUT');
  }

  const binding = await requirePhoneOtpAccount(idToken);

  const { adminAuth, adminDb } = getFirebaseAdmin();

  const challengeRef = adminDb
    .collection(PHONE_OTP_CHALLENGES)
    .doc(binding.uid);

  const authorityRef = adminDb
    .collection(PHONE_VERIFICATIONS)
    .doc(binding.uid);

  return adminDb.runTransaction(async transaction => {
    const authUser = await adminAuth.getUser(binding.uid);

    if (
      authUser.disabled ||
      authUser.uid !== binding.uid ||
      authUser.email !== binding.email ||
      Date.parse(authUser.metadata.creationTime) !==
        binding.authCreationTime
    ) {
      throw new Error('PHONE_OTP_ACCOUNT_CHANGED');
    }

    const account = await assertPhoneOtpAccount(
      transaction,
      adminDb,
      binding
    );

    const [challengeSnap, authoritySnap] =
      await transaction.getAll(
        challengeRef,
        authorityRef
      );

    const emailVerification =
      await readTransactionalEmailVerification({
        transaction,
        db: adminDb,
        uid: binding.uid,
        authUser,
        accountActive: true,
        requiresCustomEmailVerification: true,
      });

    if (!emailVerification.emailVerified) {
      throw new Error('EMAIL_VERIFICATION_REQUIRED');
    }

    const nowMs = Date.now();
    const now = Timestamp.fromMillis(nowMs);

    const rateLimit = await preparePhoneOtpRateLimit(
      transaction,
      adminDb,
      binding,
      ip,
      'verify',
      nowMs
    );

    if (!rateLimit.allowed) {
      return {
        status: 'rate_limited' as const,
        retryAfterSeconds: rateLimit.retryAfterSeconds,
      };
    }

    const identity = account.identitySnap.data()!;
    const activation = account.activationSnap.data()!;
    const authority = authoritySnap.data();

    rateLimit.apply();

    const evaluation = evaluatePhoneVerificationAuthority(
      binding,
      identity,
      activation,
      authority,
      nowMs
    );

    if (evaluation.status === 'needs_review') {
      throw new Error('INVALID_PHONE_VERIFICATION_AUTHORITY');
    }

    if (evaluation.status === 'verified') {
      return { status: 'already_verified' as const };
    }

    const challenge = challengeSnap.data();

    if (!challenge || challenge.challengeId !== challengeId) {
      return { status: 'no_active_challenge' as const };
    }

    if (
      challenge.schemaVersion !== PHONE_OTP_SCHEMA_VERSION ||
      challenge.uid !== binding.uid ||
      challenge.email !== binding.email ||
      challenge.phoneNumber !== binding.phoneNumber ||
      challenge.authCreationTime !== binding.authCreationTime ||
      challenge.lifecycleFence !== binding.lifecycleFence
    ) {
      return { status: 'challenge_changed' as const };
    }

    if (
      !(challenge.createdAt instanceof Timestamp) ||
      !(challenge.updatedAt instanceof Timestamp) ||
      !(challenge.expiresAt instanceof Timestamp) ||
      challenge.createdAt.toMillis() <= 0 ||
      challenge.createdAt.toMillis() > nowMs ||
      challenge.updatedAt.toMillis() <
        challenge.createdAt.toMillis() ||
      challenge.updatedAt.toMillis() > nowMs ||
      challenge.expiresAt.toMillis() -
        challenge.createdAt.toMillis() !==
        PHONE_OTP_POLICY.expiryMs ||
      !Number.isSafeInteger(challenge.attempts) ||
      challenge.attempts < 0 ||
      challenge.attempts >
        PHONE_OTP_POLICY.maxVerificationAttempts ||
      typeof challenge.codeHash !== 'string' ||
      !/^[0-9a-f]{64}$/.test(challenge.codeHash)
    ) {
      throw new Error('INVALID_PHONE_OTP_CHALLENGE');
    }

    if (
      challenge.status === 'locked' ||
      challenge.attempts >=
        PHONE_OTP_POLICY.maxVerificationAttempts
    ) {
      return { status: 'locked' as const };
    }

    if (challenge.status !== 'sent') {
      return {
        status: challenge.status === 'pending_delivery'
          ? 'delivery_pending' as const
          : 'no_active_challenge' as const,
      };
    }

    if (
      !(challenge.sentAt instanceof Timestamp) ||
      challenge.sentAt.toMillis() <
        challenge.createdAt.toMillis() ||
      challenge.sentAt.toMillis() >
        challenge.updatedAt.toMillis() ||
      challenge.sentAt.toMillis() >=
        challenge.expiresAt.toMillis() ||
      challenge.consumedAt !== null
    ) {
      throw new Error('INVALID_PHONE_OTP_CHALLENGE');
    }

    if (nowMs >= challenge.expiresAt.toMillis()) {
      transaction.update(challengeRef, {
        status: 'expired',
        updatedAt: now,
      });

      return { status: 'expired' as const };
    }

    const valid = verifyPhoneOtpHash(
      challenge.codeHash,
      hashPhoneOtp(binding, challengeId, code)
    );

    if (!valid) {
      const attempts = challenge.attempts + 1;

      const remaining =
        PHONE_OTP_POLICY.maxVerificationAttempts - attempts;

      transaction.update(challengeRef, {
        attempts,
        status: remaining === 0 ? 'locked' : 'sent',
        updatedAt: now,
      });

      return {
        status: remaining === 0
          ? 'locked' as const
          : 'invalid_code' as const,
        attemptsRemaining: remaining,
      };
    }

    transaction.set(authorityRef, {
      schemaVersion: PHONE_OTP_SCHEMA_VERSION,
      uid: binding.uid,
      email: binding.email,
      phoneNumber: binding.phoneNumber,
      authCreationTime: binding.authCreationTime,
      challengeId,
      status: 'verified',
      verifiedAt: now,
      revokedAt: null,
      updatedAt: now,
    });

    transaction.update(account.identitySnap.ref, {
      phoneVerified: true,
      phoneVerifiedAt: now,
      updatedAt: now,
    });

    transaction.update(account.activationSnap.ref, {
      status: 'activated',
      phoneVerifiedAt: now,
      activatedAt:
        account.activationStatus === 'activated'
          ? activation.activatedAt
          : now,
      updatedAt: now,
    });

    transaction.update(challengeRef, {
      status: 'consumed',
      consumedAt: now,
      codeHash: null,
      updatedAt: now,
    });

    return { status: 'verified' as const };
  });
}
