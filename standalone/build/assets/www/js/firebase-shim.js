/* Standalone build: no Firebase at all.
 *
 * The app is written against the Firebase compat API, so this file provides the
 * same shape backed by the device's local store:
 *   firebase.auth()      -> a single local user, no sign-in of any kind
 *   firebase.firestore() -> the local guest database (IndexedDB)
 *
 * Account features (sign-in, sign-up, password reset) refuse politely because
 * this variant has no accounts.
 */
(function (global) {
    'use strict';

    // Must match the uid the app derives for this build, otherwise the app and
    // the inventory/reports pages would read two different local stores.
    var LOCAL_UID = 'local-device-' + String(global.firebaseProjectId || 'idara') + '-standalone';
    var store = global.XMetalGuestLocalStore;

    function localUser() {
        return {
            uid: LOCAL_UID,
            isAnonymous: true,
            email: null,
            displayName: '',
            emailVerified: false,
            metadata: { creationTime: new Date().toISOString() },
            getIdToken: function () { return Promise.resolve('local'); },
            getIdTokenResult: function () { return Promise.resolve({ token: 'local', claims: {} }); }
        };
    }

    var listeners = [];
    var currentUser = localUser();

    function unavailable() {
        var error = new Error('هذه النسخة تعمل على الجهاز فقط ولا تحتاج حسابًا.');
        error.code = 'auth/operation-not-allowed';
        return Promise.reject(error);
    }

    var authShim = {
        currentUser: currentUser,
        onAuthStateChanged: function (callback) {
            listeners.push(callback);
            global.setTimeout(function () { callback(currentUser); }, 0);
            return function () {
                listeners = listeners.filter(function (entry) { return entry !== callback; });
            };
        },
        onIdTokenChanged: function (callback) {
            return authShim.onAuthStateChanged(callback);
        },
        signOut: function () { return Promise.resolve(); },
        useDeviceLanguage: function () {},
        setPersistence: function () { return Promise.resolve(); },
        signInAnonymously: function () { return Promise.resolve({ user: currentUser }); },
        signInWithEmailAndPassword: unavailable,
        createUserWithEmailAndPassword: unavailable,
        signInWithPopup: unavailable,
        signInWithRedirect: unavailable,
        getRedirectResult: function () { return Promise.resolve(null); },
        sendPasswordResetEmail: unavailable,
        fetchSignInMethodsForEmail: function () { return Promise.resolve([]); },
        GoogleAuthProvider: function () { this.providerId = 'google.com'; },
        EmailAuthProvider: function () { this.providerId = 'password'; }
    };
    authShim.GoogleAuthProvider.credential = function () { return null; };
    authShim.EmailAuthProvider.credential = function () { return null; };

    function localDatabase() {
        if (!store) throw new Error('التخزين المحلي غير متاح.');
        return store.forUser(LOCAL_UID);
    }

    var firestoreShim = function () { return localDatabase(); };
    firestoreShim.FieldValue = {
        serverTimestamp: function () { return store.serverTimestamp(); },
        increment: function (value) { return store.increment(value); },
        delete: function () { return store.deleteField(); }
    };
    // Real constructors: the app checks values with `instanceof`.
    function Timestamp(seconds, nanoseconds) {
        this.seconds = Number(seconds) || 0;
        this.nanoseconds = Number(nanoseconds) || 0;
    }
    Timestamp.prototype.toMillis = function () { return this.seconds * 1000 + Math.floor(this.nanoseconds / 1e6); };
    Timestamp.prototype.toDate = function () { return new Date(this.toMillis()); };
    Timestamp.fromMillis = function (ms) { return new Timestamp(Math.floor(ms / 1000), (ms % 1000) * 1e6); };
    Timestamp.fromDate = function (date) { return Timestamp.fromMillis(date.getTime()); };
    Timestamp.now = function () { return Timestamp.fromMillis(Date.now()); };
    firestoreShim.Timestamp = Timestamp;

    global.firebaseProjectId = 'idara-standalone';
    global.firebase = {
        apps: [],
        initializeApp: function () { return { name: '[DEFAULT]' }; },
        app: function () { return { name: '[DEFAULT]' }; },
        auth: function () { return authShim; },
        firestore: firestoreShim
    };
    global.firebase.auth.Auth = { Persistence: { LOCAL: 'local', SESSION: 'session', NONE: 'none' } };
})(window);
