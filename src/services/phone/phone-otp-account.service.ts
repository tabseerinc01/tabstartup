import 'server-only';

import type {
  Firestore,
  Transaction,
} from 'firebase-admin/firestore';

import { getFirebaseAdmin } from '@/firebase/admin';

import {
  ACCOUNT_IDENTITIES_COLLECTION,
} from '@/lib/account-identity';

import {
  ACCOUNT_ACTIVATIONS_COLLECTION,
} from '@/lib/account-activation';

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
  resolveStartupActivationStatus,
} from '@/services/account-activation-guard.service';

import {
  assertPhoneOtpOperational,
} from './phone-otp-provider.service';

import type {
  PhoneOtpBinding,
} from './phone-otp-schema';

export async function assertPhoneOtpAccount(
  transaction: Transaction,
  db: Firestore,
  binding: PhoneOtpBinding
) {
  const identityRef = db
    .collection(ACCOUNT_IDENTITIES_COLLECTION)
    .doc(binding.uid);

  const activationRef = db
    .collection(ACCOUNT_ACTIVATIONS_COLLECTION)
    .doc(binding.uid);

  const startupRef = db
    .collection('users')
    .doc(binding.uid);

  const [
    identitySnap,
    activationSnap,
    startupSnap,
  ] = await transaction.getAll(
    identityRef,
    activationRef,
    startupRef
  );

  assertEmailOtpLifecycleFence(
    binding.uid,
    binding.lifecycleFence,
    identitySnap
  );

  const identity = identitySnap.data();
  const startup = startupSnap.data();

  if (
    !identity ||
    identity.uid !== binding.uid ||
    identity.email !== binding.email ||
    identity.phoneNumber !== binding.phoneNumber ||
    !startup ||
    startup.uid !== binding.uid ||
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

  const status = resolveStartupActivationStatus(
    binding.uid,
    identitySnap,
    activationSnap,
    startupSnap,
    {
      email: binding.email,
      authCreationTime: binding.authCreationTime,
    }
  );

  if (
    status !== 'activated' &&
    status !== 'pending_phone_verification'
  ) {
    throw new Error('PHONE_OTP_ACCOUNT_NOT_ELIGIBLE');
  }

  return {
    identitySnap,
    activationSnap,
    startupSnap,
    activationStatus: status,
  };
}

export async function requirePhoneOtpAccount(
  idToken: string
): Promise<PhoneOtpBinding> {
  assertPhoneOtpOperational();

  const account = await requireEmailOtpAccount(idToken);

  const { adminAuth, adminDb } = getFirebaseAdmin();

  const authUser = await adminAuth.getUser(account.uid);

  const authCreationTime =
    Date.parse(authUser.metadata.creationTime);

  if (
    authUser.disabled ||
    authUser.uid !== account.uid ||
    authUser.email !== account.authEmail ||
    authCreationTime !==
      Date.parse(account.authAccountCreatedAt) ||
    !Number.isSafeInteger(authCreationTime) ||
    authCreationTime <= 0
  ) {
    throw new Error('PHONE_OTP_ACCOUNT_CHANGED');
  }

  const identitySnap = await adminDb
    .collection(ACCOUNT_IDENTITIES_COLLECTION)
    .doc(account.uid)
    .get();

  assertEmailOtpLifecycleFence(
    account.uid,
    account.lifecycleFence,
    identitySnap
  );

  const phoneNumber = normalizePhoneNumber(
    identitySnap.data()?.phoneNumber
  );

  const binding: PhoneOtpBinding = {
    uid: account.uid,
    email: account.authEmail,
    phoneNumber,
    authCreationTime,
    lifecycleFence: account.lifecycleFence,
  };

  await adminDb.runTransaction(
    async transaction => {
      await assertPhoneOtpAccount(
        transaction,
        adminDb,
        binding
      );
    },
    { readOnly: true }
  );

  return binding;
}
