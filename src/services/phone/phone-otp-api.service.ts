import 'server-only';

import {
  otpApiResponse,
  otpApiError,
} from '@/services/email/email-otp-api.service';

import {
  readBoundedJson,
} from '@/lib/bounded-request-body';

export async function readPhoneOtpVerifyRequest(
  request: Request
): Promise<{
  challengeId: string;
  code: string;
}> {
  const body = await readBoundedJson(request, 1024);

  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body)
  ) {
    throw new Error('INVALID_PHONE_OTP_INPUT');
  }

  const data = body as Record<string, unknown>;

  if (
    Object.keys(data).length !== 2 ||
    typeof data.challengeId !== 'string' ||
    !/^[0-9a-f]{64}$/.test(data.challengeId) ||
    typeof data.code !== 'string' ||
    !/^[0-9]{6}$/.test(data.code)
  ) {
    throw new Error('INVALID_PHONE_OTP_INPUT');
  }

  return {
    challengeId: data.challengeId,
    code: data.code,
  };
}

export function phoneOtpApiError(error: unknown) {
  const code =
    error instanceof Error ? error.message : '';

  switch (code) {
    case 'PHONE_OTP_DISABLED':
      return otpApiResponse({
        success: false,
        status: 'disabled',
      }, 503);

    case 'PHONE_OTP_PROVIDER_NOT_CONFIGURED':
    case 'PHONE_OTP_SECRET_NOT_CONFIGURED':
    case 'PHONE_OTP_DELIVERY_FAILED':
      return otpApiResponse({
        success: false,
        status: 'temporarily_unavailable',
      }, 503);

    case 'INVALID_PHONE_OTP_INPUT':
      return otpApiResponse({
        success: false,
        status: 'invalid_request',
      }, 400);

    case 'PHONE_OTP_ACCOUNT_NOT_ELIGIBLE':
    case 'EMAIL_VERIFICATION_REQUIRED':
    case 'USER_SUSPENDED':
      return otpApiResponse({
        success: false,
        status: 'account_not_eligible',
      }, 403);

    case 'PHONE_OTP_ACCOUNT_CHANGED':
    case 'PHONE_OTP_CHALLENGE_CHANGED':
      return otpApiResponse({
        success: false,
        status: 'auth_refresh_required',
      }, 409);

    case 'PHONE_ALREADY_VERIFIED':
      return otpApiResponse({
        success: true,
        status: 'already_verified',
      });

    case 'PHONE_OTP_RESEND_COOLDOWN':
      return otpApiResponse({
        success: false,
        status: 'resend_cooldown',
      }, 429);

    case 'PHONE_OTP_RATE_LIMITED':
      return otpApiResponse({
        success: false,
        status: 'rate_limited',
      }, 429);

    default:
      return otpApiError(error);
  }
}
