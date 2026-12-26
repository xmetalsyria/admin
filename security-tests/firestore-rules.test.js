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
    serverTimestamp,
    setDoc,
    updateDoc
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

test('registered users can create an approved account without an extra code', async () => {
    const uid = `direct-user-${randomBytes(4).toString('hex')}`;
    const db = userContext(uid).firestore();
    const accessRef = doc(db, 'account_access', uid);

    await assertSucceeds(setDoc(accessRef, {
        uid,
        email: `${uid}@example.test`,
        status: 'approved',
        role: 'user',
        createdAt: serverTimestamp(),
        approvedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
    }));

    const access = await assertSucceeds(getDoc(accessRef));
    assert(access.exists());
    assert.equal(access.data().status, 'approved');
});

test('another user cannot create or read account access for this user', async () => {
    const uid = `owner-${randomBytes(4).toString('hex')}`;
    const db = userContext(uid).firestore();
    const accessRef = doc(db, 'account_access', uid);
    await assertSucceeds(setDoc(accessRef, {
        uid,
        email: `${uid}@example.test`,
        status: 'approved',
        role: 'user',
        createdAt: serverTimestamp(),
        approvedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
    }));

    const otherDb = userContext(`${uid}-other`).firestore();
    await assertFails(getDoc(doc(otherDb, 'account_access', uid)));
    await assertFails(setDoc(doc(otherDb, 'account_access', uid), {
        uid,
        email: `${uid}@example.test`,
        status: 'approved',
        role: 'user',
        createdAt: serverTimestamp(),
        approvedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
    }));
});

test('legacy pending account access can be upgraded directly to approved', async () => {
    const uid = `legacy-${randomBytes(4).toString('hex')}`;
    const db = userContext(uid).firestore();
    const accessRef = doc(db, 'account_access', uid);
    await assertSucceeds(setDoc(accessRef, {
        uid,
        email: `${uid}@example.test`,
        status: 'pending',
        role: 'user',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
    }));

    await assertSucceeds(updateDoc(accessRef, {
        status: 'approved',
        approvedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
    }));
    const access = await assertSucceeds(getDoc(accessRef));
    assert.equal(access.data().status, 'approved');
});
