/* Local-first sync: keeps the on-device store and the signed-in Firebase account in step.
 *
 * The device store (XMetalGuestLocalStore) is always the working copy on this machine.
 * When a user signs in, this module mirrors documents between
 * users/{localUid}/<collection> in the device store and
 * users/{accountUid}/<collection> in Firestore.
 *
 * Sync is state based (three way): every document key has a hash recorded the last
 * time both sides agreed (the "shadow"). Comparing local, cloud and shadow tells us
 * which side changed, including deletions, without any write hooks.
 */
(function (global) {
    'use strict';

    var ROOT_COLLECTIONS = [
        'settings',
        'currencySettings',
        'categorySettings',
        'stats',
        'categories',
        'items',
        'sales',
        'activityLog',
        'purchaseInvoices',
        'purchaseOrders',
        'balanceVerifications',
        'inventoryCountSessions',
        'customers',
        'customerMovements',
        'paymentMethods'
    ];
    var SUB_COLLECTIONS = {
        balanceVerifications: ['details'],
        inventoryCountSessions: ['entries']
    };
    var COUNTED_COLLECTIONS = ['items', 'sales', 'categories', 'purchaseInvoices', 'purchaseOrders', 'customers'];
    // Only real shop records count when deciding whether a side is "populated".
    // Settings documents, sale counters and the activity log are written automatically
    // by the app, so counting them would make an empty account look full and ask the
    // user a question that has no real content behind it.
    var RECORD_COLLECTIONS = ['items', 'sales', 'categories', 'purchaseInvoices', 'purchaseOrders',
        'balanceVerifications', 'inventoryCountSessions'];
    var SHADOW_KEY = 'local-sync-shadow-v1';
    var BACKUP_KEY_PREFIX = 'local-sync-backup-';
    var BATCH_LIMIT = 400;

    var config = {
        localUid: '',
        accountUid: '',
        local: null,
        cloud: null
    };
    var shadow = { accountUid: '', initialized: false, entries: {}, revisions: {} };
    var listeners = [];
    var localWatcher = null;
    var localCheckTimer = null;
    var localCheckRunning = false;
    var localCheckQueued = false;
    var saveShadowTimer = null;
    var syncPromise = null;
    var queued = false;
    var running = false;
    var status = {
        state: 'idle',
        lastSyncAt: 0,
        pushed: 0,
        pulled: 0,
        deleted: 0,
        error: ''
    };

    function statusSnapshot() {
        return {
            state: status.state,
            lastSyncAt: status.lastSyncAt,
            pushed: status.pushed,
            pulled: status.pulled,
            deleted: status.deleted,
            error: status.error,
            accountUid: config.accountUid,
            localUid: config.localUid
        };
    }

    function setStatus(patch) {
        Object.keys(patch || {}).forEach(function (key) { status[key] = patch[key]; });
        try {
            global.dispatchEvent(new CustomEvent('xmetal-sync-status', { detail: statusSnapshot() }));
        } catch (error) {
            console.warn('Unable to broadcast the sync status.', error);
        }
    }

    function toMillis(value) {
        if (!value || typeof value !== 'object') return null;
        if (typeof value.toMillis === 'function') {
            try { return value.toMillis(); } catch (error) { return null; }
        }
        if (value instanceof Date) return value.getTime();
        if (typeof value.seconds === 'number' && typeof value.nanoseconds === 'number') {
            return value.seconds * 1000 + Math.floor(value.nanoseconds / 1000000);
        }
        return null;
    }

    function normalize(value) {
        if (value === null || value === undefined) return null;
        if (typeof value !== 'object') return value;
        var millis = toMillis(value);
        if (millis !== null) return millis;
        if (Array.isArray(value)) return value.map(normalize);
        var out = {};
        Object.keys(value).sort().forEach(function (key) {
            var next = normalize(value[key]);
            if (next === undefined) return;
            out[key] = next;
        });
        return out;
    }

    function stableStringify(value) {
        if (value === null || typeof value !== 'object') return JSON.stringify(value === undefined ? null : value);
        if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
        return '{' + Object.keys(value).sort().map(function (key) {
            return JSON.stringify(key) + ':' + stableStringify(value[key]);
        }).join(',') + '}';
    }

    function hashData(data) {
        var text = stableStringify(normalize(data) || {});
        var hash = 0x811c9dc5;
        for (var index = 0; index < text.length; index += 1) {
            hash ^= text.charCodeAt(index);
            hash = (hash + ((hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24))) >>> 0;
        }
        return hash.toString(16) + ':' + text.length;
    }

    function documentTimestamp(data) {
        if (!data || typeof data !== 'object') return 0;
        var candidates = ['updatedAt', 'timestamp', 'createdAt', 'createdTimestamp', 'lastUpdatedAt'];
        for (var index = 0; index < candidates.length; index += 1) {
            var raw = data[candidates[index]];
            var millis = typeof raw === 'number' ? raw : toMillis(raw);
            if (typeof millis === 'number' && Number.isFinite(millis) && millis > 0) return millis;
        }
        return 0;
    }

    function keyParts(key) {
        var parts = String(key).split('/');
        if (parts.length === 2) return { collection: parts[0], id: parts[1], sub: '', parentId: '' };
        if (parts.length === 4) return { collection: parts[0], parentId: parts[1], sub: parts[2], id: parts[3] };
        return null;
    }

    function localCollection(name) {
        return config.local.collection('users').doc(config.localUid).collection(name);
    }

    function cloudCollection(name) {
        return config.cloud.collection('users').doc(config.accountUid).collection(name);
    }

    function localDocRef(key) {
        var parts = keyParts(key);
        if (!parts) throw new Error('مفتاح مزامنة غير صالح: ' + key);
        var collection = localCollection(parts.collection);
        if (!parts.sub) return collection.doc(parts.id);
        return collection.doc(parts.parentId).collection(parts.sub).doc(parts.id);
    }

    function cloudDocRef(key) {
        var parts = keyParts(key);
        if (!parts) throw new Error('مفتاح مزامنة غير صالح: ' + key);
        var collection = cloudCollection(parts.collection);
        if (!parts.sub) return collection.doc(parts.id);
        return collection.doc(parts.parentId).collection(parts.sub).doc(parts.id);
    }

    async function readCollectionDocs(collection, name, target) {
        var snapshot = await collection.get();
        var docs = (snapshot && snapshot.docs) || [];
        var ids = [];
        docs.forEach(function (doc) {
            target.set(name + '/' + doc.id, normalize(doc.data() || {}) || {});
            ids.push(doc.id);
        });
        var subs = SUB_COLLECTIONS[name];
        if (subs && ids.length) {
            for (var index = 0; index < ids.length; index += 1) {
                for (var subIndex = 0; subIndex < subs.length; subIndex += 1) {
                    var subName = subs[subIndex];
                    var subSnapshot = await collection.doc(ids[index]).collection(subName).get();
                    (subSnapshot && subSnapshot.docs || []).forEach(function (doc) {
                        target.set(name + '/' + ids[index] + '/' + subName + '/' + doc.id, normalize(doc.data() || {}) || {});
                    });
                }
            }
        }
    }

    async function readAll(getCollection) {
        var out = new Map();
        for (var index = 0; index < ROOT_COLLECTIONS.length; index += 1) {
            var name = ROOT_COLLECTIONS[index];
            await readCollectionDocs(getCollection(name), name, out);
        }
        return out;
    }

    function readLocalAll() {
        return readAll(localCollection);
    }

    function revisionOf(revisions, name) {
        if (!revisions) return 0;
        return Number(revisions['revision_' + name]) || 0;
    }

    async function readCloudRevisions() {
        var snapshot = await config.cloud.collection('users').doc(config.accountUid)
            .collection('stats').doc('_sync').get();
        return snapshot && snapshot.exists ? (snapshot.data() || {}) : {};
    }

    // One small document says which collections moved on the account. Only those are
    // fetched; every other collection is already identical to the device copy, so reading
    // it again would be a pure waste of quota.
    async function readCloudChanges(forceAll) {
        var revisions = await readCloudRevisions();
        // Without a shadow the device has never agreed with the account, so there is nothing
        // to compare: read everything once, then only what the revisions say has moved.
        if (!shadow.initialized || !shadow.revisions || !Object.keys(shadow.revisions).length) {
            forceAll = true;
        }
        var changed = ROOT_COLLECTIONS.filter(function (name) {
            if (forceAll) return true;
            return revisionOf(revisions, name) !== revisionOf(shadow.revisions, name);
        });
        var cloudMap = new Map();
        for (var index = 0; index < changed.length; index += 1) {
            await readCollectionDocs(cloudCollection(changed[index]), changed[index], cloudMap);
        }
        return { cloudMap: cloudMap, revisions: revisions, changed: changed };
    }

    function readCloudAll() {
        return readAll(cloudCollection);
    }

    function countByCollection(map) {
        var counts = {};
        map.forEach(function (value, key) {
            var name = key.split('/')[0];
            if (COUNTED_COLLECTIONS.indexOf(name) === -1) return;
            if (!isRecordDocument(name, value)) return;
            counts[name] = (counts[name] || 0) + 1;
        });
        return counts;
    }

    function loadShadow() {
        return config.local.getLocalState(SHADOW_KEY).then(function (stored) {
            var value = stored && typeof stored === 'object' ? stored : null;
            if (!value || value.accountUid !== config.accountUid || !value.entries) {
                shadow = { accountUid: config.accountUid, initialized: false, entries: {}, revisions: {} };
                return shadow;
            }
            shadow = {
                accountUid: value.accountUid,
                initialized: Boolean(value.initialized),
                entries: value.entries && typeof value.entries === 'object' ? value.entries : {},
                revisions: value.revisions && typeof value.revisions === 'object' ? value.revisions : {}
            };
            return shadow;
        }).catch(function (error) {
            console.warn('Unable to read the local sync state:', error);
            shadow = { accountUid: config.accountUid, initialized: false, entries: {}, revisions: {} };
            return shadow;
        });
    }

    function saveShadow() {
        clearTimeout(saveShadowTimer);
        saveShadowTimer = null;
        if (!config.local) return Promise.resolve();
        return config.local.setLocalState(SHADOW_KEY, {
            accountUid: shadow.accountUid,
            initialized: shadow.initialized,
            entries: shadow.entries,
            revisions: shadow.revisions,
            savedAt: Date.now()
        }).catch(function (error) {
            console.warn('Unable to store the local sync state:', error);
        });
    }

    function saveShadowSoon() {
        clearTimeout(saveShadowTimer);
        saveShadowTimer = setTimeout(function () {
            saveShadowTimer = null;
            saveShadow();
        }, 400);
    }

    function plan(localMap, cloudMap, mode, onlyCollections) {
        var result = { push: [], pull: [], deleteLocal: [], deleteCloud: [], shadow: {}, conflicts: 0 };
        var keys = new Set();
        function inScope(key) {
            if (!onlyCollections || !onlyCollections.length) return true;
            return onlyCollections.indexOf(String(key).split('/')[0]) !== -1;
        }
        localMap.forEach(function (value, key) { if (inScope(key)) keys.add(key); });
        cloudMap.forEach(function (value, key) { if (inScope(key)) keys.add(key); });
        Object.keys(shadow.entries).forEach(function (key) { if (inScope(key)) keys.add(key); });

        keys.forEach(function (key) {
            var localData = localMap.has(key) ? localMap.get(key) : null;
            var cloudData = cloudMap.has(key) ? cloudMap.get(key) : null;
            var localHash = localData ? hashData(localData) : null;
            var cloudHash = cloudData ? hashData(cloudData) : null;
            var shadowHash = shadow.entries[key] || null;

            if (mode === 'local-wins') {
                if (localData) {
                    result.push.push({ key: key, data: localData });
                    result.shadow[key] = localHash;
                } else if (cloudData) {
                    result.deleteCloud.push(key);
                }
                return;
            }
            if (mode === 'cloud-wins') {
                if (cloudData) {
                    result.pull.push({ key: key, data: cloudData });
                    result.shadow[key] = cloudHash;
                } else if (localData) {
                    result.deleteLocal.push(key);
                }
                return;
            }

            if (localData && cloudData) {
                if (localHash === cloudHash) {
                    result.shadow[key] = localHash;
                    return;
                }
                if (shadowHash && localHash === shadowHash) {
                    result.pull.push({ key: key, data: cloudData });
                    result.shadow[key] = cloudHash;
                    return;
                }
                if (shadowHash && cloudHash === shadowHash) {
                    result.push.push({ key: key, data: localData });
                    result.shadow[key] = localHash;
                    return;
                }
                result.conflicts += 1;
                if (documentTimestamp(localData) > documentTimestamp(cloudData)) {
                    result.push.push({ key: key, data: localData });
                    result.shadow[key] = localHash;
                } else {
                    result.pull.push({ key: key, data: cloudData });
                    result.shadow[key] = cloudHash;
                }
                return;
            }
            if (localData && !cloudData) {
                if (!shadowHash) {
                    result.push.push({ key: key, data: localData });
                    result.shadow[key] = localHash;
                    return;
                }
                if (localHash === shadowHash) {
                    result.deleteLocal.push(key);
                    return;
                }
                result.push.push({ key: key, data: localData });
                result.shadow[key] = localHash;
                return;
            }
            if (!localData && cloudData) {
                if (!shadowHash) {
                    result.pull.push({ key: key, data: cloudData });
                    result.shadow[key] = cloudHash;
                    return;
                }
                if (cloudHash === shadowHash) {
                    result.deleteCloud.push(key);
                    return;
                }
                result.pull.push({ key: key, data: cloudData });
                result.shadow[key] = cloudHash;
                return;
            }
        });
        return result;
    }

    async function applyCloudWrites(items, deletes) {
        var failures = [];
        var operations = items.map(function (item) {
            return { type: 'set', key: item.key, data: item.data };
        }).concat(deletes.map(function (key) {
            return { type: 'delete', key: key };
        }));
        for (var start = 0; start < operations.length; start += BATCH_LIMIT) {
            var chunk = operations.slice(start, start + BATCH_LIMIT);
            var batch = config.cloud.batch();
            chunk.forEach(function (operation) {
                var ref = cloudDocRef(operation.key);
                if (operation.type === 'delete') batch.delete(ref);
                else batch.set(ref, operation.data);
            });
            try {
                await batch.commit();
            } catch (error) {
                console.error('Cloud sync write failed:', error);
                chunk.forEach(function (operation) { failures.push(operation); });
            }
        }
        return failures;
    }

    async function applyLocalWrites(items, deletes) {
        var failures = [];
        for (var index = 0; index < deletes.length; index += 1) {
            try {
                await localDocRef(deletes[index]).delete();
            } catch (error) {
                console.error('Local sync delete failed:', error);
                failures.push(deletes[index]);
            }
        }
        for (var itemIndex = 0; itemIndex < items.length; itemIndex += 1) {
            try {
                await localDocRef(items[itemIndex].key).set(items[itemIndex].data);
            } catch (error) {
                console.error('Local sync write failed:', error);
                failures.push(items[itemIndex].key);
            }
        }
        return failures;
    }

    async function runReconcile(mode) {
        if (!config.local || !config.cloud) return null;
        setStatus({ state: 'syncing', error: '' });
        try {
            var localMap = await readLocalAll();
            var pull = await readCloudChanges(mode !== 'auto');
            var cloudMap = pull.cloudMap;
            var work = plan(localMap, cloudMap, mode, pull.changed);
            var failedPush = await applyCloudWrites(work.push, work.deleteCloud);
            var failedLocal = await applyLocalWrites(work.pull, work.deleteLocal);

            Object.keys(work.shadow).forEach(function (key) {
                shadow.entries[key] = work.shadow[key];
            });
            failedPush.forEach(function (operation) {
                var key = operation.key;
                delete shadow.entries[key];
            });
            failedLocal.forEach(function (key) {
                delete shadow.entries[key];
            });
            Object.keys(work.shadow).forEach(function (key) {
                if (!work.shadow[key]) delete shadow.entries[key];
            });
            // Drop shadow entries for keys that no longer exist on either side.
            Object.keys(shadow.entries).forEach(function (key) {
                if (!localMap.has(key) && !cloudMap.has(key) && !work.shadow[key]) delete shadow.entries[key];
            });
            shadow.initialized = true;
            if (!failedPush.length && !failedLocal.length) shadow.revisions = pull.revisions;
            await saveShadow();
            setStatus({
                state: failedPush.length || failedLocal.length ? 'error' : 'synced',
                lastSyncAt: Date.now(),
                pushed: work.push.length,
                pulled: work.pull.length,
                deleted: work.deleteLocal.length + work.deleteCloud.length,
                error: failedPush.length || failedLocal.length ? 'تعذر إكمال بعض عناصر المزامنة.' : ''
            });
            return {
                pushed: work.push.length,
                pulled: work.pull.length,
                deletedLocal: work.deleteLocal.length,
                deletedCloud: work.deleteCloud.length,
                conflicts: work.conflicts,
                failed: failedPush.length + failedLocal.length,
                localCount: localMap.size,
                cloudCount: cloudMap.size,
                collectionsRead: pull.changed.length
            };
        } catch (error) {
            console.error('Sync pass failed:', error);
            setStatus({ state: 'error', error: error && error.message ? error.message : 'تعذرت المزامنة.' });
            throw error;
        }
    }

    function reconcile(mode) {
        var nextMode = mode || 'auto';
        if (syncPromise) {
            queued = true;
            return syncPromise.then(function () {
                if (!queued) return null;
                queued = false;
                return reconcile('auto');
            });
        }
        syncPromise = runReconcile(nextMode).finally(function () {
            syncPromise = null;
        });
        return syncPromise;
    }

    function isRecordDocument(collection, data) {
        if (!data) return false;
        // Counters and bookkeeping documents live inside the record collections; a document
        // only counts as shop data when it carries the fields a real record has.
        if (collection === 'sales') {
            return data.type !== 'sale-counter' &&
                (data.itemId !== undefined || data.quantity !== undefined || data.saleNumber !== undefined);
        }
        if (collection === 'purchaseInvoices' || collection === 'purchaseOrders') {
            return data.type !== 'purchaseOrderCounter' &&
                Boolean((Array.isArray(data.items) && data.items.length) || data.serialNumber !== undefined ||
                    data.recordType === 'purchaseOrder' || data.recordType === 'purchaseInvoice');
        }
        return true;
    }

    function countRecords(map) {
        var total = 0;
        map.forEach(function (value, key) {
            var parts = key.split('/');
            if (RECORD_COLLECTIONS.indexOf(parts[0]) === -1) return;
            if (isRecordDocument(parts[0], value)) total += 1;
        });
        return total;
    }

    async function countCloudCollection(name) {
        var query = cloudCollection(name);
        try {
            if (query && typeof query.count === 'function') {
                var counted = await query.count().get();
                return Number(counted.data().count) || 0;
            }
        } catch (error) {
            console.warn('Unable to count ' + name + ' on the account:', error);
        }
        var map = new Map();
        await readCollectionDocs(query, name, map);
        var total = 0;
        map.forEach(function (value, key) { if (isRecordDocument(name, value)) total += 1; });
        return total;
    }

    async function inspect() {
        var localMap = await readLocalAll();
        var localRecords = countRecords(localMap);
        var firstSync = !shadow.initialized || shadow.accountUid !== config.accountUid;
        var cloudRecords = 0;
        var cloudCollections = {};
        // The question only matters when this device holds real records: an empty device
        // adopts the account as it is. Counting is a cheap aggregation, not a document read.
        if (firstSync && localRecords > 0) {
            for (var index = 0; index < COUNTED_COLLECTIONS.length; index += 1) {
                var name = COUNTED_COLLECTIONS[index];
                var count = await countCloudCollection(name);
                if (count) cloudCollections[name] = count;
                cloudRecords += count;
            }
        }
        return {
            localCount: localMap.size,
            cloudCount: cloudRecords,
            localRecords: localRecords,
            cloudRecords: cloudRecords,
            localCollections: countByCollection(localMap),
            cloudCollections: cloudCollections,
            hasShadow: Boolean(shadow.initialized) && shadow.accountUid === config.accountUid,
            needsDecision: firstSync && localRecords > 0 && cloudRecords > 0
        };
    }

    async function backupSide(side, map) {
        if (!config.local) return '';
        var payload = {};
        map.forEach(function (value, key) { payload[key] = value; });
        var key = BACKUP_KEY_PREFIX + side + '-' + Date.now();
        try {
            await config.local.setLocalState(key, { side: side, createdAt: Date.now(), documents: payload });
            return key;
        } catch (error) {
            console.warn('Unable to store a sync backup:', error);
            return '';
        }
    }

    // Test/support helpers: run the merge decision on plain objects without touching a database.
    function planFor(localDocs, cloudDocs, mode) {
        return plan(new Map(Object.entries(localDocs || {})), new Map(Object.entries(cloudDocs || {})), mode || 'auto');
    }

    function setShadowEntries(entries, accountUid, revisions) {
        shadow = {
            accountUid: accountUid || config.accountUid,
            initialized: true,
            entries: entries || {},
            revisions: revisions || {}
        };
        return shadow;
    }

    // A change made on the device while an account is connected (for example a sale rung up
    // offline, or a deletion) is pushed on the next pass. The device copy is compared first so
    // ordinary cloud traffic does not trigger a full round trip.
    async function checkLocalChanges() {
        if (!config.local || !config.cloud) return;
        if (localCheckRunning) {
            localCheckQueued = true;
            return;
        }
        localCheckRunning = true;
        try {
            var localMap = await readLocalAll();
            var changed = false;
            localMap.forEach(function (data, key) {
                if (shadow.entries[key] !== hashData(data)) changed = true;
            });
            if (!changed) {
                Object.keys(shadow.entries).forEach(function (key) {
                    if (!localMap.has(key)) changed = true;
                });
            }
            if (changed) await reconcile('auto');
        } catch (error) {
            console.warn('Unable to check the device copy for changes:', error);
        } finally {
            localCheckRunning = false;
            if (localCheckQueued) {
                localCheckQueued = false;
                scheduleLocalCheck();
            }
        }
    }

    function scheduleLocalCheck() {
        clearTimeout(localCheckTimer);
        localCheckTimer = setTimeout(function () {
            localCheckTimer = null;
            checkLocalChanges();
        }, 3000);
    }

    function bumpRevision(name) {
        if (!name) return;
        shadow.revisions = shadow.revisions || {};
        shadow.revisions['revision_' + name] = revisionOf(shadow.revisions, name) + 1;
        saveShadowSoon();
    }

    async function backupLocalSide() {
        return backupSide('device', await readLocalAll());
    }

    async function backupCloudSide() {
        return backupSide('account', await readCloudAll());
    }

    function configure(options) {
        var next = options || {};
        var changedAccount = String(next.accountUid || '') !== config.accountUid;
        config.localUid = String(next.localUid || '');
        config.accountUid = String(next.accountUid || '');
        config.local = next.local || null;
        config.cloud = next.cloud || null;
        if (changedAccount) {
            shadow = { accountUid: config.accountUid, initialized: false, entries: {} };
        }
        return config;
    }

    function handleCloudChange(collectionName, change) {
        var key = collectionName + '/' + change.doc.id;
        var cloudData = change.type === 'removed' ? null : normalize(change.doc.data() || {}) || {};
        var cloudHash = cloudData ? hashData(cloudData) : null;
        var shadowHash = shadow.entries[key] || null;
        if (cloudData && shadowHash === cloudHash) return;
        return localDocRef(key).get().then(function (snapshot) {
            var localData = snapshot && snapshot.exists ? normalize(snapshot.data() || {}) || {} : null;
            var localHash = localData ? hashData(localData) : null;
            if (localHash === cloudHash) {
                if (cloudHash) shadow.entries[key] = cloudHash;
                else delete shadow.entries[key];
                saveShadowSoon();
                return null;
            }
            var localChanged = Boolean(shadowHash) && localHash !== shadowHash;
            if (localChanged) {
                if (!cloudData || documentTimestamp(localData) > documentTimestamp(cloudData)) {
                    return applyCloudWrites([{ key: key, data: localData }], []).then(function (failures) {
                        if (!failures.length) shadow.entries[key] = localHash;
                        saveShadowSoon();
                    });
                }
            }
            if (cloudData) {
                return localDocRef(key).set(cloudData).then(function () {
                    shadow.entries[key] = cloudHash;
                    saveShadowSoon();
                });
            }
            if (shadowHash && localHash === shadowHash) {
                return localDocRef(key).delete().then(function () {
                    delete shadow.entries[key];
                    saveShadowSoon();
                });
            }
            return null;
        }).catch(function (error) {
            console.warn('Unable to apply a cloud change locally:', error);
        });
    }

    function attachListeners() {
        detachListeners();
        if (!config.cloud) return;
        // Cloud listeners on every collection cost one full read of each collection every
        // time the app starts. The reconcile pass already compares revision counters and
        // fetches only what moved, so the device copy is kept in step without them.
        if (config.local && typeof config.local.onLocalChange === 'function') {
            try {
                localWatcher = config.local.onLocalChange(scheduleLocalCheck);
            } catch (error) {
                console.warn('Unable to watch the device copy for changes:', error);
            }
        }
        running = true;
    }

    function detachListeners() {
        clearTimeout(localCheckTimer);
        localCheckTimer = null;
        if (localWatcher) {
            try { localWatcher(); } catch (error) { console.warn('Unable to stop the local change watcher.', error); }
            localWatcher = null;
        }
        listeners.forEach(function (unsubscribe) {
            try { unsubscribe(); } catch (error) { console.warn('Unable to stop a sync listener.', error); }
        });
        listeners = [];
    }

    async function start(options) {
        configure(options);
        await loadShadow();
        var result = await reconcile('auto');
        attachListeners();
        running = true;
        return result;
    }

    function stop() {
        detachListeners();
        running = false;
        setStatus({ state: 'idle' });
    }

    function isRunning() {
        return running;
    }

    global.XMetalLocalSync = {
        collections: ROOT_COLLECTIONS.slice(),
        configure: configure,
        loadShadow: loadShadow,
        inspect: inspect,
        reconcile: reconcile,
        backupSide: backupSide,
        backupLocalSide: backupLocalSide,
        backupCloudSide: backupCloudSide,
        start: start,
        stop: stop,
        isRunning: isRunning,
        status: statusSnapshot,
        hashData: hashData,
        planFor: planFor,
        setShadowEntries: setShadowEntries,
        bumpRevision: bumpRevision
    };
})(window);
