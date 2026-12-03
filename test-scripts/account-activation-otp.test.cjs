require('./identity-runtime-loader.cjs');

const assert = require('node:assert/strict');
const { randomUUID, randomBytes } = require('node:crypto');
const { Timestamp } = require('firebase-admin/firestore');
const { deleteApp } = require('firebase-admin/app');

process.env.EMAIL_OTP_ENABLED = 'true';
process.env.EMAIL_OTP_SECRET = randomBytes(32).toString('hex');
process.env.PHONE_OTP_ENABLED = 'false';
process.env.PHONE_OTP_REQUIRED_FOR_ACTIVATION = 'false';

const { getFirebaseAdmin } =
  require('../src/firebase/admin.ts');

const { createSignupProfile } =
  require('../src/services/signup.service.ts');

const { resolveAccountAuthorization } =
  require('../src/services/account-authorization.service.ts');

const {
  EMAIL_VERIFICATION_CHALLENGES_COLLECTION,
  ACCOUNT_EMAIL_VERIFICATIONS_COLLECTION,
} = require('../src/lib/email-verification.ts');

const {
  createEmailOtpDigest,
  generateEmailOtpChallengeId,
} = require('../src/services/email/email-otp-crypto.service.ts');

const { createPendingEmailOtpChallenge } =
  require('../src/services/email/email-otp-schema.ts');

const { claimEmailOtpVerification } =
  require('../src/services/email/email-otp-verification.service.ts');

const { finalizeEmailOtpVerification } =
  require('../src/services/email/email-otp-finalization.service.ts');

const { resolveOwnEmailVerification } =
  require('../src/services/email/account-email-verification.service.ts');

async function main() {
  const { adminApp, adminAuth, adminDb } =
    getFirebaseAdmin();

  assert.equal(adminApp.options.projectId, 'demo-tabstartup');
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099');
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080');

  const uid = 'otp-activation-' + randomUUID();
  const email = uid + '@example.test';
  const password = 'LocalTestPassword123!';
  const code = '123456';

  const activation = adminDb.collection('accountActivations').doc(uid);
  const identity = adminDb.collection('accountIdentities').doc(uid);
  const startup = adminDb.collection('users').doc(uid);
  const challenge = adminDb
    .collection(EMAIL_VERIFICATION_CHALLENGES_COLLECTION).doc(uid);
  const authority = adminDb
    .collection(ACCOUNT_EMAIL_VERIFICATIONS_COLLECTION).doc(uid);

  let passed = 0;
  let authCreated = false;

  function pass(label) {
    passed++;
    console.log('PASS:', label);
  }

  async function expectAccess(allowed, status) {
    const access = await resolveAccountAuthorization(uid);
    assert.equal(access.portals.startup.allowed, allowed);
    assert.equal(access.startupActivationStatus, status);
  }

  try {
    await adminAuth.createUser({
      uid, email, password, emailVerified: false,
    });
    authCreated = true;

    await createSignupProfile(uid, {
      fullName: 'OTP Activation Test',
      email,
      phoneNumber: '+8801712345678',
      role: 'founder',
      referralCode: null,
    });

    await expectAccess(false, 'pending_email_verification');
    pass('New signup remains pending');

    const response = await fetch(
      'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email, password, returnSecureToken: true,
        }),
      }
    );

    assert.equal(response.ok, true);
    const session = await response.json();
    const token = session.idToken;
    assert.ok(token);

    const authUser = await adminAuth.getUser(uid);
    const authAccountCreatedAt = authUser.metadata.creationTime;
    const challengeId = generateEmailOtpChallengeId();
    const nowMs = Date.now();

    const pending = createPendingEmailOtpChallenge({
      uid,
      email,
      authAccountCreatedAt,
      challengeId,
      codeDigest: createEmailOtpDigest(
        uid, email, challengeId, code, authAccountCreatedAt
      ),
      nowMs,
    });

    await challenge.set(pending);

    const undelivered = await claimEmailOtpVerification(
      token, code, '127.0.0.1'
    );
    assert.equal(undelivered.status, 'delivery_pending');
    await expectAccess(false, 'pending_email_verification');
    pass('Undelivered OTP cannot activate account');

    await challenge.update({
      status: 'active',
      deliveryAcceptedAt: Timestamp.now(),
      providerEmailId: 'emulator-test-delivery',
      updatedAt: Timestamp.now(),
    });

    const wrong = await claimEmailOtpVerification(
      token, '654321', '127.0.0.1'
    );
    assert.equal(wrong.status, 'invalid_code');
    assert.equal((await challenge.get()).data().attempts, 1);
    await expectAccess(false, 'pending_email_verification');
    assert.equal((await authority.get()).exists, false);
    pass('Wrong OTP cannot activate account');

    const claimed = await claimEmailOtpVerification(
      token, code, '127.0.0.1'
    );
    assert.equal(claimed.status, 'claimed');
    assert.equal((await challenge.get()).data().codeDigest, null);
    await expectAccess(false, 'pending_email_verification');
    pass('OTP claim alone cannot activate account');

    const duplicate = await claimEmailOtpVerification(
      token, code, '127.0.0.1'
    );
    assert.equal(duplicate.status, 'verification_in_progress');
    pass('Duplicate OTP claim blocked');

    const finalized = await finalizeEmailOtpVerification(
      token, claimed.claim
    );
    assert.equal(finalized.status, 'verified');
    pass('Actual OTP finalization succeeds');

    const record = (await activation.get()).data();
    const consumed = (await challenge.get()).data();
    const verified = (await authority.get()).data();

    assert.equal(record.status, 'activated');
    assert.equal(consumed.status, 'consumed');
    assert.equal(consumed.codeDigest, null);
    assert.equal(verified.verificationChallengeId, challengeId);
    assert.equal(record.emailVerifiedAt.toMillis(),
      verified.verifiedAt.toMillis());
    assert.equal(record.activatedAt.toMillis(),
      consumed.consumedAt.toMillis());
    pass('Authority, consumption and activation consistent');

    await expectAccess(true, 'activated');
    pass('Activated account gains dashboard authorization');

    const effective = await resolveOwnEmailVerification(token);
    assert.equal(effective.emailVerified, true);
    assert.equal(effective.source, 'tabstartup_otp');
    pass('Custom email authority recognized');

    assert.equal((await adminAuth.getUser(uid)).emailVerified, false);
    pass('Native Firebase verification remains unchanged');

    assert.equal((await identity.get()).data().phoneVerified, false);
    assert.equal(record.phoneVerifiedAt, null);
    pass('Phone remains unverified with SMS disabled');

    const repeated = await finalizeEmailOtpVerification(
      token, claimed.claim
    );
    assert.equal(repeated.status, 'verified');
    assert.equal(
      (await activation.get()).data().activatedAt.toMillis(),
      record.activatedAt.toMillis()
    );
    pass('Repeated finalization is idempotent');

    await identity.update({ status: 'suspended' });
    const suspended = await resolveAccountAuthorization(uid);
    assert.equal(suspended.portals.startup.allowed, false);
    pass('Suspension overrides completed activation');

    console.log('TOTAL OTP ACTIVATION CHECKS PASSED:', passed);

  } finally {
    const codes = await adminDb.collection('referralCodes')
      .where('ownerUid', '==', uid).get();

    const batch = adminDb.batch();

    for (const ref of [
      activation, identity, startup, challenge, authority,
    ]) {
      batch.delete(ref);
    }

    for (const doc of codes.docs) batch.delete(doc.ref);

    await batch.commit();

    if (authCreated) await adminAuth.deleteUser(uid);

    await deleteApp(adminApp);
    console.log('CLEANUP: OTP activation fixtures removed');
  }
}

main().catch(error => {
  console.error('FAILED:', error);
  process.exitCode = 1;
});
