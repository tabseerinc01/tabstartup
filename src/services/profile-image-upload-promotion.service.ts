import 'server-only';

import { createHash } from 'node:crypto';
import { getStorage } from 'firebase-admin/storage';
import { getFirebaseAdmin } from '@/firebase/admin';

import {
  PROFILE_IMAGE_BUCKET,
  PROFILE_IMAGE_MAX_BYTES,
  parseTrustedProfileImageReference,
} from '@/lib/profile-image-validation';

import {
  isValidProfileImageUploadId,
  isProfileImageUploadMimeType,
  type ProfileImageUploadMimeType,
} from '@/lib/profile-image-upload';

import {
  verifyTrustedProfileImage,
} from '@/services/profile-image-verification.service';

import type {
  ProfileImageUploadTarget,
} from '@/services/profile-image-upload-target.service';

const STORAGE_TIMEOUT_MS = 10000;

async function withTimeout<T>(
  operation: Promise<T>
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error('PROFILE_IMAGE_STORAGE_TIMEOUT'));
        }, STORAGE_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export function calculateProfileImageDigest(
  bytes: Buffer
): string {
  return createHash('sha256')
    .update(bytes)
    .digest('hex');
}

export async function promoteValidatedProfileImage(
  input: {
    uid: string;
    uploadId: string;
    contentType: ProfileImageUploadMimeType;
    bytes: Buffer;
    expectedDigest: string;
    target: ProfileImageUploadTarget;
  }
): Promise<{ generation: string }> {
  const {
    uid,
    uploadId,
    contentType,
    bytes,
    expectedDigest,
    target,
  } = input;

  const reference = parseTrustedProfileImageReference(
    target.downloadURL,
    uid
  );

  if (
    !isValidProfileImageUploadId(uploadId) ||
    !isProfileImageUploadMimeType(contentType) ||
    !Buffer.isBuffer(bytes) ||
    bytes.length <= 0 ||
    bytes.length > PROFILE_IMAGE_MAX_BYTES ||
    !/^[0-9a-f]{64}$/.test(expectedDigest) ||
    calculateProfileImageDigest(bytes) !== expectedDigest ||
    !reference ||
    reference.objectPath !== target.objectPath ||
    reference.downloadToken !== target.downloadToken
  ) {
    throw new Error('INVALID_PROFILE_IMAGE_PROMOTION');
  }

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

  const { adminApp } = getFirebaseAdmin();

  const bucket = getStorage(adminApp)
    .bucket(PROFILE_IMAGE_BUCKET);

  const object = bucket.file(target.objectPath);

  try {
    await withTimeout(object.save(bytes, {
      resumable: false,
      validation: 'crc32c',

      preconditionOpts: {
        ifGenerationMatch: 0,
      },

      metadata: {
        contentType,
        cacheControl: 'public, max-age=3600',

        metadata: {
          firebaseStorageDownloadTokens:
            target.downloadToken,

          profileImageUploadId: uploadId,
          profileImageSha256: expectedDigest,
        },
      },
    }));
  } catch (error: unknown) {
    const code =
      typeof error === 'object' &&
      error !== null &&
      'code' in error
        ? error.code
        : undefined;

    // A previous attempt may have created the object.
    // Never overwrite it. Verify ownership and bytes below.
    if (code !== 412 && code !== '412') {
      throw error;
    }
  }

  const [metadata] = await withTimeout(
    object.getMetadata()
  );

  const generation = metadata.generation;

  if (
    metadata.bucket !== PROFILE_IMAGE_BUCKET ||
    metadata.name !== target.objectPath ||
    Number(metadata.size) !== bytes.length ||
    metadata.contentType !== contentType ||
    metadata.metadata?.profileImageUploadId !== uploadId ||
    metadata.metadata?.profileImageSha256 !== expectedDigest ||
    metadata.metadata?.firebaseStorageDownloadTokens !==
      target.downloadToken ||
    (
      metadata.contentEncoding &&
      metadata.contentEncoding !== 'identity'
    ) ||
    typeof metadata.metageneration !== 'string' ||
    !/^[1-9][0-9]*$/.test(metadata.metageneration) ||
    typeof generation !== 'string' ||
    !/^[1-9][0-9]*$/.test(generation)
  ) {
    throw new Error('PROFILE_IMAGE_PROMOTION_CONFLICT');
  }

  const stream = bucket.file(target.objectPath, {
    generation,
  }).createReadStream({
    decompress: false,
  });

  const hash = createHash('sha256');
  let totalBytes = 0;

  const timer = setTimeout(() => {
    stream.destroy(
      new Error('PROFILE_IMAGE_STORAGE_TIMEOUT')
    );
  }, STORAGE_TIMEOUT_MS);

  try {
    for await (const chunk of stream) {
      const buffer = Buffer.from(chunk);

      totalBytes += buffer.length;

      if (totalBytes > bytes.length) {
        throw new Error(
          'PROFILE_IMAGE_PROMOTION_CONFLICT'
        );
      }

      hash.update(buffer);
    }
  } finally {
    clearTimeout(timer);
    stream.destroy();
  }

  if (
    totalBytes !== bytes.length ||
    hash.digest('hex') !== expectedDigest
  ) {
    throw new Error('PROFILE_IMAGE_PROMOTION_CONFLICT');
  }

  const verification = await verifyTrustedProfileImage(
    target.downloadURL,
    uid
  );

  if (!verification.valid) {
    throw new Error('PROFILE_IMAGE_PROMOTION_INVALID');
  }

  const [currentMetadata] = await withTimeout(
    object.getMetadata()
  );

  if (
    currentMetadata.generation !== generation ||
    currentMetadata.metageneration !==
      metadata.metageneration
  ) {
    throw new Error(
      'PROFILE_IMAGE_PROMOTION_OBJECT_CHANGED'
    );
  }

  return { generation };
}
