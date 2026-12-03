import 'server-only';

import {
  Timestamp,
  type Firestore,
  type Transaction,
} from 'firebase-admin/firestore';

import {
  PROFILE_IMAGE_UPLOAD_POLICY,
  PROFILE_IMAGE_UPLOAD_SCHEMA_VERSION,
  PROFILE_IMAGE_UPLOAD_RATE_LIMITS_COLLECTION,
} from '@/lib/profile-image-upload';

import {
  isValidProfessionalProfileUid,
} from '@/lib/professional-profile-validation';

export async function prepareProfileImageUploadRateLimit(
  transaction: Transaction,
  db: Firestore,
  uid: string,
  nowMs: number
) {
  if (
    !isValidProfessionalProfileUid(uid) ||
    !Number.isSafeInteger(nowMs) ||
    nowMs <= 0
  ) {
    throw new Error('INVALID_UPLOAD_RATE_LIMIT_INPUT');
  }

  const ref = db
    .collection(PROFILE_IMAGE_UPLOAD_RATE_LIMITS_COLLECTION)
    .doc(uid);

  const snapshot = await transaction.get(ref);

  const policy = PROFILE_IMAGE_UPLOAD_POLICY;

  let count = 0;
  let expiresAt = nowMs + policy.rateLimitWindowMs;

  if (snapshot.exists) {
    const data = snapshot.data();

    if (
      !data ||
      data.uid !== uid ||
      data.schemaVersion !== PROFILE_IMAGE_UPLOAD_SCHEMA_VERSION ||
      !Number.isSafeInteger(data.count) ||
      data.count < 1 ||
      !(data.expiresAt instanceof Timestamp) ||
      !(data.updatedAt instanceof Timestamp)
    ) {
      throw new Error('INVALID_UPLOAD_RATE_LIMIT_STATE');
    }

    const previousExpiry = data.expiresAt.toMillis();
    const previousUpdate = data.updatedAt.toMillis();

    if (
      previousUpdate > nowMs ||
      previousExpiry <= previousUpdate ||
      previousExpiry - previousUpdate > policy.rateLimitWindowMs
    ) {
      throw new Error('INVALID_UPLOAD_RATE_LIMIT_STATE');
    }

    if (previousExpiry > nowMs) {
      count = data.count;
      expiresAt = previousExpiry;
    }
  }

  const allowed = count < policy.maxUploadsPerWindow;

  return {
    allowed,

    retryAfterSeconds: allowed
      ? 0
      : Math.max(
          1,
          Math.ceil((expiresAt - nowMs) / 1000)
        ),

    apply() {
      if (!allowed) {
        throw new Error('PROFILE_IMAGE_UPLOAD_RATE_LIMITED');
      }

      transaction.set(ref, {
        uid,
        schemaVersion: PROFILE_IMAGE_UPLOAD_SCHEMA_VERSION,
        count: count + 1,
        expiresAt: Timestamp.fromMillis(expiresAt),
        updatedAt: Timestamp.fromMillis(nowMs),
      });
    },
  };
}
