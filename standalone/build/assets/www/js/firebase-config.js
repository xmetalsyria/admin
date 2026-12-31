var firebaseConfig = {
    apiKey: "AIzaSyCA-GWF0NFfw3Ayhgl8cYs_whFcUiT6VaY",
    authDomain: "profit-zone-e03c6.firebaseapp.com",
    databaseURL: "https://profit-zone-e03c6-default-rtdb.firebaseio.com",
    projectId: "profit-zone-e03c6",
    storageBucket: "profit-zone-e03c6.firebasestorage.app",
    messagingSenderId: "306955059136",
    appId: "1:306955059136:web:82445107441519530d1225"
};

var firebaseAppName = 'profit-zone-e03c6';
var firebaseAppInstance = null;
var firebaseAuthInstance = null;
var firebaseDbInstance = null;
var firebaseAuthPersistenceReady = Promise.resolve();
var firebaseDbPersistenceReady = Promise.resolve(false);
var FIRESTORE_CACHE_CLEANUP_KEY = 'idaraFirestoreOnlineWritesV1:' + firebaseConfig.projectId;
var FIRESTORE_PERSISTENCE_INITIALIZED_KEY = 'idaraFirestorePersistenceInitializedV1:' + firebaseConfig.projectId;

try {
    if (window.firebase && window.firebase.initializeApp) {
        firebaseAppInstance = window.firebase.apps.find(function (app) { return app.name === firebaseAppName; }) ||
            window.firebase.initializeApp(firebaseConfig, firebaseAppName);
        firebaseAuthInstance = firebaseAppInstance.auth();
        if (firebaseAuthInstance && firebaseAuthInstance.setPersistence && window.firebase.auth.Auth.Persistence.LOCAL) {
            firebaseAuthPersistenceReady = firebaseAuthInstance.setPersistence(window.firebase.auth.Auth.Persistence.LOCAL).catch(function(error) {
                console.warn('Firebase Auth local persistence could not be enabled.', error);
            });
        }
    } else {
        console.warn('Firebase compat SDK not loaded; please ensure the compat scripts are included in index.html');
    }
} catch (error) {
    console.error('Firebase initialization error:', error);
}

function getFirebaseDb() {
    if (firebaseDbInstance) return firebaseDbInstance;
    if (!firebaseAppInstance || !firebaseAppInstance.firestore) {
        throw new Error('خدمة Firestore غير متاحة.');
    }
    firebaseDbInstance = firebaseAppInstance.firestore();
    firebaseDbPersistenceReady = (async function () {
        var initializationComplete = false;
        var cacheCleanupComplete = false;
        try {
            initializationComplete = localStorage.getItem(FIRESTORE_PERSISTENCE_INITIALIZED_KEY) === '1';
            cacheCleanupComplete = localStorage.getItem(FIRESTORE_CACHE_CLEANUP_KEY) === '1';
        } catch (error) {
            console.error('Unable to read the Firestore persistence initialization state.', error);
            var storageStateError = new Error('تعذر التحقق من إعدادات التخزين المحلي.');
            storageStateError.code = 'local/storage-unavailable';
            throw storageStateError;
        }
        if (!initializationComplete && !cacheCleanupComplete) {
            if (typeof firebaseDbInstance.clearPersistence !== 'function') {
                var unsupportedPersistenceError = new Error('لا يدعم هذا المتصفح تنظيف طابور الكتابات القديم؛ استخدم متصفحًا حديثًا.');
                unsupportedPersistenceError.code = 'local/persistence-unsupported';
                throw unsupportedPersistenceError;
            }
            try {
                await firebaseDbInstance.clearPersistence();
            } catch (error) {
                console.error('Unable to clear legacy Firestore writes:', error);
                var migrationError = new Error('أغلق جميع نوافذ التطبيق ثم أعد فتحه لإكمال إعداد التخزين الآمن.');
                migrationError.code = 'local/legacy-cache-cleanup-failed';
                throw migrationError;
            }
            try {
                localStorage.setItem(FIRESTORE_CACHE_CLEANUP_KEY, '1');
            } catch (error) {
                console.error('Unable to record Firestore cache cleanup completion.', error);
                var cleanupStateError = new Error('تم تنظيف التخزين المحلي، لكن تعذر تسجيل اكتمال الخطوة. تحقق من إعدادات المتصفح ثم أعد المحاولة.');
                cleanupStateError.code = 'local/storage-unavailable';
                throw cleanupStateError;
            }
        }
        if (typeof firebaseDbInstance.enablePersistence !== 'function') {
            var unsupportedEnableError = new Error('التخزين المحلي الدائم لـFirestore غير متاح في هذا المتصفح.');
            unsupportedEnableError.code = 'local/persistence-unsupported';
            throw unsupportedEnableError;
        }
        try {
            await firebaseDbInstance.enablePersistence({ synchronizeTabs: true });
        } catch (error) {
            console.error('Unable to initialize Firestore persistence.', error);
            var persistenceError = new Error('تعذر تهيئة التخزين المحلي الدائم لـFirestore. تحقق من دعم المتصفح، وأغلق نوافذ التطبيق الأخرى ثم أعد المحاولة.');
            persistenceError.code = 'local/persistence-initialization-failed';
            throw persistenceError;
        }
        if (!initializationComplete) {
            try {
                localStorage.setItem(FIRESTORE_PERSISTENCE_INITIALIZED_KEY, '1');
            } catch (error) {
                console.error('Unable to record Firestore persistence initialization completion.', error);
                var initializationStateError = new Error('تم تفعيل التخزين المحلي، لكن تعذر تسجيل اكتمال التهيئة. تحقق من إعدادات المتصفح ثم أعد المحاولة.');
                initializationStateError.code = 'local/storage-unavailable';
                throw initializationStateError;
            }
        }
        return true;
    }()).catch(function (error) {
        return { error: error };
    });
    window.firebaseDb = firebaseDbInstance;
    return firebaseDbInstance;
}

window.firebaseApp = firebaseAppInstance;
window.firebaseProjectId = firebaseConfig.projectId;
window.firebaseAuth = firebaseAuthInstance;
window.firebaseDb = firebaseDbInstance;
window.firebaseDbPersistenceReady = firebaseDbPersistenceReady;
window.getFirebaseDb = getFirebaseDb;
window.firebaseAdminUid = 'BTuawNTXPaZrbSgFt9CswCgLgV92';
if (firebaseAppInstance && firebaseAppInstance.firestore) getFirebaseDb();
window.firebaseDbPersistenceReady = firebaseDbPersistenceReady;
