'use client';

import type { User } from 'firebase/auth';

import {
  PROFILE_IMAGE_UPLOAD_POLICY,
  isProfileImageUploadMimeType,
  isValidProfileImageUploadId,
} from '@/lib/profile-image-upload';

import {
  PROFILE_IMAGE_BUCKET,
  parseTrustedProfileImageReference,
} from '@/lib/profile-image-validation';

function normalizedMime(file: File) {
  return file.type === 'image/jpg'
    ? 'image/jpeg'
    : file.type;
}

export function validateImage(file: File) {
  if (!isProfileImageUploadMimeType(normalizedMime(file))) {
    return {
      error: 'Invalid format. Please upload JPEG, PNG, or WebP.',
    };
  }

  if (file.size <= 0) {
    return { error: 'Empty image files are not allowed.' };
  }

  if (file.size > PROFILE_IMAGE_UPLOAD_POLICY.maxBytes) {
    return { error: 'File too large. Maximum size is 5MB.' };
  }

  return {};
}

async function uploadApi(
  user: User,
  endpoint: 'authorize' | 'finalize',
  body: Record<string, unknown>
) {
  const token = await user.getIdToken(true);

  const response = await fetch(
    '/api/profile/image-upload/' + endpoint,
    {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(
        endpoint === 'finalize' ? 125000 : 30000
      ),
    }
  );

  const result = await response.json();

  if (!response.ok || result?.success !== true) {
    throw new Error(
      typeof result?.status === 'string'
        ? result.status
        : 'PROFILE_IMAGE_UPLOAD_FAILED'
    );
  }

  return result;
}

function uploadToStaging(
  url: string,
  fields: Record<string, string>,
  file: File,
  onProgress?: (progress: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const form = new FormData();

    for (const [key, value] of Object.entries(fields)) {
      form.append(key, value);
    }

    form.append('file', file);

    const xhr = new XMLHttpRequest();

    xhr.open('POST', url);
    xhr.timeout = 120000;
    xhr.withCredentials = false;

    xhr.upload.onprogress = event => {
      if (event.lengthComputable && event.total > 0) {
        onProgress?.(
          Math.min(90, event.loaded / event.total * 90)
        );
      }
    };

    xhr.onload = () => {
      if (xhr.status === 201) {
        resolve();
      } else {
        reject(new Error('STAGING_UPLOAD_FAILED'));
      }
    };

    xhr.onerror = () =>
      reject(new Error('STAGING_UPLOAD_FAILED'));

    xhr.ontimeout = () =>
      reject(new Error('STAGING_UPLOAD_TIMEOUT'));

    xhr.onabort = () =>
      reject(new Error('STAGING_UPLOAD_ABORTED'));

    xhr.send(form);
  });
}

export async function uploadProfileImage(
  user: User,
  file: File,
  onProgress?: (progress: number) => void
): Promise<string> {
  const validation = validateImage(file);

  if (validation.error) {
    throw new Error(validation.error);
  }

  const contentType = normalizedMime(file);

  onProgress?.(0);

  const authorization = await uploadApi(
    user,
    'authorize',
    {
      contentType,
      size: file.size,
    }
  );

  const {
    uploadId,
    url,
    fields,
    expiresAt,
  } = authorization;

  const expectedUrl =
    'https://storage.googleapis.com/' +
    PROFILE_IMAGE_BUCKET + '/';

  if (
    !isValidProfileImageUploadId(uploadId) ||
    url !== expectedUrl ||
    typeof expiresAt !== 'number' ||
    !Number.isFinite(expiresAt) ||
    expiresAt <= Date.now() ||
    !fields ||
    typeof fields !== 'object' ||
    Array.isArray(fields) ||
    !Object.values(fields).every(
      value => typeof value === 'string'
    ) ||
    Object.keys(fields).some(
      key => key.toLowerCase() === 'file'
    ) ||
    fields.key !== [
      PROFILE_IMAGE_UPLOAD_POLICY.stagingPrefix,
      user.uid,
      uploadId,
    ].join('/') ||
    fields['Content-Type'] !== contentType ||
    fields.success_action_status !== '201'
  ) {
    throw new Error('INVALID_UPLOAD_AUTHORIZATION');
  }

  await uploadToStaging(
    url,
    fields,
    file,
    onProgress
  );

  onProgress?.(90);

  let result;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      result = await uploadApi(
        user,
        'finalize',
        { uploadId }
      );

      break;
    } catch (error: unknown) {
      const retryable =
        error instanceof TypeError ||
        (
          error instanceof Error &&
          [
            'finalization_in_progress',
            'finalization_retry_required',
            'temporarily_unavailable',
            'TimeoutError',
          ].some(value =>
            error.message === value ||
            error.name === value
          )
        );

      if (!retryable || attempt === 2) {
        throw error;
      }

      await new Promise<void>(resolve =>
        setTimeout(resolve, 5000 * (attempt + 1))
      );
    }
  }

  if (
    result.uploadId !== uploadId ||
    typeof result.downloadURL !== 'string' ||
    !parseTrustedProfileImageReference(
      result.downloadURL,
      user.uid
    )
  ) {
    throw new Error('INVALID_UPLOAD_COMPLETION');
  }

  onProgress?.(100);

  return result.downloadURL;
}
