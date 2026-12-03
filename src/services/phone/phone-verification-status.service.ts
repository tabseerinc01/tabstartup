import 'server-only';

import { evaluatePhoneVerificationAuthority } from './phone-verification-authority.service';
import { ACCOUNT_ACTIVATIONS_COLLECTION } from '@/lib/account-activation';
import { resolveStartupActivationStatus } from '@/services/account-activation-guard.service';

import { getFirebaseAdmin } from '@/firebase/admin';

import {
  ACCOUNT_IDENTITIES_COLLECTION,
} from '@/lib/account-identity';

import {
  normalizePhoneNumber,
} from '@/lib/phone-number';

import {
  requireEmailOtpAccount,
} from '@/services/email/email-otp-account.service';

import {
  assertEmailOtpLifecycleFence,
} from '@/services/email/email-otp-lifecycle-fence.service';

import {
  PHONE_VERIFICATIONS,
} from './phone-otp-schema';

import {
  isPhoneOtpProviderConfigured,
} from './phone-otp-provider.service';

export async function getPhoneVerificationStatus(
  idToken: string
) {
  const account = await requireEmailOtpAccount(idToken);

  const { adminAuth, adminDb } = getFirebaseAdmin();

  const authUser = await adminAuth.getUser(account.uid);

  const authCreationTime =
    Date.parse(authUser.metadata.creationTime);

  if (
    authUser.disabled ||
    authUser.uid !== account.uid ||
    authUser.email !== account.authEmail ||
    !Number.isSafeInteger(authCreationTime) ||
    authCreationTime <= 0 ||
    authCreationTime !==
      Date.parse(account.authAccountCreatedAt)
  ) {
    throw new Error('PHONE_OTP_ACCOUNT_CHANGED');
  }

  const enabled =
    process.env.PHONE_OTP_ENABLED === 'true' &&
    isPhoneOtpProviderConfigured() &&
    /^[0-9a-fA-F]{64}$/.test(
      process.env.PHONE_OTP_HMAC_SECRET || ''
    );

  const identityRef = adminDb
    .collection(ACCOUNT_IDENTITIES_COLLECTION)
    .doc(account.uid);

  const authorityRef = adminDb
    .collection(PHONE_VERIFICATIONS)
    .doc(account.uid);

  return adminDb.runTransaction(async transaction => {
    const [
      identitySnap,
      authoritySnap,
      activationSnap,
      startupSnap,
    ] = await transaction.getAll(
      identityRef,
      authorityRef,
      adminDb.collection(ACCOUNT_ACTIVATIONS_COLLECTION).doc(account.uid),
      adminDb.collection('users').doc(account.uid)
    );

    assertEmailOtpLifecycleFence(
      account.uid,
      account.lifecycleFence,
      identitySnap
    );

    const identity = identitySnap.data();
    const startup = startupSnap.data();

    if (
      !startup ||
      startup.uid !== account.uid ||
      (startup.status ?? 'active') !== 'active' ||
      !Array.isArray(startup.roles) ||
      !startup.roles.some(
        (role: unknown) =>
          role === 'founder' ||
          role === 'investor' ||
          role === 'mentor'
      )
    ) {
      throw new Error('PHONE_OTP_ACCOUNT_NOT_ELIGIBLE');
    }

    const activationStatus = resolveStartupActivationStatus(
      account.uid,
      identitySnap,
      activationSnap,
      startupSnap,
      {
        email: account.authEmail,
        authCreationTime,
      }
    );

    if (!identity?.phoneNumber) {
      if (
        authoritySnap.exists ||
        identity?.phoneVerified === true ||
        identity?.phoneVerifiedAt != null ||
        activationSnap.data()?.phoneVerifiedAt != null
      ) {
        throw new Error(
          'INVALID_PHONE_VERIFICATION_AUTHORITY'
        );
      }

      return {
        enabled: false,
        phoneNumberPresent: false,
        maskedPhoneNumber: null,
        phoneVerified: false,
        verifiedAt: null,
        status: 'not_provided',
      };
    }

    if (
      identity.uid !== account.uid ||
      identity.email !== account.authEmail
    ) {
      throw new Error('PHONE_OTP_ACCOUNT_CHANGED');
    }

    const phoneNumber =
      normalizePhoneNumber(identity.phoneNumber);

    const evaluation = evaluatePhoneVerificationAuthority(
      {
        uid: account.uid,
        email: account.authEmail,
        phoneNumber,
        authCreationTime,
      },
      identity,
      activationSnap.data(),
      authoritySnap.data()
    );

    const verified = evaluation.status === 'verified';

    return {
      enabled: enabled &&
        (
          activationStatus === 'activated' ||
          activationStatus === 'pending_phone_verification'
        ),
      phoneNumberPresent: true,
      maskedPhoneNumber:
        '+' + '*'.repeat(
          Math.max(0, phoneNumber.length - 5)
        ) + phoneNumber.slice(-4),

      phoneVerified: verified,

      verifiedAt: evaluation.verifiedAt,
      status: evaluation.status,
    };
  }, { readOnly: true });
}
