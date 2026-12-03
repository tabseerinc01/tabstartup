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
} from '@/lib/profile-image-upload';

import {
  verifyTrustedProfileImage,
} from '@/services/profile-image-verification.service';

import type {
  ProfileImageFinalizationState,
} from '@/services/profile-image-upload-finalization-state.service';

import type {
  ValidatedProfileImageUploadRecord,
} from '@/services/profile-image-upload-record.service';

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
          reject(
            new Error('PROFILE_IMAGE_STORAGE_TIMEOUT')
          );
        }, STORAGE_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function verifyPromotedProfileImageObject(
  record: ValidatedProfileImageUploadRecord,
  state: ProfileImageFinalizationState,
  expectedGeneration?: string
): Promise<string> {
  const reference = parseTrustedProfileImageReference(
    state.target.downloadURL,
    record.uid
  );

  if (
    (
      record.status !== 'completed' &&
      record.status !== 'finalizing'
    ) ||
    (
      record.status === 'completed' &&
      expectedGeneration === undefined
    ) ||
    !isValidProfileImageUploadId(record.uploadId) ||
    !Number.isSafeInteger(record.size) ||
    record.size <= 0 ||
    record.size > PROFILE_IMAGE_MAX_BYTES ||
    (
      expectedGeneration !== undefined &&
      (
        typeof expectedGeneration !== 'string' ||
        !/^[1-9][0-9]*$/.test(expectedGeneration)
      )
    ) ||
    !/^[0-9a-f]{64}$/.test(state.digest) ||
    !reference ||
    reference.bucket !== PROFILE_IMAGE_BUCKET ||
    reference.objectPath !== state.target.objectPath ||
    reference.downloadToken !== state.target.downloadToken
  ) {
    throw new Error(
      'INVALID_PROFILE_IMAGE_COMPLETION'
    );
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

  const object = bucket.file(reference.objectPath);

  const [metadata] = await withTimeout(
    object.getMetadata()
  ).catch((error: unknown) => {
    const code =
      typeof error === 'object' &&
      error !== null &&
      'code' in error
        ? error.code
        : undefined;

    if (code === 404 || code === '404') {
      throw new Error(
        'PROFILE_IMAGE_PROMOTED_OBJECT_NOT_FOUND'
      );
    }

    throw error;
  });

  const publicGeneration = metadata.generation;

  if (
    metadata.bucket !== PROFILE_IMAGE_BUCKET ||
    metadata.name !== reference.objectPath ||
    typeof publicGeneration !== 'string' ||
    !/^[1-9][0-9]*$/.test(publicGeneration) ||
    (
      expectedGeneration !== undefined &&
      publicGeneration !== expectedGeneration
    ) ||
    typeof metadata.metageneration !== 'string' ||
    !/^[1-9][0-9]*$/.test(metadata.metageneration) ||
    Number(metadata.size) !== record.size ||
    metadata.contentType !== record.contentType ||
    metadata.metadata?.profileImageUploadId !==
      record.uploadId ||
    metadata.metadata?.profileImageSha256 !==
      state.digest ||
    metadata.metadata?.firebaseStorageDownloadTokens !==
      reference.downloadToken ||
    (
      metadata.contentEncoding &&
      metadata.contentEncoding !== 'identity'
    )
  ) {
    throw new Error(
      'PROFILE_IMAGE_COMPLETED_OBJECT_CONFLICT'
    );
  }

  const stream = bucket.file(reference.objectPath, {
    generation: publicGeneration,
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
      const bytes = Buffer.from(chunk);

      totalBytes += bytes.length;

      if (
        totalBytes > record.size ||
        totalBytes > PROFILE_IMAGE_MAX_BYTES
      ) {
        throw new Error(
          'PROFILE_IMAGE_COMPLETED_OBJECT_CONFLICT'
        );
      }

      hash.update(bytes);
    }
  } finally {
    clearTimeout(timer);
    stream.destroy();
  }

  if (
    totalBytes !== record.size ||
    hash.digest('hex') !== state.digest
  ) {
    throw new Error(
      'PROFILE_IMAGE_COMPLETED_OBJECT_CONFLICT'
    );
  }

  const verification = await verifyTrustedProfileImage(
    state.target.downloadURL,
    record.uid
  );

  if (!verification.valid) {
    throw new Error(
      'PROFILE_IMAGE_COMPLETED_OBJECT_INVALID'
    );
  }

  const [currentMetadata] = await withTimeout(
    object.getMetadata()
  );

  if (
    currentMetadata.generation !== publicGeneration ||
    currentMetadata.metageneration !==
      metadata.metageneration
  ) {
    throw new Error(
      'PROFILE_IMAGE_COMPLETED_OBJECT_CHANGED'
    );
  }

  return publicGeneration;
}

export async function verifyCompletedProfileImageObject(
  record: ValidatedProfileImageUploadRecord,
  state: ProfileImageFinalizationState,
  publicGeneration: string
): Promise<void> {
  if (record.status !== 'completed') {
    throw new Error(
      'INVALID_PROFILE_IMAGE_COMPLETION'
    );
  }

  await verifyPromotedProfileImageObject(
    record,
    state,
    publicGeneration
  );
}
