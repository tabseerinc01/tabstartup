import 'server-only';

import {
  Timestamp,
  type DocumentData,
} from 'firebase-admin/firestore';

import {
  PHONE_OTP_SCHEMA_VERSION,
  type PhoneOtpBinding,
} from './phone-otp-schema';

export function evaluatePhoneVerificationAuthority(
  binding: Omit<PhoneOtpBinding, 'lifecycleFence'>,
  identity: DocumentData,
  activation: DocumentData | undefined,
  authority: DocumentData | undefined,
  nowMs = Date.now()
): {
  status: 'verified' | 'unverified' | 'needs_review';
  verifiedAt: number | null;
} {
  const verified =
    identity.uid === binding.uid &&
    identity.email === binding.email &&
    identity.phoneNumber === binding.phoneNumber &&
    identity.phoneVerified === true &&
    activation?.uid === binding.uid &&
    activation?.email === binding.email &&
    activation?.authCreationTime === binding.authCreationTime &&
    activation?.status === 'activated' &&
    authority?.schemaVersion === PHONE_OTP_SCHEMA_VERSION &&
    authority?.uid === binding.uid &&
    authority?.email === binding.email &&
    authority?.phoneNumber === binding.phoneNumber &&
    authority?.authCreationTime === binding.authCreationTime &&
    authority?.status === 'verified' &&
    authority?.revokedAt === null &&
    typeof authority?.challengeId === 'string' &&
    /^[0-9a-f]{64}$/.test(authority.challengeId) &&
    authority?.verifiedAt instanceof Timestamp &&
    authority?.updatedAt instanceof Timestamp &&
    identity.phoneVerifiedAt instanceof Timestamp &&
    activation?.phoneVerifiedAt instanceof Timestamp &&
    activation?.emailVerifiedAt instanceof Timestamp &&
    authority.verifiedAt.toMillis() >= binding.authCreationTime &&
    authority.verifiedAt.toMillis() >=
      activation.emailVerifiedAt.toMillis() &&
    authority.verifiedAt.toMillis() <= nowMs &&
    authority.updatedAt.toMillis() >=
      authority.verifiedAt.toMillis() &&
    authority.updatedAt.toMillis() <= nowMs &&
    authority.verifiedAt.isEqual(identity.phoneVerifiedAt) &&
    authority.verifiedAt.isEqual(activation.phoneVerifiedAt);

  if (verified) {
    return {
      status: 'verified',
      verifiedAt: authority!.verifiedAt.toMillis(),
    };
  }

  const clean =
    identity.phoneVerified === false &&
    identity.phoneVerifiedAt === null &&
    activation?.phoneVerifiedAt === null &&
    authority === undefined;

  return {
    status: clean ? 'unverified' : 'needs_review',
    verifiedAt: null,
  };
}
