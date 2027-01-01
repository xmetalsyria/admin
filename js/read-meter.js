/* Firestore read meter: counts the documents the app actually pays for.
 *
 * It is inert unless it is switched on, so it costs nothing in normal use:
 *   - add ?readmeter=1 to the app URL, or
 *   - run localStorage.setItem('xmReadMeter', '1') once, and reload.
 *
 * While on, every collection/document read and every listener's first snapshot
 * is counted per collection, and window.__xmReads.summary() returns the totals.
 * Cache-served reads are recorded but not counted, because they are not billed.
 */
(function (global) {
    'use strict';

    var enabled = false;
    try {
        var params = new URLSearchParams(global.location.search || '');
        enabled = params.get('readmeter') === '1' ||
            global.localStorage.getItem('xmReadMeter') === '1';
    } catch (error) {
        enabled = false;
    }
    if (!enabled) return;
    if (global.__xmReads && global.__xmReads.installed) return;

    var state = {
        installed: true,
        startedAt: Date.now(),
        reads: 0,
        docs: 0,
        cacheReads: 0,
        calls: []
    };
    global.__xmReads = state;

    function pathOf(reference) {
        try {
            if (reference && typeof reference.path === 'string' && reference.path) return reference.path;
        } catch (error) { /* fall through */ }
        try {
            var delegate = reference && reference._delegate;
            if (delegate && delegate._query && delegate._query.path) {
                var path = delegate._query.path;
                return typeof path.canonicalString === 'function' ? path.canonicalString() : String(path);
            }
            if (delegate && delegate.path) {
                return typeof delegate.path.canonicalString === 'function'
                    ? delegate.path.canonicalString()
                    : String(delegate.path);
            }
        } catch (error) { /* fall through */ }
        return 'unknown';
    }

    function labelFor(path, isDocument) {
        var parts = String(path).split('/');
        if (parts.length >= 3 && parts[0] === 'users') {
            var rest = parts.slice(2);
            if (isDocument) rest = rest.slice(0, rest.length - 1);
            return rest.join('/') || path;
        }
        return path;
    }

    function record(kind, reference, snapshot, options, isDocument) {
        var path = pathOf(reference);
        var label = labelFor(path, isDocument);
        var docs = snapshot && snapshot.docs ? snapshot.docs.length : 1;
        var fromCache = Boolean(snapshot && snapshot.metadata && snapshot.metadata.fromCache);
        var source = (options && options.source) || (fromCache ? 'cache' : 'server');
        var billed = source !== 'cache' && !fromCache;
        var entry = {
            at: Date.now(),
            kind: kind,
            path: label,
            docs: docs,
            source: source,
            billed: billed
        };
        state.calls.push(entry);
        if (billed) {
            state.reads += 1;
            state.docs += docs;
        } else {
            state.cacheReads += 1;
        }
        return entry;
    }

    function optionsOf(args) {
        return args[0] && typeof args[0] === 'object' && !Array.isArray(args[0]) ? args[0] : null;
    }

    function patchQueries(firestore) {
        var queryPrototype = firestore.Query && firestore.Query.prototype;
        var documentPrototype = firestore.DocumentReference && firestore.DocumentReference.prototype;
        if (!queryPrototype || !documentPrototype) return false;
        if (queryPrototype.__xmReadMeter) return true;

        var originalGet = queryPrototype.get;
        queryPrototype.get = function () {
            var self = this;
            var args = Array.prototype.slice.call(arguments);
            return originalGet.apply(self, args).then(function (snapshot) {
                record('query', self, snapshot, optionsOf(args), false);
                return snapshot;
            });
        };

        var originalDocumentGet = documentPrototype.get;
        documentPrototype.get = function () {
            var self = this;
            var args = Array.prototype.slice.call(arguments);
            return originalDocumentGet.apply(self, args).then(function (snapshot) {
                record('document', self, snapshot, optionsOf(args), true);
                return snapshot;
            });
        };

        var originalOnSnapshot = queryPrototype.onSnapshot;
        if (typeof originalOnSnapshot === 'function') {
            queryPrototype.onSnapshot = function () {
                var self = this;
                var args = Array.prototype.slice.call(arguments);
                var callback = args[0];
                var first = true;
                if (typeof callback === 'function') {
                    args[0] = function (snapshot) {
                        if (first) {
                            first = false;
                            record('listener', self, snapshot, null, false);
                        }
                        return callback.apply(this, arguments);
                    };
                }
                return originalOnSnapshot.apply(self, args);
            };
        }

        var originalDocumentOnSnapshot = documentPrototype.onSnapshot;
        if (typeof originalDocumentOnSnapshot === 'function') {
            documentPrototype.onSnapshot = function () {
                var self = this;
                var args = Array.prototype.slice.call(arguments);
                var callback = args[0];
                var first = true;
                if (typeof callback === 'function') {
                    args[0] = function (snapshot) {
                        if (first) {
                            first = false;
                            record('document-listener', self, snapshot, null, true);
                        }
                        return callback.apply(this, arguments);
                    };
                }
                return originalDocumentOnSnapshot.apply(self, args);
            };
        }

        queryPrototype.__xmReadMeter = true;
        return true;
    }

    function summary() {
        var byLabel = {};
        state.calls.forEach(function (call) {
            var key = call.path;
            if (!byLabel[key]) byLabel[key] = { calls: 0, docs: 0, billedCalls: 0 };
            byLabel[key].calls += 1;
            byLabel[key].docs += call.docs;
            if (call.billed) byLabel[key].billedCalls += 1;
        });
        return {
            billedReads: state.reads,
            billedDocs: state.docs,
            cacheServed: state.cacheReads,
            byCollection: byLabel,
            calls: state.calls.slice()
        };
    }

    state.summary = summary;
    state.reset = function () {
        state.calls = [];
        state.reads = 0;
        state.docs = 0;
        state.cacheReads = 0;
    };

    var attempts = 0;
    (function install() {
        attempts += 1;
        var firestore = global.firebase && global.firebase.firestore;
        if (firestore && patchQueries(firestore)) return;
        if (attempts > 200) return;
        global.setTimeout(install, 50);
    }());
}(window));
