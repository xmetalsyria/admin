import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
    assertFails,
    assertSucceeds,
    initializeTestEnvironment
} from '@firebase/rules-unit-testing';
import {
    doc,
    getDoc,
    setDoc
} from 'firebase/firestore';

const projectId = 'demo-idara-purchase-backup-tests';
const firestoreEmulatorPort = 18080;
const rulesPath = fileURLToPath(new URL('../firestore.rules', import.meta.url));
let testEnv;

function userContext(uid) {
    return testEnv.authenticatedContext(uid, { email: `${uid}@example.test` });
}

before(async () => {
    testEnv = await initializeTestEnvironment({
        projectId,
        firestore: {
            host: '127.0.0.1',
            port: firestoreEmulatorPort,
            rules: await readFile(rulesPath, 'utf8')
        }
    });
});

beforeEach(async () => {
    await testEnv.clearFirestore();
});

after(async () => {
    await testEnv.cleanup();
});

test('registered users can access their own data without an account approval document', async () => {
    const uid = `direct-user-${randomBytes(4).toString('hex')}`;
    const db = userContext(uid).firestore();
    const itemRef = doc(db, 'users', uid, 'items', 'item-1');

    await assertSucceeds(setDoc(itemRef, { name: 'Owner item' }));

    const item = await assertSucceeds(getDoc(itemRef));
    assert.equal(item.data().name, 'Owner item');
});

test('another registered user cannot read or modify this user data', async () => {
    const uid = `owner-${randomBytes(4).toString('hex')}`;
    const db = userContext(uid).firestore();
    const itemRef = doc(db, 'users', uid, 'items', 'item-1');
    await assertSucceeds(setDoc(itemRef, { name: 'Owner item' }));

    const otherDb = userContext(`${uid}-other`).firestore();
    const otherItemRef = doc(otherDb, 'users', uid, 'items', 'item-1');
    await assertFails(getDoc(otherItemRef));
    await assertFails(setDoc(otherItemRef, { name: 'Modified by another user' }));
});

test('anonymous users cannot access registered-user data', async () => {
    const uid = `owner-${randomBytes(4).toString('hex')}`;
    const ownerDb = userContext(uid).firestore();
    const itemRef = doc(ownerDb, 'users', uid, 'items', 'item-1');
    await assertSucceeds(setDoc(itemRef, { name: 'Owner item' }));

    const anonymousDb = testEnv.authenticatedContext(`${uid}-guest`, {
        firebase: { sign_in_provider: 'anonymous' }
    }).firestore();
    await assertFails(getDoc(doc(anonymousDb, 'users', uid, 'items', 'item-1')));
});

test('registered users can read and write their own inventory-count sessions and entries', async () => {
    const uid = `inventory-owner-${randomBytes(4).toString('hex')}`;
    const db = userContext(uid).firestore();
    const sessionRef = doc(db, 'users', uid, 'inventoryCountSessions', 'session-1');
    const entryRef = doc(sessionRef, 'entries', 'entry-1');

    await assertSucceeds(setDoc(sessionRef, { status: 'counting' }));
    await assertSucceeds(setDoc(entryRef, { productName: 'Owner product', countedQuantity: 2 }));

    const entry = await assertSucceeds(getDoc(entryRef));
    assert.equal(entry.data().countedQuantity, 2);
});

test('other and anonymous users cannot modify inventory-count sessions or entries', async () => {
    const uid = `inventory-owner-${randomBytes(4).toString('hex')}`;
    const ownerDb = userContext(uid).firestore();
    const sessionRef = doc(ownerDb, 'users', uid, 'inventoryCountSessions', 'session-1');
    const entryRef = doc(sessionRef, 'entries', 'entry-1');
    await assertSucceeds(setDoc(sessionRef, { status: 'counting' }));
    await assertSucceeds(setDoc(entryRef, { productName: 'Owner product' }));

    const otherDb = userContext(`${uid}-other`).firestore();
    const otherSessionRef = doc(otherDb, 'users', uid, 'inventoryCountSessions', 'session-1');
    await assertFails(setDoc(otherSessionRef, { status: 'changed' }));
    await assertFails(setDoc(doc(otherSessionRef, 'entries', 'entry-1'), { productName: 'Changed product' }));

    const anonymousDb = testEnv.authenticatedContext(`${uid}-guest`, {
        firebase: { sign_in_provider: 'anonymous' }
    }).firestore();
    const anonymousSessionRef = doc(anonymousDb, 'users', uid, 'inventoryCountSessions', 'session-1');
    await assertFails(setDoc(anonymousSessionRef, { status: 'changed' }));
    await assertFails(setDoc(doc(anonymousSessionRef, 'entries', 'entry-1'), { productName: 'Changed product' }));
});

test('account approval documents are no longer available to client accounts', async () => {
    const uid = `no-approval-${randomBytes(4).toString('hex')}`;
    const db = userContext(uid).firestore();
    const accessRef = doc(db, 'account_access', uid);

    await assertFails(getDoc(accessRef));
    await assertFails(setDoc(accessRef, { status: 'approved' }));
});
