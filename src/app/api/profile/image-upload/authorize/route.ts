import { readBoundedJson } from '@/lib/bounded-request-body';

import {
  PROFILE_IMAGE_UPLOAD_POLICY,
  isProfileImageUploadMimeType,
} from '@/lib/profile-image-upload';

import {
  requireProfileApiToken,
  profileApiResponse,
} from '@/services/professional-profile-api.service';

import {
  profileImageUploadApiError,
} from '@/services/profile-image-upload-api.service';

import {
  authorizeProfileImageUpload,
} from '@/services/profile-image-upload-authorization.service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const idToken = requireProfileApiToken(request);
    const body = await readBoundedJson(request, 1024);

    if (
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body) ||
      Object.keys(body).length !== 2
    ) {
      throw new Error('INVALID_PROFILE_REQUEST');
    }

    const data = body as Record<string, unknown>;

    if (
      !isProfileImageUploadMimeType(data.contentType) ||
      typeof data.size !== 'number' ||
      !Number.isSafeInteger(data.size) ||
      data.size <= 0 ||
      data.size > PROFILE_IMAGE_UPLOAD_POLICY.maxBytes
    ) {
      throw new Error('INVALID_PROFILE_IMAGE_UPLOAD');
    }

    const result = await authorizeProfileImageUpload(
      idToken,
      {
        contentType: data.contentType,
        size: data.size,
      }
    );

    return profileApiResponse({
      success: true,
      ...result,
    }, 201);
  } catch (error: unknown) {
    return profileImageUploadApiError(error);
  }
}
