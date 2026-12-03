import 'server-only';

import { randomBytes } from 'node:crypto';
import { Timestamp } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';

import { getFirebaseAdmin } from '@/firebase/admin';

import {
  assertProfileImageUploadAccount,
} from '@/services/profile-image-upload-account-guard.service';

import {
  requirePortalAccess,
} from '@/services/account-authorization.service';

import {
  prepareProfileImageUploadRateLimit,
} from '@/services/profile-image-upload-rate-limit.service';

import {
  PROFILE_IMAGE_BUCKET,
} from '@/lib/profile-image-validation';

import {
  PROFILE_IMAGE_UPLOADS_COLLECTION,
  PROFILE_IMAGE_UPLOAD_SCHEMA_VERSION,
  PROFILE_IMAGE_UPLOAD_POLICY,
  isProfileImageUploadMimeType,
  type ProfileImageUploadAuthorization,
} from '@/lib/profile-image-upload';

import {
  isValidProfessionalProfileUid,
} from '@/lib/professional-profile-validation';

export async function authorizeProfileImageUpload(
  idToken: string,
  input: unknown
): Promise<ProfileImageUploadAuthorization> {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input)
  ) {
    throw new Error('INVALID_PROFILE_REQUEST');
  }

  const data = input as Record<string, unknown>;
  const { contentType, size } = data;

  if (
    Object.keys(data).length !== 2 ||
    !isProfileImageUploadMimeType(contentType) ||
    typeof size !== 'number' ||
    !Number.isSafeInteger(size) ||
    size <= 0 ||
    size > PROFILE_IMAGE_UPLOAD_POLICY.maxBytes
  ) {
    throw new Error('INVALID_PROFILE_REQUEST');
  }

  const account = await requirePortalAccess(
    idToken,
    'startup'
  );

  const uid = account.uid;

  if (!isValidProfessionalProfileUid(uid)) {
    throw new Error('INVALID_ACCOUNT_UID');
  }

  // Never issue production upload credentials
  // from an emulator environment.
  if (
    process.env.FIRESTORE_EMULATOR_HOST ||
    process.env.FIREBASE_AUTH_EMULATOR_HOST ||
    process.env.FIREBASE_STORAGE_EMULATOR_HOST ||
    process.env.STORAGE_EMULATOR_HOST
  ) {
    throw new Error(
      'PROFILE_IMAGE_STORAGE_TEST_ADAPTER_REQUIRED'
    );
  }

  const {
    adminApp,
    adminAuth,
    adminDb,
  } = getFirebaseAdmin();

  const authUser = await adminAuth.getUser(uid);

  const authCreationTime = Date.parse(
    authUser.metadata.creationTime
  );

  if (
    authUser.uid !== uid ||
    authUser.disabled ||
    !authUser.email ||
    !Number.isFinite(authCreationTime)
  ) {
    throw new Error('ACCOUNT_NOT_ACTIVE');
  }

  const uploadId = randomBytes(32).toString('hex');

  const stagingPath = [
    PROFILE_IMAGE_UPLOAD_POLICY.stagingPrefix,
    uid,
    uploadId,
  ].join('/');

  const nowMs = Date.now();

  const expiresAt =
    nowMs +
    PROFILE_IMAGE_UPLOAD_POLICY.authorizationTtlMs;

  const finalizeBefore =
    nowMs +
    PROFILE_IMAGE_UPLOAD_POLICY.finalizationTtlMs;

  const uploadRef = adminDb
    .collection(PROFILE_IMAGE_UPLOADS_COLLECTION)
    .doc(uploadId);

  const accountBinding = {
    uid,
    email: authUser.email,
    authCreationTime,
  };

  const lifecycleFence = await adminDb.runTransaction(
    async transaction => {
    const fence = await assertProfileImageUploadAccount(
      transaction,
      adminDb,
      accountBinding
    );

    if (Date.now() >= expiresAt) {
      throw new Error('PROFILE_IMAGE_UPLOAD_EXPIRED');
    }

    const rateLimit =
      await prepareProfileImageUploadRateLimit(
        transaction,
        adminDb,
        uid,
        Date.now()
      );

    if (!rateLimit.allowed) {
      throw new Error(
        'PROFILE_IMAGE_UPLOAD_RATE_LIMITED'
      );
    }

    rateLimit.apply();

    transaction.create(uploadRef, {
      schemaVersion:
        PROFILE_IMAGE_UPLOAD_SCHEMA_VERSION,

      uploadId,
      uid,
      email: authUser.email,
      authCreationTime,
      lifecycleFence: fence,

      bucket: PROFILE_IMAGE_BUCKET,
      stagingPath,
      contentType,
      size,

      status: 'authorized',

      createdAt: Timestamp.fromMillis(nowMs),
      updatedAt: Timestamp.fromMillis(nowMs),
      expiresAt: Timestamp.fromMillis(expiresAt),
      finalizeBefore:
        Timestamp.fromMillis(finalizeBefore),
    });

    return fence;
  });

  // Recheck authorization before issuing
  // a temporary upload capability.
  const currentAccount = await requirePortalAccess(
    idToken,
    'startup'
  );

  const currentAuthUser =
    await adminAuth.getUser(uid);

  if (
    currentAccount.uid !== uid ||
    currentAuthUser.uid !== uid ||
    currentAuthUser.disabled ||
    currentAuthUser.email !== authUser.email ||
    Date.parse(
      currentAuthUser.metadata.creationTime
    ) !== authCreationTime ||
    Date.now() >= expiresAt
  ) {
    throw new Error('ACCOUNT_NOT_ACTIVE');
  }

  await adminDb.runTransaction(async transaction => {
    await assertProfileImageUploadAccount(
      transaction,
      adminDb,
      accountBinding,
      lifecycleFence
    );
  }, { readOnly: true });

  const object = getStorage(adminApp)
    .bucket(PROFILE_IMAGE_BUCKET)
    .file(stagingPath);

  const [policy] =
    await object.generateSignedPostPolicyV4({
      expires: new Date(expiresAt),

      fields: {
        'Content-Type': contentType,
        success_action_status: '201',
      },

      conditions: [
        ['eq', '$key', stagingPath],
        ['eq', '$Content-Type', contentType],
        ['content-length-range', size, size],
        ['eq', '$success_action_status', '201'],
      ],
    });

  if (Date.now() >= expiresAt) {
    throw new Error('PROFILE_IMAGE_UPLOAD_EXPIRED');
  }

  return {
    uploadId,
    url: policy.url,
    fields: policy.fields,
    expiresAt,
  };
}
