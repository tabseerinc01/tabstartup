import 'server-only';

import { getStorage } from 'firebase-admin/storage';
import { getFirebaseAdmin } from '@/firebase/admin';

import {
  PROFILE_IMAGE_BUCKET,
  PROFILE_IMAGE_MAX_BYTES,
} from '@/lib/profile-image-validation';

import {
  PROFILE_IMAGE_UPLOAD_POLICY,
  isValidProfileImageUploadId,
  isProfileImageUploadMimeType,
  type ProfileImageUploadMimeType,
} from '@/lib/profile-image-upload';

import {
  isValidProfessionalProfileUid,
} from '@/lib/professional-profile-validation';

import {
  validateProfileImageContent,
} from '@/services/profile-image-content-validation.service';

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

export async function readValidatedStagingImage(
  input: {
    uid: string;
    uploadId: string;
    contentType: ProfileImageUploadMimeType;
    size: number;
    expectedGeneration?: string;
  }
): Promise<{
  bytes: Buffer;
  generation: string;
}> {
  const {
    uid,
    uploadId,
    contentType,
    size,
    expectedGeneration,
  } = input;

  if (
    !isValidProfessionalProfileUid(uid) ||
    !isValidProfileImageUploadId(uploadId) ||
    !isProfileImageUploadMimeType(contentType) ||
    !Number.isSafeInteger(size) ||
    size <= 0 ||
    size > PROFILE_IMAGE_MAX_BYTES ||
    (
      expectedGeneration !== undefined &&
      (
        typeof expectedGeneration !== 'string' ||
        !/^[1-9][0-9]*$/.test(expectedGeneration)
      )
    )
  ) {
    throw new Error('INVALID_PROFILE_IMAGE_UPLOAD');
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

  const stagingPath = [
    PROFILE_IMAGE_UPLOAD_POLICY.stagingPrefix,
    uid,
    uploadId,
  ].join('/');

  const object = expectedGeneration === undefined
    ? bucket.file(stagingPath)
    : bucket.file(stagingPath, {
        generation: expectedGeneration,
      });

  const [metadata] = await withTimeout(
    object.getMetadata()
  );

  const generation = metadata.generation;

  if (
    expectedGeneration !== undefined &&
    generation !== expectedGeneration
  ) {
    throw new Error(
      'PROFILE_IMAGE_STAGING_CONTENT_CHANGED'
    );
  }

  if (
    metadata.bucket !== PROFILE_IMAGE_BUCKET ||
    metadata.name !== stagingPath ||
    Number(metadata.size) !== size ||
    metadata.contentType !== contentType ||
    typeof generation !== 'string' ||
    !/^[1-9][0-9]*$/.test(generation) ||
    (
      metadata.contentEncoding &&
      metadata.contentEncoding !== 'identity'
    )
  ) {
    throw new Error('INVALID_STAGING_IMAGE_METADATA');
  }

  const stream = bucket.file(stagingPath, {
    generation,
  }).createReadStream({
    decompress: false,
  });

  const chunks: Buffer[] = [];
  let totalBytes = 0;

  const timer = setTimeout(() => {
    stream.destroy(
      new Error('PROFILE_IMAGE_STORAGE_TIMEOUT')
    );
  }, STORAGE_TIMEOUT_MS);

  try {
    for await (const chunk of stream) {
      const bytes = Buffer.from(chunk);

      totalBytes += bytes.length;

      if (
        totalBytes > size ||
        totalBytes > PROFILE_IMAGE_MAX_BYTES
      ) {
        throw new Error('INVALID_STAGING_IMAGE_SIZE');
      }

      chunks.push(bytes);
    }
  } finally {
    clearTimeout(timer);
    stream.destroy();
  }

  if (totalBytes !== size) {
    throw new Error('INVALID_STAGING_IMAGE_SIZE');
  }

  const bytes = Buffer.concat(chunks, totalBytes);

  const expectedFormat =
    contentType === 'image/png' ? 'png' :
    contentType === 'image/webp' ? 'webp' :
    'jpeg';

  const valid = await validateProfileImageContent(
    bytes,
    expectedFormat
  );

  if (!valid) {
    throw new Error('INVALID_STAGING_IMAGE_CONTENT');
  }

  return {
    bytes,
    generation,
  };
}
