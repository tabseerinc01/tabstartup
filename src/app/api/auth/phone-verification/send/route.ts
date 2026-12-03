import {
  otpApiResponse,
  requireOtpApiToken,
  requireOtpApiTrustedIp,
  validateOtpSendRequest,
} from '@/services/email/email-otp-api.service';

import {
  assertPhoneOtpOperational,
} from '@/services/phone/phone-otp-provider.service';

import {
  requestPhoneOtp,
} from '@/services/phone/phone-otp-challenge.service';

import {
  phoneOtpApiError,
} from '@/services/phone/phone-otp-api.service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    assertPhoneOtpOperational();

    const token = requireOtpApiToken(request);
    const ip = requireOtpApiTrustedIp(request);

    await validateOtpSendRequest(request);

    const result = await requestPhoneOtp(token, ip);

    return otpApiResponse({
      success: true,
      status: 'sent',
      ...result,
    });

  } catch (error) {
    return phoneOtpApiError(error);
  }
}
