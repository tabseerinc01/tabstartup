import { readBoundedJson } from '@/lib/bounded-request-body';

import {
  isValidProfileImageUploadId,
} from '@/lib/profile-image-upload';

import {
  requireProfileApiToken,
  profileApiResponse,
} from '@/services/professional-profile-api.service';

import {
  profileImageUploadApiError,
} from '@/services/profile-image-upload-api.service';

import {
  finalizeProfileImageUpload,
} from '@/services/profile-image-upload-finalization.service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function POST(request: Request) {
  try {
    const idToken = requireProfileApiToken(request);
    const body = await readBoundedJson(request, 1024);

    if (
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body) ||
      Object.keys(body).length !== 1
    ) {
      throw new Error('INVALID_PROFILE_REQUEST');
    }

    const data = body as Record<string, unknown>;

    if (!isValidProfileImageUploadId(data.uploadId)) {
      throw new Error('INVALID_PROFILE_REQUEST');
    }

    const result = await finalizeProfileImageUpload(
      idToken,
      data.uploadId
    );

    return profileApiResponse({
      success: true,
      ...result,
    });
  } catch (error: unknown) {
    return profileImageUploadApiError(error);
  }
}
