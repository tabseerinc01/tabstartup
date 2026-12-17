const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

assert.equal(process.env.GCLOUD_PROJECT, 'demo-tabstartup');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080');
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099');
assert.notEqual(process.env.VERCEL, '1');

require('./identity-runtime-loader.cjs');

const {
  listPublicEvents,
  getPublicEventBySlug,
} = require('../src/services/public-event.service.ts');

const {
  getFirebaseAdmin,
} = require('../src/firebase/admin.ts');

const {
  deleteApp,
} = require('firebase-admin/app');

const {
  EVENT_COLLECTIONS: C,
} = require('../src/lib/event-types.ts');

const rootRoute = require(
  '../src/app/api/control/events/route.ts'
);

const eventRoute = require(
  '../src/app/api/control/events/[eventId]/route.ts'
);

const ticketRoute = require(
  '../src/app/api/control/events/[eventId]/tickets/route.ts'
);

const publishRoute = require(
  '../src/app/api/control/events/[eventId]/publish/route.ts'
);

const {
  adminApp,
  adminAuth,
  adminDb,
} = getFirebaseAdmin();

assert.equal(
  adminApp.options.projectId,
  'demo-tabstartup',
  'STOP: Unexpected Firebase project.'
);

const prefix =
  'event-promo-integration-' + randomUUID();

const slug = prefix;

const createdUsers = [];
const createdEvents = new Set();

let passed = 0;

function pass(name) {
  passed++;

  console.log(
    'PASS ' + passed + ': ' + name
  );
}

async function createAccount(role) {
  const uid = prefix + '-' + role;

  const email =
    uid + '@example.test';

  const password =
    'LocalTest-' + randomUUID();

  await adminAuth.createUser({
    uid,
    email,
    password,
    emailVerified: true,
  });

  createdUsers.push(uid);

  await adminDb
    .collection('users')
    .doc(uid)
    .set({
      uid,
      email,
      role,
      roles: [role],
      status: 'active',
    });

  const response = await fetch(
    'http://127.0.0.1:9099/' +
    'identitytoolkit.googleapis.com/v1/' +
    'accounts:signInWithPassword?key=demo-key',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email,
        password,
        returnSecureToken: true,
      }),
    }
  );

  const result = await response.json();

  assert.equal(response.status, 200);
  assert.ok(result.idToken);

  return {
    uid,
    token: result.idToken,
  };
}

async function request(
  handler,
  method,
  token,
  options = {}
) {
  const headers = {};

  if (token) {
    headers.Authorization =
      'Bearer ' + token;
  }

  if (options.revision !== undefined) {
    headers['X-Event-Revision'] =
      String(options.revision);
  }

  if (options.body !== undefined) {
    headers['Content-Type'] =
      'application/json';
  }

  const req = new Request(
    'http://localhost/api/control/events' +
    (options.eventId
      ? '/' + options.eventId
      : ''),
    {
      method,
      headers,
      ...(options.body !== undefined
        ? {
            body: JSON.stringify(options.body),
          }
        : {}),
    }
  );

  const response = await handler(
    req,
    {
      params: Promise.resolve({
        eventId: options.eventId,
      }),
    }
  );

  return {
    status: response.status,
    body: await response.json(),
  };
}

function success(result, status = 200) {
  assert.equal(
    result.status,
    status,
    JSON.stringify(result.body)
  );

  assert.equal(
    result.body.success,
    true
  );

  return result.body.data;
}

function failure(result, status) {
  assert.equal(
    result.status,
    status,
    JSON.stringify(result.body)
  );

  assert.equal(
    result.body.success,
    false
  );
}


const { NextRequest } = require("next/server");
const { createHash } = require("node:crypto");
const { PAYMENT_COLLECTIONS: P } = require("../src/lib/payment-types.ts");
const registrationControl = require("../src/app/api/control/events/[eventId]/registration/route.ts");
const registrationRoute = require("../src/app/api/events/registrations/route.ts");
const guestRoute = require("../src/app/api/events/guest-session/route.ts");
const orderRoute = require("../src/app/api/events/orders/[orderId]/route.ts");

let settingsRef = null;
let originalSettings = null;
let settingsTouched = false;

async function main() {
  const admin = await createAccount('admin');
  const founder = await createAccount('founder');

  process.env.BKASH_MANUAL_PAYMENTS_ENABLED = 'true';
  process.env.TABEDGE_PAYMENTS_ENABLED = 'true';

  const { Timestamp } = require('firebase-admin/firestore');
  const { PAYMENT_SCHEMA_VERSION } = require('../src/lib/payment-types.ts');

  settingsRef = adminDb
    .collection(P.providerSettings)
    .doc('bkash_manual');

  const previousSettings = await settingsRef.get();

  originalSettings = previousSettings.exists
    ? previousSettings.data()
    : null;

  const settingsNow = Timestamp.now();

  settingsTouched = true;

  await settingsRef.set({
    schemaVersion: PAYMENT_SCHEMA_VERSION,
    provider: 'bkash_manual',
    currency: 'BDT',
    enabled: true,
    receivingNumber: '01800000001',
    accountType: 'personal',
    configVersion: 1,
    createdAt: settingsNow,
    updatedAt: settingsNow,
    updatedByUid: admin.uid,
  });

  console.log('PASS: Emulator bKash configuration ready');
  const now = Date.now();

  const draft = {
    title: 'Integration Test Startup Summit',
    slug,
    category: 'conference',
    shortDescription:
      'Local emulator integration event.',
    description:
      'Temporary event for integration testing.',
    bannerUrl: null,
    mode: 'online',
    visibility: 'public',
    registrationType: 'mixed',
    timezone: 'Asia/Dhaka',

    startsAtMs:
      now + 7 * 86400000,

    endsAtMs:
      now + 7 * 86400000 + 7200000,

    registrationOpensAtMs: now,

    registrationClosesAtMs:
      now + 6 * 86400000,

    capacity: {
      online: 100,
      offline: 0,
    },

    maxTicketsPerOrder: 5,
    allowGuestRegistration: true,
    venue: null,

    privateDetails: {
      meetingProvider: 'zoom',
      meetingUrl:
        'https://example.test/private-meeting',
      meetingId: 'private-meeting-id',
      meetingPasscode: 'private-passcode',
      privateParticipantInstructions:
        'Private instructions for confirmed participants.',
    },

    terms: 'Test event terms.',
    refundPolicy: 'Test refund policy.',
  };


  const freeTicket = {
    name: 'Free Admission',
    description: 'Free event access.',
    benefits: ['Event access'],
    attendanceMode: 'online',
    pricingType: 'free',

    price: {
      usdAmountMinor: 0,
      bdtAmountMinor: 0,
    },

    capacity: 2,
    maxPerOrder: 2,
    status: 'active',
    sortOrder: 0,
    salesStartAtMs: null,
    salesEndAtMs: null,
  };

  const paidTicket = {
    ...freeTicket,
    name: 'Premium Admission',
    pricingType: 'paid',

    price: {
      usdAmountMinor: 1500,
      bdtAmountMinor: 180000,
    },

    capacity: 80,
    maxPerOrder: 2,
    sortOrder: 1,

    salesEndAtMs:
      now + 6 * 86400000,
  };



  const created = success(
    await request(
      rootRoute.POST,
      'POST',
      admin.token,
      { body: draft }
    ),
    201
  );

  const eventId = created.event.eventId;

  createdEvents.add(eventId);

  success(
    await request(
      ticketRoute.PUT,
      'PUT',
      admin.token,
      {
        eventId,
        revision: created.event.updatedAt,
        body: [freeTicket, paidTicket],
      }
    )
  );

  const latest = success(
    await request(
      eventRoute.GET,
      'GET',
      admin.token,
      { eventId }
    )
  );

  let event = success(
    await request(
      publishRoute.POST,
      'POST',
      admin.token,
      {
        eventId,
        revision: latest.event.updatedAt,
      }
    )
  );

  assert.equal(
    event.registrationStatus,
    'not_open'
  );

  pass('Isolated event published');

  const control = (
    status,
    token = admin.token,
    revision = event.updatedAt
  ) => request(
    registrationControl.POST,
    'POST',
    token,
    {
      eventId,
      revision,
      body: {
        registrationStatus: status,
      },
    }
  );

  async function publicStatus(expected) {
    const snapshot = await adminDb
      .collection(C.publicEvents)
      .doc(eventId)
      .get();

    assert.equal(
      snapshot.data().registrationStatus,
      expected
    );
  }

  failure(
    await control('open', founder.token),
    403
  );

  pass('Non-admin registration control rejected');

  process.env.EVENT_REGISTRATION_ENABLED = 'false';

  failure(
    await control('open'),
    409
  );

  process.env.EVENT_REGISTRATION_ENABLED = 'true';

  pass('Disabled registration cannot be opened');

  const oldRevision = event.updatedAt;

  event = success(
    await control('open')
  );

  assert.equal(event.registrationStatus, 'open');

  await publicStatus('open');

  pass('Registration opened with public projection');

  failure(
    await control(
      'paused',
      admin.token,
      oldRevision
    ),
    409
  );

  pass('Stale registration revision rejected');

  const details = await getPublicEventBySlug(slug);

  assert.ok(details);

  const ticketSnapshot = await adminDb
    .collection(C.ticketTypes)
    .where('eventId', '==', eventId)
    .get();

  const freeId = ticketSnapshot.docs.find(
    doc => doc.data().pricingType === 'free'
  ).id;

  const paidId = ticketSnapshot.docs.find(
    doc => doc.data().pricingType === 'paid'
  ).id;

  const origin = 'http://localhost:3000';

  async function publicRequest(
    handler,
    method,
    path,
    {
      token,
      cookie,
      body,
      orderId,
      requestOrigin = origin,
    } = {}
  ) {
    const headers = {
      Origin: requestOrigin,
      'Sec-Fetch-Site': 'same-origin',
    };

    if (token) {
      headers.Authorization = 'Bearer ' + token;
    }

    if (cookie) {
      headers.Cookie = cookie;
    }

    if (body !== undefined) {
      headers['Content-Type'] =
        'application/json';
    }

    const response = await handler(
      new NextRequest(origin + path, {
        method,
        headers,
        ...(body !== undefined
          ? { body: JSON.stringify(body) }
          : {}),
      }),
      {
        params: Promise.resolve({ orderId }),
      }
    );

    return {
      status: response.status,
      body: await response.json(),
      cookie: response.headers.get('set-cookie'),
    };
  }

  async function guestSession() {
    const result = await publicRequest(
      guestRoute.POST,
      'POST',
      '/api/events/guest-session'
    );

    success(result);

    assert.ok(result.cookie);

    return result.cookie.split(';')[0];
  }

  const guest = await guestSession();
  const otherGuest = await guestSession();

  assert.notEqual(guest, otherGuest);

  pass('Independent signed guest sessions created');

  const hash = value =>
    createHash('sha256')
      .update(value, 'utf8')
      .digest('hex');

  const founderEmail =
    founder.uid + '@example.test';

  const guestEmail =
    prefix + '-guest@example.test';

  function payload(
    ticketTypeId,
    currency,
    amount,
    email = guestEmail,
    quantity = 1
  ) {
    return {
      eventSlug: slug,
      ticketTypeId,
      quantity,
      currency,
      purchaserEmail: email,
      participants: Array.from(
        { length: quantity },
        (_, index) => ({
          fullName: 'Test Participant ' + index,
          email,
          phone: null,
          whatsappNumber: '+8801712345678',
          organization: null,
          designation: null,
        })
      ),
      acceptedTerms: true,
      termsHash: hash(draft.terms),
      refundPolicyHash: hash(draft.refundPolicy),
      expectedUnitAmountMinor: amount,
      idempotencyKey: randomUUID(),
    };
  }

  const register = (
    body,
    access = { cookie: guest }
  ) => publicRequest(
    registrationRoute.POST,
    'POST',
    '/api/events/registrations',
    { ...access, body }
  );

  const readOrder = (
    orderId,
    access = { cookie: guest }
  ) => publicRequest(
    orderRoute.GET,
    'GET',
    '/api/events/orders/' + orderId,
    { ...access, orderId }
  );

  async function inventory(ticketId) {
    const snapshot = await adminDb
      .collection(C.inventory)
      .doc(ticketId)
      .get();

    return snapshot.data();
  }

  const promoRoute = require(
    '../src/app/api/control/events/[eventId]/promos/route.ts'
  );

  const promoQuoteRoute = require(
    '../src/app/api/events/promos/validate/route.ts'
  );

  const promoPayload = {
    code: 'SAVE50',
    discount: {
      type: 'percentage',
      percentage: 50,
    },
    ticketTypeIds: [paidId],
    active: true,
    maxUses: 10,
    startsAtMs: null,
    expiresAtMs: null,
  };

  const createPromo = (
    body,
    token = admin.token
  ) => request(
    promoRoute.POST,
    'POST',
    token,
    { eventId, body }
  );

  failure(
    await createPromo(promoPayload, founder.token),
    403
  );

  pass('Non-admin promo creation rejected');

  const promo = success(
    await createPromo(promoPayload),
    201
  );

  assert.equal(promo.code, 'SAVE50');
  assert.equal(promo.reservedUses, 0);
  assert.equal(promo.consumedUses, 0);
  assert.equal(promo.maxUses, 10);

  pass('Admin percentage promo created');

  failure(
    await createPromo(promoPayload),
    409
  );

  pass('Duplicate promo code rejected');

  failure(
    await createPromo({
      ...promoPayload,
      code: 'INVALID101',
      discount: {
        type: 'percentage',
        percentage: 101,
      },
    }),
    400
  );

  pass('Percentage above 100 rejected');

  failure(
    await createPromo({
      ...promoPayload,
      code: 'INVALIDFREE',
      ticketTypeIds: [freeId],
    }),
    400
  );

  pass('Promo assignment to free ticket rejected');

  failure(
    await request(
      promoRoute.GET,
      'GET',
      founder.token,
      { eventId }
    ),
    403
  );

  pass('Non-admin promo listing rejected');

  const promos = success(
    await request(
      promoRoute.GET,
      'GET',
      admin.token,
      { eventId }
    )
  );

  assert.ok(Array.isArray(promos));
  assert.ok(promos.some(item => item.code === 'SAVE50'));

  pass('Admin promo listing verified');

  const quotePromo = (
    code,
    quantity = 1,
    overrides = {}
  ) => publicRequest(
    promoQuoteRoute.POST,
    'POST',
    '/api/events/promos/validate',
    {
      cookie: guest,
      body: {
        eventSlug: slug,
        ticketTypeId: paidId,
        currency: 'BDT',
        quantity,
        expectedUnitAmountMinor: 180000,
        promoCode: code,
        ...overrides,
      },
    }
  );

  const percentageQuote = success(
    await quotePromo('save50', 2)
  );

  assert.equal(percentageQuote.code, 'SAVE50');
  assert.equal(percentageQuote.currency, 'BDT');
  assert.equal(percentageQuote.quantity, 2);
  assert.equal(
    percentageQuote.originalUnitAmountMinor,
    180000
  );
  assert.equal(
    percentageQuote.originalTotalAmountMinor,
    360000
  );
  assert.equal(
    percentageQuote.discountAmountMinor,
    180000
  );
  assert.equal(
    percentageQuote.payableAmountMinor,
    180000
  );

  pass('Percentage quote calculated per ticket');

  success(
    await createPromo({
      ...promoPayload,
      code: 'FIXED300',
      discount: {
        type: 'fixed',
        bdtAmountMinor: 30000,
        usdAmountMinor: 300,
      },
    }),
    201
  );

  const fixedQuote = success(
    await quotePromo('FIXED300', 2)
  );

  assert.equal(
    fixedQuote.discountAmountMinor,
    60000
  );
  assert.equal(
    fixedQuote.payableAmountMinor,
    300000
  );

  pass('Fixed discount calculated per ticket');

  success(
    await createPromo({
      ...promoPayload,
      code: 'FREE100',
      discount: {
        type: 'percentage',
        percentage: 100,
      },
      maxUses: 2,
    }),
    201
  );

  const freeQuote = success(
    await quotePromo('FREE100', 2)
  );

  assert.equal(
    freeQuote.discountAmountMinor,
    360000
  );
  assert.equal(freeQuote.payableAmountMinor, 0);

  pass('100 percent discount produces zero payable');

  failure(
    await quotePromo('UNKNOWNCODE'),
    409
  );

  pass('Unknown promo code rejected');

  success(
    await createPromo({
      ...promoPayload,
      code: 'INACTIVE50',
      active: false,
    }),
    201
  );

  failure(
    await quotePromo('INACTIVE50'),
    409
  );

  pass('Inactive promo rejected');

  success(
    await createPromo({
      ...promoPayload,
      code: 'FUTURE50',
      startsAtMs: Date.now() + 86400000,
    }),
    201
  );

  failure(
    await quotePromo('FUTURE50'),
    409
  );

  pass('Future promo rejected');

  const promoAfterQuotes = (
    await adminDb
      .collection(C.promoCodes)
      .doc(promo.promoCodeId)
      .get()
  ).data();

  assert.equal(promoAfterQuotes.reservedUses, 0);
  assert.equal(promoAfterQuotes.consumedUses, 0);

  pass('Promo quotes do not consume usage');

  async function promoRecord(code) {
    const snapshot = await adminDb
      .collection(C.promoCodes)
      .where('eventId', '==', eventId)
      .get();

    const record = snapshot.docs.find(
      doc => doc.data().code === code
    );

    assert.ok(record, 'Missing promo: ' + code);

    return record.data();
  }

  function discountedPayload(code, quantity, payable) {
    return {
      ...payload(
        paidId,
        'BDT',
        180000,
        guestEmail,
        quantity
      ),
      promoCode: code,
      expectedPayableAmountMinor: payable,
    };
  }

  const beforeFreePromo = await inventory(paidId);

  const freePromoPayload =
    discountedPayload('FREE100', 2, 0);

  const freePromoOrder = success(
    await register(freePromoPayload),
    201
  );

  assert.equal(freePromoOrder.status, 'confirmed');
  assert.equal(freePromoOrder.paymentRequired, false);
  assert.equal(freePromoOrder.totalAmountMinor, 0);

  pass('100 percent promo confirms without payment');

  const savedFreePromoOrder = (
    await adminDb.collection(C.orders)
      .doc(freePromoOrder.orderId).get()
  ).data();

  assert.equal(savedFreePromoOrder.paymentOrderId, null);
  assert.equal(savedFreePromoOrder.promoDiscount.code, 'FREE100');
  assert.equal(
    savedFreePromoOrder.promoDiscount.originalTotalAmountMinor,
    360000
  );
  assert.equal(
    savedFreePromoOrder.promoDiscount.discountAmountMinor,
    360000
  );

  pass('Zero payment order preserves original price snapshot');

  const freePromoTickets = await adminDb
    .collection(C.tickets)
    .where('orderId', '==', freePromoOrder.orderId)
    .get();

  assert.equal(freePromoTickets.size, 2);

  const afterFreePromo = await inventory(paidId);

  assert.equal(
    afterFreePromo.issuedQuantity,
    beforeFreePromo.issuedQuantity + 2
  );

  assert.equal(
    afterFreePromo.reservedQuantity,
    beforeFreePromo.reservedQuantity
  );

  pass('100 percent promo issues two tickets atomically');

  const consumedPromo = await promoRecord('FREE100');

  assert.equal(consumedPromo.reservedUses, 0);
  assert.equal(consumedPromo.consumedUses, 2);
  assert.equal(
    consumedPromo.consumedDiscountMinor.BDT,
    360000
  );

  pass('Promo usage consumed per ticket');

  const freePromoRedemption = (
    await adminDb.collection(C.promoRedemptions)
      .doc(freePromoOrder.orderId).get()
  ).data();

  assert.equal(freePromoRedemption.status, 'consumed');
  assert.equal(freePromoRedemption.quantity, 2);

  pass('Zero payment redemption recorded as consumed');

  const freePromoReplay = success(
    await register(freePromoPayload)
  );

  assert.equal(
    freePromoReplay.orderId,
    freePromoOrder.orderId
  );
  assert.equal(freePromoReplay.replayed, true);
  assert.equal(
    (await promoRecord('FREE100')).consumedUses,
    2
  );
  assert.equal(
    (await inventory(paidId)).issuedQuantity,
    afterFreePromo.issuedQuantity
  );

  pass('Promo registration replay does not consume twice');

  failure(
    await quotePromo('FREE100'),
    409
  );

  failure(
    await register(
      discountedPayload('FREE100', 1, 0)
    ),
    409
  );

  pass('Exhausted promo rejected by quote and registration');

  failure(
    await register(
      discountedPayload('SAVE50', 1, 1)
    ),
    409
  );

  assert.equal(
    (await promoRecord('SAVE50')).reservedUses,
    0
  );

  pass('Manipulated payable amount rejected');

  const beforePaidPromo = await inventory(paidId);

  const paidPromoPayload =
    discountedPayload('SAVE50', 2, 180000);

  const paidPromoOrder = success(
    await register(paidPromoPayload),
    201
  );

  assert.equal(paidPromoOrder.status, 'awaiting_payment');
  assert.equal(paidPromoOrder.paymentRequired, true);
  assert.equal(paidPromoOrder.provider, 'bkash_manual');
  assert.equal(paidPromoOrder.totalAmountMinor, 180000);

  pass('Discounted paid registration created');

  const savedPaidPromoOrder = (
    await adminDb.collection(C.orders)
      .doc(paidPromoOrder.orderId).get()
  ).data();

  assert.equal(
    savedPaidPromoOrder.items[0].unitAmountMinor,
    180000
  );

  assert.equal(
    savedPaidPromoOrder.items[0].totalAmountMinor,
    180000
  );

  assert.equal(
    savedPaidPromoOrder.promoDiscount.originalTotalAmountMinor,
    360000
  );

  assert.equal(
    savedPaidPromoOrder.promoDiscount.discountAmountMinor,
    180000
  );

  assert.equal(
    savedPaidPromoOrder.promoDiscount.payableAmountMinor,
    180000
  );

  pass('Paid order preserves original and discounted amounts');

  assert.ok(savedPaidPromoOrder.paymentOrderId);

  const paidPromoPayment = (
    await adminDb.collection(P.orders)
      .doc(savedPaidPromoOrder.paymentOrderId).get()
  ).data();

  assert.ok(paidPromoPayment);
  assert.equal(paidPromoPayment.currency, 'BDT');

  pass('Discounted order creates BDT payment order');

  const reservedPromo = await promoRecord('SAVE50');

  assert.equal(reservedPromo.reservedUses, 2);
  assert.equal(reservedPromo.consumedUses, 0);
  assert.equal(
    reservedPromo.reservedDiscountMinor.BDT,
    180000
  );

  pass('Pending payment reserves promo usage per ticket');

  const paidPromoRedemption = (
    await adminDb.collection(C.promoRedemptions)
      .doc(paidPromoOrder.orderId).get()
  ).data();

  assert.equal(paidPromoRedemption.status, 'reserved');
  assert.equal(paidPromoRedemption.quantity, 2);

  pass('Paid promo redemption reserved');

  const afterPaidPromo = await inventory(paidId);

  assert.equal(
    afterPaidPromo.reservedQuantity,
    beforePaidPromo.reservedQuantity + 2
  );

  assert.equal(
    afterPaidPromo.issuedQuantity,
    beforePaidPromo.issuedQuantity
  );

  pass('Pending payment reserves inventory without issuing tickets');

  const paidPromoReplay = success(
    await register(paidPromoPayload)
  );

  assert.equal(
    paidPromoReplay.orderId,
    paidPromoOrder.orderId
  );

  assert.equal(paidPromoReplay.replayed, true);

  assert.equal(
    (await promoRecord('SAVE50')).reservedUses,
    2
  );

  assert.equal(
    (await inventory(paidId)).reservedQuantity,
    afterPaidPromo.reservedQuantity
  );

  pass('Paid promo replay does not reserve twice');

  const {
    getEventBkashPaymentInstructions,
  } = require(
    '../src/services/payments/bkash-manual-provider.service.ts'
  );

  const {
    submitEventBkashPayment,
  } = require(
    '../src/services/payments/bkash-manual-submission.service.ts'
  );

  const {
    decideAdminBkashPayment,
  } = require(
    '../src/services/payments/bkash-admin-decision.service.ts'
  );

  async function readRecord(collection, id) {
    const snapshot = await adminDb
      .collection(collection).doc(id).get();

    assert.ok(snapshot.exists, collection + '/' + id);

    return snapshot.data();
  }

  const senderNumber = '01700000001';
  const receivingNumber = '01800000001';

  const founderAccess = {
    idToken: founder.token,
    guestSessionSecret: null,
  };

  async function newDiscountedPaidOrder(
    code = 'SAVE50',
    quantity = 1,
    payable = 90000
  ) {
    const result = success(
      await register({
        ...payload(
          paidId,
          'BDT',
          180000,
          founderEmail,
          quantity
        ),
        promoCode: code,
        expectedPayableAmountMinor: payable,
      }, { token: founder.token }),
      201
    );

    const order = await readRecord(
      C.orders,
      result.orderId
    );

    const paymentOrder = await readRecord(
      P.orders,
      order.paymentOrderId
    );

    assert.equal(paymentOrder.amountMinor, payable);

    return {
      orderId: result.orderId,
      paymentOrderId: order.paymentOrderId,
      paymentId: paymentOrder.activePaymentId,
      reservationId: order.reservationId,
    };
  }

  async function submitDiscountedPayment(order) {
    const trxId = randomUUID()
      .replace(/-/g, '')
      .toUpperCase()
      .slice(0, 12);

    await getEventBkashPaymentInstructions(
      order.orderId,
      founderAccess
    );

    await submitEventBkashPayment(
      order.orderId,
      founderAccess,
      {
        senderNumber,
        transactionId: trxId,
      }
    );

    return trxId;
  }

  function promoApproval(trxId, amountMinor) {
    return {
      decision: 'approve',
      confirmedFundsReceived: true,
      verifiedAmountMinor: amountMinor,
      verifiedTransactionId: trxId,
      verifiedSenderNumber: senderNumber,
      verifiedReceivingNumber: receivingNumber,
      reason: 'Emulator verified discounted payment',
    };
  }

  assert.equal(paidPromoPayment.amountMinor, 180000);

  const approvalOrder =
    await newDiscountedPaidOrder();

  const approvalTrx =
    await submitDiscountedPayment(approvalOrder);

  const approvalPayment = await readRecord(
    P.payments,
    approvalOrder.paymentId
  );

  assert.equal(approvalPayment.amountMinor, 90000);
  assert.equal(
    approvalPayment.status,
    'pending_verification'
  );

  pass('bKash payment uses discounted payable amount');

  const promoBeforeApproval =
    await promoRecord('SAVE50');

  await assert.rejects(
    decideAdminBkashPayment(
      admin.token,
      approvalOrder.paymentId,
      promoApproval(approvalTrx, 180000)
    )
  );

  assert.equal(
    (await promoRecord('SAVE50')).reservedUses,
    promoBeforeApproval.reservedUses
  );

  pass('Approval with incorrect original amount rejected');

  const inventoryBeforeApproval =
    await inventory(paidId);

  await decideAdminBkashPayment(
    admin.token,
    approvalOrder.paymentId,
    promoApproval(approvalTrx, 90000)
  );

  assert.equal(
    (await readRecord(
      P.payments,
      approvalOrder.paymentId
    )).status,
    'succeeded'
  );

  assert.equal(
    (await readRecord(
      C.orders,
      approvalOrder.orderId
    )).status,
    'fulfilled'
  );

  pass('Discounted bKash payment approved successfully');

  const promoAfterApproval =
    await promoRecord('SAVE50');

  assert.equal(
    promoAfterApproval.reservedUses,
    promoBeforeApproval.reservedUses - 1
  );

  assert.equal(
    promoAfterApproval.consumedUses,
    promoBeforeApproval.consumedUses + 1
  );

  assert.equal(
    promoAfterApproval.reservedDiscountMinor.BDT,
    promoBeforeApproval.reservedDiscountMinor.BDT - 90000
  );

  assert.equal(
    promoAfterApproval.consumedDiscountMinor.BDT,
    promoBeforeApproval.consumedDiscountMinor.BDT + 90000
  );

  assert.equal(
    (await readRecord(
      C.promoRedemptions,
      approvalOrder.orderId
    )).status,
    'consumed'
  );

  pass('Approval converts reserved promo usage to consumed');

  const inventoryAfterApproval =
    await inventory(paidId);

  assert.equal(
    inventoryAfterApproval.reservedQuantity,
    inventoryBeforeApproval.reservedQuantity - 1
  );

  assert.equal(
    inventoryAfterApproval.issuedQuantity,
    inventoryBeforeApproval.issuedQuantity + 1
  );

  assert.equal(
    (await adminDb.collection(C.tickets)
      .where('orderId', '==', approvalOrder.orderId)
      .get()).size,
    1
  );

  pass('Discounted payment approval issues exactly one ticket');

  const {
    expireBkashPaymentReview,
  } = require(
    '../src/services/payments/bkash-review-expiry.service.ts'
  );

  const {
    decideAdminBkashRecovery,
  } = require(
    '../src/services/payments/bkash-recovery-decision.service.ts'
  );

  const {
    getAdminBkashRecoveryDetails,
  } = require(
    '../src/services/payments/bkash-recovery-admin-details.service.ts'
  );

  const expiryOrder =
    await newDiscountedPaidOrder();

  const expiryTrx =
    await submitDiscountedPayment(expiryOrder);

  const earlyExpiry =
    await expireBkashPaymentReview(
      expiryOrder.paymentId
    );

  assert.equal(earlyExpiry.status, 'not_due');

  pass('Active discounted payment cannot expire early');

  const expirySubmission = await readRecord(
    P.manualSubmissions,
    expiryOrder.paymentId
  );

  const elapsedDeadlineMs =
    expirySubmission.submittedAt.toMillis() + 1;

  const waitMs = Math.max(
    0,
    elapsedDeadlineMs - Date.now() + 20
  );

  if (waitMs > 0) {
    await new Promise(
      resolve => setTimeout(resolve, waitMs)
    );
  }

  const elapsedDeadline =
    Timestamp.fromMillis(elapsedDeadlineMs);

  const expiryBatch = adminDb.batch();

  expiryBatch.update(
    adminDb.collection(P.manualSubmissions)
      .doc(expiryOrder.paymentId),
    { reviewDeadlineAt: elapsedDeadline }
  );

  expiryBatch.update(
    adminDb.collection(C.reservations)
      .doc(expiryOrder.reservationId),
    { reviewDeadlineAt: elapsedDeadline }
  );

  await expiryBatch.commit();

  const promoBeforeExpiry =
    await promoRecord('SAVE50');

  const inventoryBeforeExpiry =
    await inventory(paidId);

  const expiryResult =
    await expireBkashPaymentReview(
      expiryOrder.paymentId
    );

  assert.equal(expiryResult.status, 'expired');
  assert.equal(expiryResult.inventoryReleased, true);

  const promoAfterExpiry =
    await promoRecord('SAVE50');

  assert.equal(
    promoAfterExpiry.reservedUses,
    promoBeforeExpiry.reservedUses - 1
  );

  assert.equal(
    promoAfterExpiry.consumedUses,
    promoBeforeExpiry.consumedUses
  );

  assert.equal(
    promoAfterExpiry.reservedDiscountMinor.BDT,
    promoBeforeExpiry.reservedDiscountMinor.BDT - 90000
  );

  assert.equal(
    (await readRecord(
      C.promoRedemptions,
      expiryOrder.orderId
    )).status,
    'released'
  );

  pass('Expired payment releases reserved promo usage');

  const inventoryAfterExpiry =
    await inventory(paidId);

  assert.equal(
    inventoryAfterExpiry.reservedQuantity,
    inventoryBeforeExpiry.reservedQuantity - 1
  );

  assert.equal(
    inventoryAfterExpiry.issuedQuantity,
    inventoryBeforeExpiry.issuedQuantity
  );

  pass('Expired discounted payment releases inventory');

  const repeatedPromoExpiry =
    await expireBkashPaymentReview(
      expiryOrder.paymentId
    );

  assert.equal(
    repeatedPromoExpiry.inventoryReleased,
    false
  );

  assert.equal(
    (await promoRecord('SAVE50')).reservedUses,
    promoAfterExpiry.reservedUses
  );

  pass('Repeated expiry cannot release promo twice');

  const recoveryDetails =
    await getAdminBkashRecoveryDetails(
      admin.token,
      expiryOrder.paymentId
    );

  assert.equal(recoveryDetails.canApprove, true);

  const recoveryResult =
    await decideAdminBkashRecovery(
      admin.token,
      expiryOrder.paymentId,
      promoApproval(expiryTrx, 90000)
    );

  assert.equal(recoveryResult.status, 'approved');

  const promoAfterRecovery =
    await promoRecord('SAVE50');

  assert.equal(
    promoAfterRecovery.reservedUses,
    promoAfterExpiry.reservedUses
  );

  assert.equal(
    promoAfterRecovery.consumedUses,
    promoAfterExpiry.consumedUses + 1
  );

  assert.equal(
    promoAfterRecovery.consumedDiscountMinor.BDT,
    promoAfterExpiry.consumedDiscountMinor.BDT + 90000
  );

  assert.equal(
    (await readRecord(
      C.promoRedemptions,
      expiryOrder.orderId
    )).status,
    'consumed'
  );

  pass('Recovery consumes released promo using original discount');

  assert.equal(
    (await inventory(paidId)).issuedQuantity,
    inventoryAfterExpiry.issuedQuantity + 1
  );

  assert.equal(
    (await adminDb.collection(C.tickets)
      .where('orderId', '==', expiryOrder.orderId)
      .get()).size,
    1
  );

  pass('Discounted recovery issues exactly one ticket');

  await assert.rejects(
    decideAdminBkashRecovery(
      admin.token,
      expiryOrder.paymentId,
      promoApproval(expiryTrx, 90000)
    )
  );

  assert.equal(
    (await promoRecord('SAVE50')).consumedUses,
    promoAfterRecovery.consumedUses
  );

  pass('Duplicate recovery cannot consume promo twice');

  success(
    await createPromo({
      ...promoPayload,
      code: 'RACE100',
      discount: {
        type: 'percentage',
        percentage: 100,
      },
      maxUses: 1,
    }),
    201
  );

  const inventoryBeforeRace =
    await inventory(paidId);

  const raceResults = await Promise.all([
    register(
      discountedPayload('RACE100', 1, 0)
    ),
    register(
      discountedPayload('RACE100', 1, 0),
      { cookie: otherGuest }
    ),
  ]);

  const successfulRace = raceResults.filter(
    result => result.status === 201
  );

  const rejectedRace = raceResults.filter(
    result => result.status === 409
  );

  assert.equal(successfulRace.length, 1);
  assert.equal(rejectedRace.length, 1);

  const raceOrder = success(
    successfulRace[0],
    201
  );

  failure(rejectedRace[0], 409);

  pass('Concurrent registrations cannot exceed promo limit');

  const racePromo = await promoRecord('RACE100');

  assert.equal(racePromo.reservedUses, 0);
  assert.equal(racePromo.consumedUses, 1);
  assert.equal(
    racePromo.consumedDiscountMinor.BDT,
    180000
  );

  pass('Concurrent promo counters remain consistent');

  const raceInventory = await inventory(paidId);

  assert.equal(
    raceInventory.issuedQuantity,
    inventoryBeforeRace.issuedQuantity + 1
  );

  assert.equal(
    raceInventory.reservedQuantity,
    inventoryBeforeRace.reservedQuantity
  );

  assert.equal(
    (await adminDb.collection(C.tickets)
      .where('orderId', '==', raceOrder.orderId)
      .get()).size,
    1
  );

  pass('Concurrent promo registration issues only one ticket');

  success(
    await createPromo({
      ...promoPayload,
      code: 'LIMITONE',
      maxUses: 1,
    }),
    201
  );

  failure(
    await quotePromo('LIMITONE', 2),
    409
  );

  failure(
    await register(
      discountedPayload('LIMITONE', 2, 180000)
    ),
    409
  );

  const limitedPromo = await promoRecord('LIMITONE');

  assert.equal(limitedPromo.reservedUses, 0);
  assert.equal(limitedPromo.consumedUses, 0);

  pass('Insufficient promo usage rejects entire multi-ticket order');

  const {
    expireUnpaidEventReservation,
  } = require(
    '../src/services/payments/event-unpaid-expiry.service.ts'
  );

  const unpaidPromoOrder =
    await newDiscountedPaidOrder('LIMITONE');

  await getEventBkashPaymentInstructions(
    unpaidPromoOrder.orderId,
    founderAccess
  );

  const unpaidPromoPayment = await readRecord(
    P.payments,
    unpaidPromoOrder.paymentId
  );

  assert.equal(
    (await promoRecord('LIMITONE')).reservedUses,
    1
  );

  failure(
    await quotePromo('LIMITONE'),
    409
  );

  pass('Pending payment reserves remaining promo usage');

  const elapsedUnpaidMs = Math.max(
    unpaidPromoPayment.createdAt.toMillis(),
    unpaidPromoPayment.bkashAccountSnapshot.capturedAt.toMillis()
  ) + 1;

  const unpaidWaitMs = Math.max(
    0,
    elapsedUnpaidMs - Date.now() + 20
  );

  if (unpaidWaitMs > 0) {
    await new Promise(
      resolve => setTimeout(resolve, unpaidWaitMs)
    );
  }

  const elapsedUnpaid =
    Timestamp.fromMillis(elapsedUnpaidMs);

  const unpaidExpiryBatch = adminDb.batch();

  for (const [collection, id] of [
    [C.orders, unpaidPromoOrder.orderId],
    [C.reservations, unpaidPromoOrder.reservationId],
    [P.orders, unpaidPromoOrder.paymentOrderId],
  ]) {
    unpaidExpiryBatch.update(
      adminDb.collection(collection).doc(id),
      { expiresAt: elapsedUnpaid }
    );
  }

  await unpaidExpiryBatch.commit();

  const beforeUnpaidExpiry =
    await inventory(paidId);

  const unpaidExpiryResult =
    await expireUnpaidEventReservation(
      unpaidPromoOrder.reservationId
    );

  assert.equal(
    unpaidExpiryResult.inventoryReleased,
    true
  );

  const releasedUnpaidPromo =
    await promoRecord('LIMITONE');

  assert.equal(releasedUnpaidPromo.reservedUses, 0);
  assert.equal(releasedUnpaidPromo.consumedUses, 0);
  assert.equal(
    releasedUnpaidPromo.reservedDiscountMinor.BDT,
    0
  );

  assert.equal(
    (await readRecord(
      C.promoRedemptions,
      unpaidPromoOrder.orderId
    )).status,
    'released'
  );

  pass('Unpaid expiry releases promo reservation');

  const afterUnpaidExpiry =
    await inventory(paidId);

  assert.equal(
    afterUnpaidExpiry.reservedQuantity,
    beforeUnpaidExpiry.reservedQuantity - 1
  );

  assert.equal(
    afterUnpaidExpiry.issuedQuantity,
    beforeUnpaidExpiry.issuedQuantity
  );

  pass('Unpaid expiry releases inventory without issuing tickets');

  const reusablePromoQuote = success(
    await quotePromo('LIMITONE')
  );

  assert.equal(
    reusablePromoQuote.payableAmountMinor,
    90000
  );

  pass('Released promo usage becomes available again');

  const repeatedUnpaidExpiry =
    await expireUnpaidEventReservation(
      unpaidPromoOrder.reservationId
    );

  assert.equal(
    repeatedUnpaidExpiry.inventoryReleased,
    false
  );

  assert.equal(
    (await promoRecord('LIMITONE')).reservedUses,
    0
  );

  pass('Repeated unpaid expiry cannot release promo twice');

  const blockedRecoveryOrder =
    await newDiscountedPaidOrder('LIMITONE');

  const blockedRecoveryTrx =
    await submitDiscountedPayment(blockedRecoveryOrder);

  const blockedSubmission = await readRecord(
    P.manualSubmissions,
    blockedRecoveryOrder.paymentId
  );

  const blockedDeadlineMs =
    blockedSubmission.submittedAt.toMillis() + 1;

  const blockedWaitMs = Math.max(
    0,
    blockedDeadlineMs - Date.now() + 20
  );

  if (blockedWaitMs > 0) {
    await new Promise(
      resolve => setTimeout(resolve, blockedWaitMs)
    );
  }

  const blockedDeadline =
    Timestamp.fromMillis(blockedDeadlineMs);

  const blockedExpiryBatch = adminDb.batch();

  blockedExpiryBatch.update(
    adminDb.collection(P.manualSubmissions)
      .doc(blockedRecoveryOrder.paymentId),
    { reviewDeadlineAt: blockedDeadline }
  );

  blockedExpiryBatch.update(
    adminDb.collection(C.reservations)
      .doc(blockedRecoveryOrder.reservationId),
    { reviewDeadlineAt: blockedDeadline }
  );

  await blockedExpiryBatch.commit();

  const blockedExpiry =
    await expireBkashPaymentReview(
      blockedRecoveryOrder.paymentId
    );

  assert.equal(blockedExpiry.inventoryReleased, true);
  assert.equal(
    (await promoRecord('LIMITONE')).reservedUses,
    0
  );

  const replacementOrder =
    await newDiscountedPaidOrder('LIMITONE');

  assert.equal(
    (await promoRecord('LIMITONE')).reservedUses,
    1
  );

  pass('Released promo usage reserved by another order');

  const blockedDetails =
    await getAdminBkashRecoveryDetails(
      admin.token,
      blockedRecoveryOrder.paymentId
    );

  assert.equal(blockedDetails.canApprove, false);

  pass('Recovery review detects exhausted promo limit');

  const beforeBlockedRecovery =
    await inventory(paidId);

  const promoBeforeBlockedRecovery =
    await promoRecord('LIMITONE');

  await assert.rejects(
    decideAdminBkashRecovery(
      admin.token,
      blockedRecoveryOrder.paymentId,
      promoApproval(blockedRecoveryTrx, 90000)
    )
  );

  pass('Recovery approval cannot exceed promo usage limit');

  const promoAfterBlockedRecovery =
    await promoRecord('LIMITONE');

  assert.equal(
    promoAfterBlockedRecovery.reservedUses,
    promoBeforeBlockedRecovery.reservedUses
  );

  assert.equal(
    promoAfterBlockedRecovery.consumedUses,
    promoBeforeBlockedRecovery.consumedUses
  );

  assert.deepEqual(
    promoAfterBlockedRecovery.reservedDiscountMinor,
    promoBeforeBlockedRecovery.reservedDiscountMinor
  );

  assert.deepEqual(
    promoAfterBlockedRecovery.consumedDiscountMinor,
    promoBeforeBlockedRecovery.consumedDiscountMinor
  );

  assert.equal(
    (await readRecord(
      C.promoRedemptions,
      blockedRecoveryOrder.orderId
    )).status,
    'released'
  );

  assert.equal(
    (await readRecord(
      P.payments,
      blockedRecoveryOrder.paymentId
    )).status,
    'requires_review'
  );

  pass('Blocked recovery preserves promo and payment records');

  const afterBlockedRecovery =
    await inventory(paidId);

  assert.equal(
    afterBlockedRecovery.issuedQuantity,
    beforeBlockedRecovery.issuedQuantity
  );

  assert.equal(
    afterBlockedRecovery.reservedQuantity,
    beforeBlockedRecovery.reservedQuantity
  );

  assert.equal(
    (await adminDb.collection(C.tickets)
      .where('orderId', '==', blockedRecoveryOrder.orderId)
      .get()).size,
    0
  );

  pass('Blocked recovery cannot issue unauthorized tickets');

  // PROMO_TEST_CASES

}

async function cleanup() {
  const promoTestEvents = await adminDb
    .collection(C.events)
    .where('slug', '==', slug)
    .get();

  for (const eventDoc of promoTestEvents.docs) {
    const eventId = eventDoc.id;

    const payments = await adminDb
      .collection(P.payments)
      .where('resourceId', '==', eventId)
      .get();

    for (const payment of payments.docs) {
      const submissionRef = adminDb
        .collection(P.manualSubmissions)
        .doc(payment.id);

      const submission = await submissionRef.get();

      if (submission.exists) {
        const claimId =
          submission.data().transactionClaimId;

        if (typeof claimId === 'string' && claimId) {
          await adminDb
            .collection(P.transactionClaims)
            .doc(claimId)
            .delete();
        }

        await submissionRef.delete();
      }
    }

    for (const collection of [
      P.transactionClaims,
      P.auditLogs,
    ]) {
      const records = await adminDb
        .collection(collection)
        .where('resourceId', '==', eventId)
        .get();

      for (const record of records.docs) {
        await record.ref.delete();
      }
    }
  }

  if (settingsTouched && settingsRef) {
    if (originalSettings) {
      await settingsRef.set(originalSettings);
    } else {
      await settingsRef.delete();
    }
  }

  const matching = await adminDb
    .collection(C.events)
    .where('slug', '==', slug)
    .get();

  for (const doc of matching.docs) {
    createdEvents.add(doc.id);
  }

  for (const eventId of createdEvents) {
    for (const collection of [
      P.payments,
      P.orders,
    ]) {
      const snapshot = await adminDb
        .collection(collection)
        .where('resourceId', '==', eventId)
        .get();

      for (const doc of snapshot.docs) {
        await doc.ref.delete();
      }
    }

    for (const collection of [
      C.promoCodes,
      C.promoRedemptions,
      C.registrationRequests,
      C.registrations,
      C.reservations,
      C.orders,
      C.tickets,
      C.emailOutbox,
      C.ticketTypes,
      C.inventory,
      C.publicTicketTypes,
      C.auditLogs,
    ]) {
      assert.equal(typeof collection, 'string');

      const snapshot = await adminDb
        .collection(collection)
        .where('eventId', '==', eventId)
        .get();

      for (const doc of snapshot.docs) {
        await doc.ref.delete();
      }
    }

    for (const collection of [
      C.events,
      C.privateDetails,
      C.publicEvents,
    ]) {
      await adminDb
        .collection(collection)
        .doc(eventId)
        .delete();
    }
  }

  await adminDb
    .collection(C.slugs)
    .doc(slug)
    .delete();

  for (const uid of createdUsers) {
    await adminDb
      .collection('users')
      .doc(uid)
      .delete();

    await adminAuth.deleteUser(uid);
  }

  console.log(
    'PASS: Targeted PROMO cleanup completed'
  );
}

(async () => {
  try {
    await main();
  } catch (error) {
    console.error('PROMO FAILED:', error);
    process.exitCode = 1;
  } finally {
    try {
      await cleanup();
    } catch (error) {
      console.error('PROMO CLEANUP FAILED:', error);
      process.exitCode = 1;
    } finally {
      await deleteApp(adminApp);
    }
  }
})();
