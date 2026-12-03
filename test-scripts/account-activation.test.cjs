
require('./identity-runtime-loader.cjs');

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Timestamp } = require('firebase-admin/firestore');
const { deleteApp } = require('firebase-admin/app');

const { getFirebaseAdmin } =
  require('../src/firebase/admin.ts');

const { createSignupProfile } =
  require('../src/services/signup.service.ts');

const { resolveAccountAuthorization } =
  require('../src/services/account-authorization.service.ts');

const { resolveActivationStatus } =
  require('../src/lib/account-activation.ts');

const { getAccountActivationPolicy } =
  require('../src/services/account-activation-policy.service.ts');

async function main() {
  const { adminApp, adminAuth, adminDb } =
    getFirebaseAdmin();

  assert.equal(
    adminApp.options.projectId,
    'demo-tabstartup'
  );

  const uid = 'activation-test-' + randomUUID();
  const email = uid + '@example.com';

  const identity = adminDb
    .collection('accountIdentities').doc(uid);

  const startup = adminDb
    .collection('users').doc(uid);

  const activation = adminDb
    .collection('accountActivations').doc(uid);

  let passed = 0;
  let authCreated = false;

  function pass(name) {
    passed++;
    console.log('PASS: ' + name);
  }

  async function expectAccess(allowed, status) {
    const result =
      await resolveAccountAuthorization(uid);

    assert.equal(result.portals.startup.allowed, allowed);

    if (status) {
      assert.equal(result.startupActivationStatus, status);
    }
  }

  try {
    process.env.PHONE_OTP_ENABLED = 'false';
    process.env.PHONE_OTP_REQUIRED_FOR_ACTIVATION = 'false';

    const policy = getAccountActivationPolicy();

    assert.equal(policy.emailVerificationRequired, true);
    assert.equal(policy.phoneVerificationEnabled, false);
    assert.equal(policy.phoneVerificationRequired, false);
    pass('SMS disabled by default');

    assert.equal(
      resolveActivationStatus(false, false, policy),
      'pending_email_verification'
    );
    pass('Email verification mandatory');

    assert.equal(
      resolveActivationStatus(true, false, policy),
      'activated'
    );
    pass('Email-only activation policy');

    process.env.PHONE_OTP_REQUIRED_FOR_ACTIVATION = 'true';

    assert.throws(
      getAccountActivationPolicy,
      /INVALID_PHONE_VERIFICATION_POLICY/
    );
    pass('Invalid SMS policy rejected');

    process.env.PHONE_OTP_ENABLED = 'true';

    assert.throws(
      getAccountActivationPolicy,
      /PHONE_OTP_PROVIDER_NOT_CONFIGURED/
    );
    pass('Unconfigured SMS provider blocked');

    process.env.PHONE_OTP_ENABLED = 'false';
    process.env.PHONE_OTP_REQUIRED_FOR_ACTIVATION = 'false';

    await adminAuth.createUser({
      uid,
      email,
      password: 'LocalTestPassword123!',
      displayName: 'Activation Test',
    });

    authCreated = true;

    await createSignupProfile(uid, {
      fullName: 'Activation Test',
      email,
      phoneNumber: '+8801712345678',
      role: 'founder',
      referralCode: null,
    });

    await expectAccess(false, 'pending_email_verification');
    pass('Pending signup dashboard access blocked');

    const original = (await activation.get()).data();

    await activation.delete();

    await expectAccess(false, 'invalid');
    pass('Missing activation record cannot bypass gate');

    await activation.set(original);

    await activation.update({
      email: 'wrong@example.com',
    });

    await expectAccess(false, 'invalid');
    pass('Activation email mismatch blocked');

    await activation.set(original);

    await activation.update({
      authCreationTime: original.authCreationTime - 1000,
    });

    await expectAccess(false, 'invalid');
    pass('Auth lifecycle mismatch blocked');

    await activation.set(original);

    await activation.update({
      status: 'activated',
    });

    await expectAccess(false, 'invalid');
    pass('Incomplete activation record blocked');

    const now = Timestamp.now();

    await activation.set({
      ...original,
      status: 'pending_phone_verification',
      emailVerifiedAt: now,
      updatedAt: now,
    });

    await expectAccess(false, 'pending_phone_verification');
    pass('Pending phone activation blocked');

    // Trusted emulator fixture, not actual OTP delivery.
    await activation.update({
      status: 'activated',
      activatedAt: now,
    });

    await expectAccess(true, 'activated');
    pass('Valid activated account allowed');

    await identity.update({ status: 'suspended' });

    await expectAccess(false);
    pass('Suspended activated account blocked');

    await identity.update({ status: 'active' });

    await expectAccess(true, 'activated');
    pass('Restored activated account allowed');

    console.log('TOTAL PASSED:', passed);

  } finally {
    const codes = await adminDb
      .collection('referralCodes')
      .where('ownerUid', '==', uid)
      .get();

    const batch = adminDb.batch();

    for (const ref of [identity, startup, activation]) {
      batch.delete(ref);
    }

    for (const code of codes.docs) {
      batch.delete(code.ref);
    }

    await batch.commit();

    if (authCreated) {
      await adminAuth.deleteUser(uid);
    }

    await deleteApp(adminApp);

    console.log('CLEANUP: Activation fixtures removed');
  }
}

main().catch(error => {
  console.error('FAILED:', error);
  process.exitCode = 1;
});
