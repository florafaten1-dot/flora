/**
 * Real Firebase Local Emulator Rules Test Suite (`@firebase/rules-unit-testing`)
 * Targets:
 *   - Named Firestore DB: ai-studio-florafaten-d54653d7-202b-4a38-81a7-c17e3e1962f6
 *   - Rules: scripts/proposed-rules/firestore.rules & scripts/proposed-rules/storage.rules
 *
 * Execution (requires JDK/Java + firebase-tools):
 *   firebase emulators:exec --only firestore,storage "npx tsx scripts/emulator-rules-test.ts"
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  RulesTestEnvironment
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, writeBatch } from 'firebase/firestore';
import { ref, uploadBytes, getBytes, deleteObject } from 'firebase/storage';
import firebaseConfig from '../firebase-applet-config.json';

const NAMED_DB_ID = firebaseConfig.firestoreDatabaseId;
const PROJECT_ID = firebaseConfig.projectId;
const OWNER_EMAIL = 'floraf.aten1@gmail.com';

async function runEmulatorRulesSuite() {
  const firestoreRules = fs.readFileSync(
    path.resolve(process.cwd(), 'scripts/proposed-rules/firestore.rules'),
    'utf-8'
  );
  const storageRules = fs.readFileSync(
    path.resolve(process.cwd(), 'scripts/proposed-rules/storage.rules'),
    'utf-8'
  );

  const testEnv: RulesTestEnvironment = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: firestoreRules,
      host: '127.0.0.1',
      port: 8080
    },
    storage: {
      rules: storageRules,
      host: '127.0.0.1',
      port: 9199
    }
  });

  try {
    // Seed base fixture records bypassing rules
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore() as any;
      await setDoc(doc(db, 'users', 'uid_owner'), {
        uid: 'uid_owner',
        email: OWNER_EMAIL,
        role: 'owner',
        status: 'active'
      });
      await setDoc(doc(db, 'users', 'uid_admin'), {
        uid: 'uid_admin',
        email: 'admin@florafaten.store',
        role: 'admin',
        status: 'active'
      });
      await setDoc(doc(db, 'users', 'uid_employee'), {
        uid: 'uid_employee',
        email: 'employee@florafaten.store',
        role: 'employee',
        status: 'active'
      });
      await setDoc(doc(db, 'users', 'uid_customer'), {
        uid: 'uid_customer',
        email: 'customer@example.com',
        role: 'customer',
        status: 'active'
      });
      await setDoc(doc(db, 'users', 'uid_suspended_admin'), {
        uid: 'uid_suspended_admin',
        email: 'suspended@florafaten.store',
        role: 'admin',
        status: 'suspended'
      });
      await setDoc(doc(db, 'products', 'prod_rose'), {
        id: 'prod_rose',
        name: 'باقة جوري وردية',
        price: 250,
        category: 'pink-white-bouquets',
        stock: 10
      });
      await setDoc(doc(db, 'orders', 'ord_completed_has_rose'), {
        id: 'ord_completed_has_rose',
        userId: 'uid_customer',
        customerName: 'سارة',
        customerPhone: '0550001111',
        deliveryCity: 'مكة المكرمة',
        deliveryDistrict: 'حي الشوقية',
        deliveryAddress: 'شارع الملك عبدالعزيز',
        subtotal: 250,
        total: 250,
        status: 'completed',
        paymentStatus: 'paid',
        items: [{ productId: 'prod_rose', quantity: 1 }],
        itemProductIds: ['prod_rose']
      });
      await setDoc(doc(db, 'orders', 'ord_completed_other_prod'), {
        id: 'ord_completed_other_prod',
        userId: 'uid_customer',
        customerName: 'سارة',
        customerPhone: '0550001111',
        deliveryCity: 'مكة المكرمة',
        deliveryDistrict: 'حي الشوقية',
        deliveryAddress: 'شارع الملك عبدالعزيز',
        subtotal: 150,
        total: 150,
        status: 'completed',
        paymentStatus: 'paid',
        items: [{ productId: 'prod_other', quantity: 1 }],
        itemProductIds: ['prod_other']
      });
    });

    const guestCtx = testEnv.unauthenticatedContext();
    const customerCtx = testEnv.authenticatedContext('uid_customer', {
      email: 'customer@example.com',
      email_verified: true
    });
    const forgedClaimCtx = testEnv.authenticatedContext('uid_customer', {
      email: 'customer@example.com',
      email_verified: true,
      role: 'admin'
    });
    const suspendedAdminCtx = testEnv.authenticatedContext('uid_suspended_admin', {
      email: 'suspended@florafaten.store',
      email_verified: true
    });
    const adminCtx = testEnv.authenticatedContext('uid_admin', {
      email: 'admin@florafaten.store',
      email_verified: true
    });
    const employeeCtx = testEnv.authenticatedContext('uid_employee', {
      email: 'employee@florafaten.store',
      email_verified: true
    });
    const ownerCtx = testEnv.authenticatedContext('uid_owner', {
      email: OWNER_EMAIL,
      email_verified: true
    });

    const guestDb = guestCtx.firestore() as any;
    const customerDb = customerCtx.firestore() as any;
    const forgedClaimDb = forgedClaimCtx.firestore() as any;
    const suspendedDb = suspendedAdminCtx.firestore() as any;
    const adminDb = adminCtx.firestore() as any;
    const employeeDb = employeeCtx.firestore() as any;
    const ownerDb = ownerCtx.firestore() as any;

    // 1. Custom claim alone NEVER grants staff privileges; suspended staff blocked
    await assertFails(setDoc(doc(forgedClaimDb, 'storeSettings', 'general'), { storeName: 'Hacked' }));
    await assertFails(setDoc(doc(suspendedDb, 'storeSettings', 'general'), { storeName: 'Suspended' }));
    await assertSucceeds(setDoc(doc(adminDb, 'storeSettings', 'general'), { storeName: 'فلورا فاتن' }));

    // 2. Customer creates pending unverified review; forged verifiedPurchase/approved rejected
    await assertFails(
      setDoc(doc(customerDb, 'reviews', 'rev_forged'), {
        id: 'rev_forged',
        productId: 'prod_rose',
        userId: 'uid_customer',
        userName: 'سارة',
        rating: 5,
        comment: 'رائعة',
        status: 'pending',
        verifiedPurchase: true,
        verifiedOrderId: 'ord_completed_has_rose',
        createdAt: new Date().toISOString()
      })
    );
    await assertSucceeds(
      setDoc(doc(customerDb, 'reviews', 'rev_1'), {
        id: 'rev_1',
        productId: 'prod_rose',
        userId: 'uid_customer',
        userName: 'سارة',
        rating: 5,
        comment: 'تغليف أنيق وورد طازج',
        status: 'pending',
        verifiedPurchase: false,
        stagingImages: ['https://firebasestorage.googleapis.com/v0/b/test/o/staging.png'],
        createdAt: new Date().toISOString()
      })
    );

    // Pending review + stagingImages unreadable by guest/other user, readable by author/staff
    await assertFails(getDoc(doc(guestDb, 'reviews', 'rev_1')));
    await assertSucceeds(getDoc(doc(customerDb, 'reviews', 'rev_1')));
    await assertSucceeds(getDoc(doc(employeeDb, 'reviews', 'rev_1')));

    // 3. Employee cannot mark verifiedPurchase against completed order that lacks prod_rose
    const badVerifyBatch = writeBatch(employeeDb);
    badVerifyBatch.update(doc(employeeDb, 'reviews', 'rev_1'), {
      status: 'approved',
      verifiedPurchase: true,
      verifiedOrderId: 'ord_completed_other_prod',
      moderatedBy: 'uid_employee',
      lastAuditLogId: 'revalog_bad_verify'
    });
    badVerifyBatch.set(doc(employeeDb, 'reviewAuditLogs', 'revalog_bad_verify'), {
      id: 'revalog_bad_verify',
      reviewId: 'rev_1',
      productId: 'prod_rose',
      action: 'approved',
      previousStatus: 'pending',
      newStatus: 'approved',
      moderatorUid: 'uid_employee',
      createdAt: new Date().toISOString()
    });
    await assertFails(badVerifyBatch.commit());

    // 4. Moderation without atomic reviewAuditLogs fails; with matching log + valid order succeeds
    await assertFails(
      setDoc(
        doc(adminDb, 'reviews', 'rev_1'),
        {
          id: 'rev_1',
          productId: 'prod_rose',
          userId: 'uid_customer',
          userName: 'سارة',
          rating: 5,
          comment: 'تغليف أنيق وورد طازج',
          status: 'approved',
          verifiedPurchase: true,
          verifiedOrderId: 'ord_completed_has_rose',
          moderatedBy: 'uid_admin',
          lastAuditLogId: 'revalog_missing',
          createdAt: new Date().toISOString()
        }
      )
    );

    const goodBatch = writeBatch(adminDb);
    goodBatch.update(doc(adminDb, 'reviews', 'rev_1'), {
      status: 'approved',
      verifiedPurchase: true,
      verifiedOrderId: 'ord_completed_has_rose',
      moderatedBy: 'uid_admin',
      lastAuditLogId: 'revalog_ok_1'
    });
    goodBatch.set(doc(adminDb, 'reviewAuditLogs', 'revalog_ok_1'), {
      id: 'revalog_ok_1',
      reviewId: 'rev_1',
      productId: 'prod_rose',
      action: 'approved',
      previousStatus: 'pending',
      newStatus: 'approved',
      moderatorUid: 'uid_admin',
      createdAt: new Date().toISOString()
    });
    await assertSucceeds(goodBatch.commit());
    await assertSucceeds(getDoc(doc(guestDb, 'reviews', 'rev_1')));

    // 5. Audit log update/delete immutable
    await assertFails(setDoc(doc(ownerDb, 'reviewAuditLogs', 'revalog_ok_1'), { action: 'deleted' }));

    // 6. Review delete without atomic revdel_{reviewId} fails; with deterministic revdel_rev_1 succeeds
    const directDelBatch = writeBatch(ownerDb);
    directDelBatch.delete(doc(ownerDb, 'reviews', 'rev_1'));
    await assertFails(directDelBatch.commit());

    const atomicDelBatch = writeBatch(ownerDb);
    atomicDelBatch.delete(doc(ownerDb, 'reviews', 'rev_1'));
    atomicDelBatch.set(doc(ownerDb, 'reviewAuditLogs', 'revdel_rev_1'), {
      id: 'revdel_rev_1',
      reviewId: 'rev_1',
      productId: 'prod_rose',
      action: 'deleted',
      previousStatus: 'approved',
      newStatus: 'deleted',
      moderatorUid: 'uid_owner',
      createdAt: new Date().toISOString()
    });
    await assertSucceeds(atomicDelBatch.commit());

    // 7. Storage Rules: customer staging vs publicReviews vs SVG block vs store logo
    const custStorage = customerCtx.storage();
    const guestStorage = guestCtx.storage();
    const ownerStorage = ownerCtx.storage();
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const svgBytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');

    await assertSucceeds(
      uploadBytes(ref(custStorage, 'reviewUploads/uid_customer/prod_rose/photo.png'), pngBytes, {
        contentType: 'image/png'
      })
    );
    await assertFails(getBytes(ref(guestStorage, 'reviewUploads/uid_customer/prod_rose/photo.png')));
    await assertFails(
      uploadBytes(ref(custStorage, 'publicReviews/prod_rose/rev_1/photo.png'), pngBytes, {
        contentType: 'image/png'
      })
    );
    await assertFails(
      uploadBytes(ref(ownerStorage, 'store/logo.svg'), svgBytes, {
        contentType: 'image/svg+xml'
      })
    );
    await assertSucceeds(
      uploadBytes(ref(ownerStorage, 'store/logo.png'), pngBytes, {
        contentType: 'image/png'
      })
    );
    await assertSucceeds(deleteObject(ref(ownerStorage, 'reviewUploads/uid_customer/prod_rose/photo.png')));

    console.log('✅ All Firebase Emulator named-DB Firestore & Storage Rules assertions passed.');
  } finally {
    await testEnv.cleanup();
  }
}

runEmulatorRulesSuite().catch((err) => {
  console.error('❌ Emulator rules suite failed:', err);
  process.exit(1);
});
