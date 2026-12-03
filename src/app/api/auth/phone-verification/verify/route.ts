import {
  otpApiResponse,
  requireOtpApiToken,
  requireOtpApiTrustedIp,
} from '@/services/email/email-otp-api.service';

import {
  assertPhoneOtpOperational,
} from '@/services/phone/phone-otp-provider.service';

import {
  verifyPhoneOtp,
} from '@/services/phone/phone-otp-verification.service';

import {
  phoneOtpApiError,
  readPhoneOtpVerifyRequest,
} from '@/services/phone/phone-otp-api.service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    assertPhoneOtpOperational();

    const token = requireOtpApiToken(request);
    const ip = requireOtpApiTrustedIp(request);

    const { challengeId, code } =
      await readPhoneOtpVerifyRequest(request);

    const result = await verifyPhoneOtp(
      token,
      challengeId,
      code,
      ip
    );

    if (
      result.status === 'verified' ||
      result.status === 'already_verified'
    ) {
      return otpApiResponse({
        success: true,
        ...result,
      });
    }

    if (result.status === 'rate_limited') {
      return otpApiResponse({
        success: false,
        ...result,
      }, 429, result.retryAfterSeconds);
    }

    if (result.status === 'locked') {
      return otpApiResponse({
        success: false,
        ...result,
      }, 429);
    }

    return otpApiResponse({
      success: false,
      ...result,
    }, result.status === 'invalid_code' ? 400 : 409);

  } catch (error) {
    return phoneOtpApiError(error);
  }
}
