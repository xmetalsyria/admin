(function () {
    'use strict';

    var $ = function (id) { return document.getElementById(id); };
    var auth = window.firebaseAuth || null;
    var helpers = window.XMetalInventoryCountHelpers;
    var appHelpers = window.XMetalMobileSalesHelpers;
    var inventorySessionHandoffKey = 'xmetalInventoryCountSession:' + String(window.firebaseProjectId || 'idara');
    var database = null;
    var onlineWrites = null;
    var activeUser = null;
    var authGeneration = 0;
    var isBusy = false;
    var editingEntryId = '';
    var sessions = [];
    var categories = [];
    var categoryDropdown = null;
    var letterDropdown = null;
    var locationDropdown = null;
    var locationOptions = [];
    var session = null;
    var entries = [];
    var selectedStockScope = 'available';
    var selectedCountMode = 'alphabetical';
    var selectedCategoryId = '';
    var selectedLetter = '';
    var selectedLocation = '';
    var ACTIVE_STATUSES = ['initializing', 'migrating', 'active', 'review', 'applying', 'needs_review'];
    var LIVE_SESSION_SCHEMA_VERSION = 2;
    var APPLY_BATCH_SIZE = 150;

    function escapeHtml(value) {
        return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, function (character) {
            return {
                '&': '&amp;',
                '<': '&lt;',
                '>': '&gt;',
                '"': '&quot;',
                "'": '&#39;'
            }[character];
        });
    }

    function formatNumber(value) {
        return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(Number(value) || 0);
    }

    function formatMoney(value) {
        return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(Number(value) || 0);
    }

    function formatDate(value) {
        var timestamp = Number(value);
        if (!Number.isFinite(timestamp) || timestamp <= 0) return 'وقت غير معروف';
        return new Intl.DateTimeFormat('ar-SY', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(timestamp));
    }

    function showError(message) {
        var errorElement = $('inventoryCountError');
        errorElement.textContent = message || '';
        errorElement.hidden = !message;
    }

    function clearFeedback() {
        showError('');
    }

    function setBusy(busy) {
        isBusy = Boolean(busy);
    }

    function setVisiblePanel(panelId) {
        ['inventoryCountHome', 'inventoryCountWork', 'inventoryCountReview', 'inventoryCountApplying', 'inventoryCountCompleted'].forEach(function (id) {
            $(id).hidden = id !== panelId;
        });
    }

    function currentUserCollection(name) {
        if (!activeUser || !activeUser.uid || !database) {
            throw new Error('انتهت جلسة التطبيق؛ ارجع إلى التطبيق وحاول مجددًا.');
        }
        return database.collection('users').doc(activeUser.uid).collection(name);
    }

    function sessionReference(sessionId) {
        return currentUserCollection('inventoryCountSessions').doc(String(sessionId));
    }

    function entriesReference(sessionId) {
        return sessionReference(sessionId).collection('entries');
    }

    function writeCollection(name) {
        if (activeUser && activeUser.isAnonymous) return currentUserCollection(name);
        if (!onlineWrites) throw new Error('خدمة الحفظ الآمن غير متاحة.');
        return onlineWrites.wrapCollection(currentUserCollection(name));
    }

    function isGuestUser() {
        return Boolean(activeUser && activeUser.isAnonymous);
    }

    function readFromCurrentAccount(reference) {
        return isGuestUser() ? reference.get() : reference.get({ source: 'server' });
    }

    function getActiveInventorySessions() {
        var collection = currentUserCollection('inventoryCountSessions');
        if (!isGuestUser()) return collection.where('status', 'in', ACTIVE_STATUSES).get({ source: 'server' });
        return collection.get().then(function (snapshot) {
            return {
                docs: snapshot.docs.filter(function (document) {
                    return ACTIVE_STATUSES.indexOf((document.data() || {}).status) !== -1;
                })
            };
        });
    }

    function getAllInventorySessions() {
        return readFromCurrentAccount(currentUserCollection('inventoryCountSessions'));
    }

    function createWriteBatch() {
        if (isGuestUser()) return database.batch();
        if (!onlineWrites) throw new Error('خدمة الحفظ الآمن غير متاحة.');
        return onlineWrites.batch(database);
    }

    function runInventoryTransaction(updateFunction) {
        if (isGuestUser()) return database.runTransaction(updateFunction);
        if (!onlineWrites) throw new Error('خدمة الحفظ الآمن غير متاحة.');
        return onlineWrites.runTransaction(database, updateFunction);
    }

    function incrementStockRevision() {
        return isGuestUser()
            ? window.XMetalGuestLocalStore.increment(1)
            : window.firebase.firestore.FieldValue.increment(1);
    }

    function isComplete(entry) {
        return entry.status === 'counted' || entry.status === 'applied' || entry.status === 'excluded';
    }

    function hasIncompleteEntries(sourceEntries) {
        return sourceEntries.some(function (entry) { return !isComplete(entry); });
    }

    function findNextIncomplete(sourceEntries, fromIndex, wrap) {
        if (!sourceEntries.length) return -1;
        var start = Math.max(-1, Number(fromIndex));
        for (var index = start + 1; index < sourceEntries.length; index += 1) {
            if (!isComplete(sourceEntries[index])) return index;
        }
        if (wrap) {
            for (var wrappedIndex = 0; wrappedIndex <= Math.min(start, sourceEntries.length - 1); wrappedIndex += 1) {
                if (!isComplete(sourceEntries[wrappedIndex])) return wrappedIndex;
            }
        }
        return -1;
    }

    function countableProducts(sourceEntries) {
        return sourceEntries.filter(function (entry) {
            return entry.status === 'counted' || entry.status === 'applied';
        }).length;
    }

    function canEditAppliedEntry(entry) {
        return Number(session && session.schemaVersion) >= LIVE_SESSION_SCHEMA_VERSION &&
            helpers.normalizeQuantity(entry.appliedQuantity) !== null &&
            helpers.normalizeStockRevision(entry.stockRevisionAfterCount) !== null &&
            Object.prototype.hasOwnProperty.call(entry, 'appliedUpdatedAt');
    }

    function sessionStatusLabel(status) {
        return {
            initializing: 'جارٍ تجهيزها',
            migrating: 'جارٍ تحديثها',
            active: 'قيد التقدم',
            review: 'بانتظار الإنهاء',
            applying: 'جارٍ استكمال اعتمادها',
            needs_review: 'تحتاج إعادة عدّ',
            applied: 'مكتملة',
            completed: 'مكتملة',
            abandoned: 'ملغاة',
            cancelled: 'ملغاة'
        }[status] || 'جلسة محفوظة';
    }

    function sessionScopeLabel(savedSession) {
        if (savedSession.countMode === 'category') {
            return 'حسب الفئة: ' + String(savedSession.categoryName || 'فئة غير متاحة');
        }
        if (savedSession.sortMode === 'rack') {
            return savedSession.locationFilterLabel
                ? 'حسب المكان: ' + String(savedSession.locationFilterLabel)
                : 'حسب المكان';
        }
        return savedSession.initialLetterLabel
            ? 'أبجديًا: ' + String(savedSession.initialLetterLabel)
            : 'أبجديًا';
    }

    function getCurrencyLabel(currencySession) {
        return currencySession.secondaryCurrencyEnabled
            ? currencySession.secondaryCurrencyName || 'العملة الثانوية'
            : '$';
    }

    // The count page reads the app's currency settings when it starts a session;
    // this keeps the chosen display mode for sessions created before the mode was
    // stored on the session itself.
    var displayCurrencyMode = 'primary';

    function formatCapital(summary, currencySession) {
        var primary = formatMoney(summary.capitalPrimary) + ' $';
        var rate = helpers.finiteNumber(currencySession.exchangeRate);
        if (!currencySession.secondaryCurrencyEnabled || rate === null || rate <= 0) {
            return '<span dir="auto">' + escapeHtml(primary) + '</span>';
        }
        var secondary = Math.round(summary.capitalPrimary * rate);
        var requestedMode = currencySession.defaultPriceDisplayCurrency || displayCurrencyMode;
        var displayMode = ['primary', 'secondary', 'both'].indexOf(requestedMode) !== -1
            ? requestedMode
            : 'primary';
        if (displayMode === 'primary') {
            return '<span dir="auto">' + escapeHtml(primary) + '</span>';
        }
        if (displayMode === 'secondary') {
            return '<span dir="ltr"><bdi dir="ltr">' + escapeHtml(formatNumber(secondary)) + '</bdi></span>' +
                '<span dir="auto"> ' + escapeHtml(currencySession.secondaryCurrencyName || 'العملة الثانوية') + '</span>';
        }
        return '<span dir="auto">' + escapeHtml(primary) + '</span>' +
            '<span class="inventory-count-summary-capital-separator" aria-hidden="true">·</span>' +
            '<span dir="ltr"><bdi dir="ltr">' + escapeHtml(formatNumber(secondary)) +
            '</bdi><bdi dir="auto">' + escapeHtml(getCurrencyLabel(currencySession)) + '</bdi></span>';
    }

    function renderSummary(containerId) {
        var container = $(containerId);
        var summary = helpers.summarizeEntries(entries);
        var differencesClass = summary.differences
            ? ' inventory-count-summary-card--differences-active'
            : '';
        container.innerHTML =
            '<article class="inventory-count-summary-card inventory-count-summary-card--products"><span class="inventory-count-summary-label"><i class="fas fa-boxes-stacked" aria-hidden="true"></i>المنتجات</span><strong><bdi dir="ltr">' +
                formatNumber(summary.countedProducts) + ' / ' + formatNumber(summary.totalProducts) +
                '</bdi></strong>' +
                (summary.excludedProducts ? '<small>مستبعدة: ' + formatNumber(summary.excludedProducts) + '</small>' : '') +
                '</article>' +
            '<article class="inventory-count-summary-card inventory-count-summary-card--pieces"><span class="inventory-count-summary-label"><i class="fas fa-cubes" aria-hidden="true"></i>القطع</span><strong>' +
                formatNumber(summary.countedPieces) + '</strong></article>' +
            '<article class="inventory-count-summary-card inventory-count-summary-card--capital"><span class="inventory-count-summary-label"><i class="fas fa-wallet" aria-hidden="true"></i>رأس المال</span><strong class="inventory-count-summary-capital">' +
                formatCapital(summary, session || {}) + '</strong>' +
                (summary.missingCostProducts ? '<small>بلا سعر شراء: ' + formatNumber(summary.missingCostProducts) + '</small>' : '') +
                '</article>' +
            '<article class="inventory-count-summary-card inventory-count-summary-card--differences' + differencesClass + '"><span class="inventory-count-summary-label"><i class="fas fa-arrows-left-right" aria-hidden="true"></i>الفروقات</span><strong>' +
                formatNumber(summary.differences) + '</strong></article>';
        return summary;
    }

    function renderHome() {
        setVisiblePanel('inventoryCountHome');
        var activeSessions = sessions.filter(function (savedSession) {
            return ACTIVE_STATUSES.indexOf(savedSession.status) !== -1;
        });
        var list = $('inventorySessionList');
        $('inventoryOpenSessions').hidden = activeSessions.length === 0;
        $('inventoryStartButton').hidden = activeSessions.length > 0;
        $('inventoryCountSetup').hidden = activeSessions.length > 0;
        list.replaceChildren();
        var activeWrapper = document.createElement('div');
        activeWrapper.className = 'inventory-count-session-list';
        activeSessions.forEach(function (savedSession) {
            activeWrapper.appendChild(renderSessionCard(savedSession, true));
        });
        list.appendChild(activeWrapper);

        var historyList = $('inventoryCountHistoryList');
        historyList.replaceChildren();
        var historySessions = sessions.filter(function (savedSession) {
            return ACTIVE_STATUSES.indexOf(savedSession.status) === -1;
        });
        $('inventoryCountHistory').hidden = historySessions.length === 0;
        if (historySessions.length) {
            var historyWrapper = document.createElement('div');
            historyWrapper.className = 'inventory-count-session-list';
            historySessions.forEach(function (savedSession) {
                historyWrapper.appendChild(renderSessionCard(savedSession, false));
            });
            historyList.appendChild(historyWrapper);
        }
    }

    function renderCountProgress(summary) {
        var processed = summary.countedProducts + summary.excludedProducts;
        var total = summary.totalProducts;
        var percent = total ? Math.min(100, Math.round(processed / total * 100)) : 0;
        $('inventoryProgressText').textContent = formatNumber(processed) + ' من ' + formatNumber(total) + ' منتجًا تمت مراجعته';
        $('inventoryProgressPercent').textContent = percent + '%';
        $('inventoryProgressBar').style.width = percent + '%';
    }

    function renderSessionCard(savedSession, canResume) {
        var progress = helpers.finiteNumber(savedSession.completedCount) || 0;
        var total = helpers.finiteNumber(savedSession.totalProducts) || 0;
        var status = sessionStatusLabel(savedSession.status);
        var card = document.createElement('article');
        card.className = 'inventory-count-session-card';
        card.innerHTML =
            '<div class="inventory-count-session-info"><strong>' + escapeHtml(status) + '</strong>' +
            '<small>' + escapeHtml(formatDate(savedSession.createdAt)) + ' · ' +
            escapeHtml(sessionScopeLabel(savedSession)) + ' · ' +
            formatNumber(progress) + ' من ' + formatNumber(total) + ' منتجًا مكتملًا</small></div>' +
            (canResume
                ? '<div class="inventory-count-session-actions">' +
                    '<button type="button" data-resume-session="' + escapeHtml(savedSession.id) + '">' +
                    escapeHtml(savedSession.status === 'applying' ? 'استكمال الاعتماد' : 'استكمال الجرد') +
                    '</button>' +
                    (['initializing', 'migrating', 'active', 'review', 'needs_review'].includes(savedSession.status)
                        ? '<button type="button" data-abandon-session="' + escapeHtml(savedSession.id) + '">إلغاء الجلسة</button>'
                        : '') +
                    '</div>'
                : '<span class="inventory-count-session-status">' + escapeHtml(status) + '</span>');
        return card;
    }

    function rackKey(entry) {
        var rackNumber = appHelpers.normalizeRackNumber(entry.location);
        return rackNumber === null ? 'unassigned' : 'rack:' + rackNumber;
    }

    function inventoryLocationKey(product) {
        var rackNumber = appHelpers.normalizeRackNumber(product.location);
        if (rackNumber !== null) return 'rack:' + rackNumber;
        var legacyLocation = String(product.legacyLocation || '').trim();
        return legacyLocation ? 'legacy:' + legacyLocation : '';
    }

    function mapInventoryProduct(document) {
        var data = document.data() || {};
        var rackNumber = appHelpers.normalizeRackNumber(data.location);
        var oldLocation = data.location === null || data.location === undefined ? '' : String(data.location).trim();
        var product = {
            id: document.id,
            name: String(data.name || '').trim() || 'منتج بدون اسم',
            categoryId: String(data.categoryId || ''),
            categoryName: String(data.categoryName || '').trim(),
            location: rackNumber,
            legacyLocation: rackNumber === null ? oldLocation : '',
            expectedQuantity: helpers.normalizeQuantity(data.quantity),
            purchasePrice: helpers.normalizePurchasePrice(data.purchasePrice)
        };
        product.inventoryLocationKey = inventoryLocationKey(product);
        return product;
    }

    function nextRackEntryIndex(sourceEntries, changedEntry) {
        var groups = helpers.groupEntriesByRack(sourceEntries);
        var currentGroupIndex = groups.findIndex(function (group) { return group.key === rackKey(changedEntry); });
        if (currentGroupIndex < 0) return findNextIncomplete(sourceEntries, Number(changedEntry.sequence), true);

        var currentGroup = groups[currentGroupIndex];
        var incompleteInCurrentGroup = currentGroup.entries.find(function (entry) { return !isComplete(entry); });
        if (incompleteInCurrentGroup) return Number(incompleteInCurrentGroup.sequence);

        var laterGroup = groups.slice(currentGroupIndex + 1).find(function (group) {
            return group.entries.some(function (entry) { return !isComplete(entry); });
        });
        if (laterGroup) {
            return Number(laterGroup.entries.find(function (entry) { return !isComplete(entry); }).sequence);
        }
        var anyIncomplete = groups.find(function (group) {
            return group.entries.some(function (entry) { return !isComplete(entry); });
        });
        return anyIncomplete
            ? Number(anyIncomplete.entries.find(function (entry) { return !isComplete(entry); }).sequence)
            : -1;
    }

    function currentVisibleEntries() {
        if (!session || !entries.length) return [];
        if (session.sortMode !== 'rack') {
            var index = Math.max(0, Math.min(Number(session.currentIndex) || 0, entries.length - 1));
            var currentEntry = entries[index];
            if (isComplete(currentEntry) && hasIncompleteEntries(entries)) {
                currentEntry = entries.find(function (entry) { return !isComplete(entry); });
            }
            return currentEntry ? [currentEntry] : [];
        }

        var groups = helpers.groupEntriesByRack(entries);
        var currentEntry = entries.find(function (entry) {
            return Number(entry.sequence) === Number(session.currentIndex);
        });
        if (currentEntry && isComplete(currentEntry) && hasIncompleteEntries(entries)) {
            currentEntry = entries.find(function (entry) { return !isComplete(entry); });
        }
        var currentGroup = currentEntry
            ? groups.find(function (group) { return group.key === rackKey(currentEntry); })
            : null;
        if (!currentGroup) {
            currentGroup = groups.find(function (group) {
                return group.entries.some(function (entry) { return !isComplete(entry); });
            }) || groups[0];
        }
        return currentGroup ? currentGroup.entries : [];
    }

    async function refreshEntryStock(entry) {
        var productSnapshot = await readFromCurrentAccount(currentUserCollection('items').doc(entry.productId));
        entry.stockLoaded = true;
        if (!productSnapshot.exists) {
            entry.currentQuantity = null;
            if (entry.status !== 'applied' && entry.status !== 'excluded') {
                entry.status = 'conflict';
                entry.conflictReason = 'deleted';
            }
            return;
        }

        var productData = productSnapshot.data() || {};
        var latestQuantity = helpers.normalizeQuantity(productData.quantity);
        if (latestQuantity === null) {
            entry.currentQuantity = null;
            if (entry.status !== 'applied' && entry.status !== 'excluded') {
                entry.status = 'conflict';
                entry.conflictReason = 'invalid-stock';
            }
            return;
        }

        entry.currentQuantity = latestQuantity;
        if (entry.status === 'pending') {
            entry.expectedQuantity = latestQuantity;
            entry.expectedStockRevision = helpers.normalizeStockRevision(productData.stockRevision);
            entry.expectedUpdatedAt = productData.updatedAt === undefined ? null : productData.updatedAt;
            entry.purchasePrice = helpers.normalizePurchasePrice(productData.purchasePrice);
            if (entry.expectedStockRevision === null) {
                entry.status = 'conflict';
                entry.conflictReason = 'invalid-stock-version';
            }
        }
    }

    async function refreshVisibleStock() {
        if (!session || Number(session.schemaVersion) < LIVE_SESSION_SCHEMA_VERSION) return;
        var visibleEntries = currentVisibleEntries();
        for (var start = 0; start < visibleEntries.length; start += 20) {
            await Promise.all(visibleEntries.slice(start, start + 20).map(refreshEntryStock));
        }
    }

    function inputIdForEntry(entry) {
        return 'inventoryRackActualQuantity-' + Number(entry.sequence);
    }

    function currentStockDisplay(entry) {
        var quantity = entry.currentQuantity === undefined ? entry.expectedQuantity : entry.currentQuantity;
        return quantity === null || quantity === undefined ? '—' : formatNumber(quantity);
    }

    function countSavingMarkup(entry) {
        var isLiveSession = Number(session.schemaVersion) >= LIVE_SESSION_SCHEMA_VERSION;
        return '<div class="inventory-count-recorded inventory-count-recorded--saving" role="status" aria-live="polite">' +
            '<span><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> ' +
            (isLiveSession ? 'جارٍ اعتماد الكمية...' : 'جارٍ حفظ نتيجة العد...') + '</span><strong>' +
            escapeHtml(formatNumber(entry.savingQuantity)) + ' قطعة</strong></div>';
    }

    function setCountActionButtonsBusy(busy) {
        var productPanel = $('inventoryCountProduct');
        productPanel.setAttribute('aria-busy', String(busy));
        productPanel.querySelectorAll('button[data-count-action]').forEach(function (button) {
            if (busy) {
                if (!button.hasAttribute('data-count-disabled-before-save')) {
                    button.setAttribute('data-count-disabled-before-save', String(button.disabled));
                }
                button.disabled = true;
            } else if (button.hasAttribute('data-count-disabled-before-save')) {
                button.disabled = button.getAttribute('data-count-disabled-before-save') === 'true';
                button.removeAttribute('data-count-disabled-before-save');
            }
        });
    }

    async function migrateLegacySession(loadedSession, loadedEntries) {
        if (Number(loadedSession.schemaVersion) >= LIVE_SESSION_SCHEMA_VERSION ||
            loadedSession.status === 'applying') {
            return { session: loadedSession, entries: loadedEntries };
        }

        var sessionRef = sessionReference(loadedSession.id);
        var now = Date.now();
        var migrationState = await runInventoryTransaction(function (transaction) {
            return transaction.get(sessionRef).then(function (snapshot) {
                if (!snapshot.exists) throw new Error('جلسة الجرد غير موجودة؛ حدّث الصفحة وحاول مجددًا.');
                var latest = snapshot.data() || {};
                if (Number(latest.schemaVersion) >= LIVE_SESSION_SCHEMA_VERSION) {
                    return { alreadyMigrated: true };
                }
                if (latest.status === 'applying') return { applying: true };
                if (!['initializing', 'active', 'review', 'needs_review', 'migrating'].includes(latest.status)) {
                    throw new Error('تغيرت حالة جلسة الجرد؛ حدّث الصفحة قبل متابعتها.');
                }
                transaction.update(sessionRef, { status: 'migrating', updatedAt: now });
                return { migrating: true };
            });
        });
        if (migrationState.alreadyMigrated || migrationState.applying) {
            throw new Error('تغيرت جلسة الجرد في نافذة أخرى؛ أعد تحميلها قبل المتابعة.');
        }

        var migratedEntries = loadedEntries.map(function (entry) {
            if (entry.status === 'applied' || entry.status === 'excluded') {
                return Object.assign({}, entry, {
                    expectedStockRevision: null,
                    expectedUpdatedAt: null
                });
            }
            return Object.assign({}, entry, {
                legacyExpectedQuantity: entry.expectedQuantity !== undefined && entry.expectedQuantity !== null
                    ? entry.expectedQuantity
                    : entry.legacyExpectedQuantity === undefined ? null : entry.legacyExpectedQuantity,
                legacyCountedQuantity: entry.countedQuantity !== undefined && entry.countedQuantity !== null
                    ? entry.countedQuantity
                    : entry.legacyCountedQuantity === undefined ? null : entry.legacyCountedQuantity,
                expectedQuantity: null,
                expectedStockRevision: null,
                expectedUpdatedAt: null,
                countedQuantity: null,
                status: 'pending',
                conflictReason: null,
                stockLoaded: false
            });
        });
        for (var start = 0; start < migratedEntries.length; start += 400) {
            var batch = createWriteBatch();
            migratedEntries.slice(start, start + 400).forEach(function (entry) {
                var update = {
                    expectedQuantity: entry.expectedQuantity === undefined ? null : entry.expectedQuantity,
                    expectedStockRevision: null,
                    expectedUpdatedAt: null,
                    updatedAt: now
                };
                if (entry.status !== 'applied' && entry.status !== 'excluded') {
                    update.legacyExpectedQuantity = entry.legacyExpectedQuantity;
                    update.legacyCountedQuantity = entry.legacyCountedQuantity;
                    update.countedQuantity = null;
                    update.status = 'pending';
                    update.conflictReason = null;
                }
                batch.update(entriesReference(loadedSession.id).doc(entry.id), update);
            });
            await batch.commit();
        }

        var firstIncomplete = findNextIncomplete(migratedEntries, -1, false);
        var migratedStatus = firstIncomplete === -1 ? 'review' : 'active';
        var updatedSession = Object.assign({}, loadedSession, {
            schemaVersion: LIVE_SESSION_SCHEMA_VERSION,
            status: migratedStatus,
            countMode: loadedSession.countMode === 'category' ? 'category' : 'all',
            completedCount: countableProducts(migratedEntries),
            currentIndex: firstIncomplete === -1 ? 0 : migratedEntries[firstIncomplete].sequence,
            legacyCountMigration: true,
            updatedAt: now
        });
        if (updatedSession.countMode !== 'category') {
            updatedSession.categoryId = null;
            updatedSession.categoryName = '';
        }
        await writeCollection('inventoryCountSessions').doc(loadedSession.id).update({
            schemaVersion: updatedSession.schemaVersion,
            status: updatedSession.status,
            countMode: updatedSession.countMode,
            categoryId: updatedSession.categoryId || null,
            categoryName: updatedSession.categoryName || '',
            completedCount: updatedSession.completedCount,
            currentIndex: updatedSession.currentIndex,
            legacyCountMigration: true,
            updatedAt: now
        });
        return { session: updatedSession, entries: migratedEntries };
    }

    function renderRackEntry(entry) {
        var inputId = inputIdForEntry(entry);
        var isRecorded = entry.status === 'counted' || entry.status === 'applied';
        var conflictMessage = '';
        if (entry.status === 'conflict') {
            if (entry.conflictReason === 'deleted') {
                conflictMessage = '<div class="inventory-count-conflict">حُذف هذا المنتج من المخزون بعد بدء الجرد.</div>';
            } else if (entry.conflictReason === 'invalid-stock') {
                conflictMessage = '<div class="inventory-count-conflict">كمية المنتج المسجلة غير صالحة؛ أصلحها ثم أعد الفحص.</div>';
            } else if (entry.conflictReason === 'invalid-stock-version') {
                conflictMessage = '<div class="inventory-count-conflict">تعذر التحقق من إصدار مخزون المنتج. راجع سجل المنتج قبل العد.</div>';
            } else {
                conflictMessage = '<div class="inventory-count-conflict">تغيّر سجل المنتج أثناء العد. حدّثه وأعد العد قبل الحفظ.</div>';
            }
        }

        var actionMarkup = '';
        if (entry.isSaving) {
            actionMarkup = countSavingMarkup(entry);
        } else if (entry.status === 'conflict' && entry.conflictReason === 'deleted') {
            actionMarkup = '<button class="primary-button" type="button" data-count-action="exclude-deleted" data-entry-id="' + escapeHtml(entry.id) + '">استبعاد المنتج المحذوف</button>';
        } else if (entry.status === 'conflict' && entry.conflictReason === 'invalid-stock') {
            actionMarkup = '<button class="secondary-button" type="button" data-count-action="refresh-conflict" data-entry-id="' + escapeHtml(entry.id) + '">إعادة فحص الكمية</button>';
        } else if (entry.status === 'conflict' && entry.conflictReason === 'quantity-changed') {
            actionMarkup = '<button class="secondary-button" type="button" data-count-action="refresh-conflict" data-entry-id="' + escapeHtml(entry.id) + '">تحديث الرصيد وإعادة العد</button>';
        } else if (entry.status === 'conflict' && entry.conflictReason === 'invalid-stock-version') {
            actionMarkup = '<button class="secondary-button" type="button" data-count-action="refresh-conflict" data-entry-id="' + escapeHtml(entry.id) + '">إعادة فحص إصدار المخزون</button>';
        } else if (entry.status === 'excluded') {
            actionMarkup = '<div class="inventory-count-recorded"><span>مستبعد من الجرد</span><strong>—</strong></div>';
        } else if (entry.status === 'applied') {
            actionMarkup = '<div class="inventory-count-recorded"><span>تم اعتماد الكمية</span><strong>' + escapeHtml(formatNumber(entry.countedQuantity)) + ' قطعة</strong></div>' +
                (canEditAppliedEntry(entry)
                    ? '<button class="secondary-button" type="button" data-count-action="edit-recorded" data-entry-id="' + escapeHtml(entry.id) + '">تصحيح نتيجة العد</button>'
                    : '');
        } else if (isRecorded && editingEntryId !== entry.id) {
            actionMarkup = '<div class="inventory-count-recorded"><span>الكمية المعدودة</span><strong>' +
                escapeHtml(formatNumber(entry.countedQuantity)) + ' قطعة</strong></div>' +
                (entry.status === 'counted'
                    ? '<button class="secondary-button" type="button" data-count-action="edit-recorded" data-entry-id="' + escapeHtml(entry.id) + '">تعديل نتيجة العد</button>'
                    : '');
        } else if (editingEntryId === entry.id) {
            actionMarkup = '<div class="inventory-count-editor"><label for="' + inputId + '">أدخل العدد الفعلي</label>' +
                '<input id="' + inputId + '" type="number" min="0" step="0.01" inputmode="decimal" value="' +
                escapeHtml(entry.countedQuantity === null || entry.countedQuantity === undefined ? entry.expectedQuantity : entry.countedQuantity) + '">' +
                '<button class="primary-button" type="button" data-count-action="save-count" data-entry-id="' + escapeHtml(entry.id) + '" data-quantity-input="' + inputId + '">حفظ العد</button>' +
                '<button class="secondary-button" type="button" data-count-action="cancel-edit" data-entry-id="' + escapeHtml(entry.id) + '">إلغاء</button></div>';
        } else {
            actionMarkup = '<div class="inventory-count-rack-actions">' +
                '<button class="primary-button inventory-count-correct" type="button" data-count-action="correct" data-entry-id="' + escapeHtml(entry.id) + '"><i class="fas fa-check" aria-hidden="true"></i> صحيح</button>' +
                '<button class="secondary-button inventory-count-edit" type="button" data-count-action="edit" data-entry-id="' + escapeHtml(entry.id) + '"><i class="fas fa-pen" aria-hidden="true"></i> تعديل</button>' +
                '</div>';
        }

        var details = [];
        if (entry.categoryName) details.push(escapeHtml(entry.categoryName));
        if (entry.legacyLocation) details.push('موقع قديم: ' + escapeHtml(entry.legacyLocation));
        return '<div class="inventory-count-rack-row' + (isComplete(entry) ? ' is-counted' : '') + '">' +
            '<div class="inventory-count-rack-product"><div class="inventory-count-rack-product-name"><strong>' + escapeHtml(entry.name) + '</strong>' +
            (details.length ? '<small>' + details.join(' · ') + '</small>' : '') + '</div>' +
            '<div class="inventory-count-rack-quantity"><small>الكمية المسجلة الآن</small><strong>' + escapeHtml(currentStockDisplay(entry)) + '</strong></div></div>' +
            conflictMessage + actionMarkup + '</div>';
    }

    function pauseButtonMarkup() {
        return '<button class="inventory-count-pause" type="button" data-count-action="pause"><i class="fas fa-pause" aria-hidden="true"></i> إيقاف مؤقت</button>';
    }

    function renderRackCountWork() {
        if (!session || !entries.length) {
            renderHome();
            return;
        }
        setVisiblePanel('inventoryCountWork');
        var summary = renderSummary('inventoryCountSummary');
        renderCountProgress(summary);

        var groups = helpers.groupEntriesByRack(entries);
        var currentEntry = entries.find(function (entry) {
            return Number(entry.sequence) === Number(session.currentIndex);
        });
        if (currentEntry && isComplete(currentEntry) && hasIncompleteEntries(entries)) {
            currentEntry = entries.find(function (entry) { return !isComplete(entry); });
        }
        var currentGroup = currentEntry
            ? groups.find(function (group) { return group.key === rackKey(currentEntry); })
            : null;
        if (!currentGroup) {
            currentGroup = groups.find(function (group) {
                return group.entries.some(function (entry) { return !isComplete(entry); });
            }) || groups[0];
        }
        if (!currentGroup) {
            renderReview();
            return;
        }
        session.currentIndex = Number(currentGroup.entries[0].sequence);
        var selectedLegacyLocation = String(session.locationFilterKey || '').indexOf('legacy:') === 0;
        var rackTitle = currentGroup.rackNumber === null
            ? (selectedLegacyLocation ? session.locationFilterLabel : 'بلا رقم رف')
            : 'الرف ' + formatNumber(currentGroup.rackNumber);
        var pendingCount = currentGroup.entries.filter(function (entry) { return !isComplete(entry); }).length;
        $('inventoryCountProduct').innerHTML =
            '<div class="inventory-count-navigation inventory-count-navigation--pause-only">' + pauseButtonMarkup() + '</div>' +
            (session.legacyCountMigration
                ? '<p class="inventory-count-setup-note">حُدّثت هذه الجلسة القديمة؛ أعد عدّ المنتجات التي لم يكن مخزونها قد اعتُمد.</p>'
                : '') +
            '<div class="inventory-count-rack-heading"><div><small>جرد حسب الرف · الترتيب تصاعدي</small><h2>' +
            escapeHtml(rackTitle) + '</h2></div><span>' + formatNumber(currentGroup.entries.length) + ' منتجات</span></div>' +
            (currentGroup.rackNumber === null && !selectedLegacyLocation
                ? '<div class="inventory-count-conflict">هذه المجموعة تضم منتجات لا تحتوي على رقم رف صالح، لتبقى ضمن الجرد دون تخمين موقعها.</div>'
                : '') +
            '<div class="inventory-count-rack-list">' + currentGroup.entries.map(renderRackEntry).join('') + '</div>' +
            '<p class="inventory-count-setup-note">' +
            (pendingCount
                ? 'راجع كل منتج في هذه المجموعة؛ سينتقل الجرد تلقائيًا إلى الرف التالي بعد اكتمالها.'
                : 'اكتملت مراجعة هذا الرف.') +
            '</p>' +
            (pendingCount === 0 && !hasIncompleteEntries(entries)
                ? '<button class="secondary-button" type="button" data-count-action="finish-rack-review"><i class="fas fa-arrow-right" aria-hidden="true"></i> العودة لمراجعة النتائج</button>'
                : '');
        if (editingEntryId) {
            window.requestAnimationFrame(function () {
                var editingEntry = entries.find(function (entry) { return entry.id === editingEntryId; });
                var input = editingEntry ? $(inputIdForEntry(editingEntry)) : null;
                if (input) {
                    input.focus();
                    input.select();
                }
            });
        }
    }

    function renderCountWork() {
        if (!session || !entries.length) {
            renderHome();
            return;
        }
        if (session.sortMode === 'rack') {
            renderRackCountWork();
            return;
        }
        setVisiblePanel('inventoryCountWork');
        var summary = renderSummary('inventoryCountSummary');
        renderCountProgress(summary);

        var index = Math.max(0, Math.min(Number(session.currentIndex) || 0, entries.length - 1));
        var entry = entries[index];
        if (isComplete(entry) && hasIncompleteEntries(entries)) {
            entry = entries.find(function (candidate) { return !isComplete(candidate); });
            index = Number(entry.sequence);
        }
        session.currentIndex = index;
        editingEntryId = editingEntryId === entry.id ? editingEntryId : '';
        var isDeletedConflict = entry.status === 'conflict' && entry.conflictReason === 'deleted';
        var isInvalidConflict = entry.status === 'conflict' && entry.conflictReason === 'invalid-stock';
        var isInvalidVersionConflict = entry.status === 'conflict' && entry.conflictReason === 'invalid-stock-version';
        var isVersionConflict = entry.status === 'conflict' && entry.conflictReason === 'quantity-changed';
        var isRecorded = entry.status === 'counted' || entry.status === 'applied';
        var productCount = entry.status === 'excluded'
            ? '<div class="inventory-count-conflict">تم استبعاد هذا المنتج المحذوف من النظام من الجرد.</div>'
            : '';
        var conflictMessage = '';
        if (isDeletedConflict) {
            conflictMessage = '<div class="inventory-count-conflict">حُذف المنتج من المخزون بعد بدء الجرد. لن يُعتمد الجرد حتى تستبعده صراحةً.</div>';
        } else if (isInvalidConflict) {
            conflictMessage = '<div class="inventory-count-conflict">تعذرت قراءة كمية صالحة لهذا المنتج. أصلح الكمية في التطبيق ثم أعد فحص المنتج.</div>';
        } else if (isInvalidVersionConflict) {
            conflictMessage = '<div class="inventory-count-conflict">تعذر التحقق من إصدار مخزون المنتج. راجع سجل المنتج قبل العد.</div>';
        } else if (entry.status === 'conflict') {
            conflictMessage = '<div class="inventory-count-conflict">تغيّر سجل المنتج أثناء العد. الكمية الآن ' +
                escapeHtml(currentStockDisplay(entry)) + '؛ حدّث الرصيد وأعد العد قبل الحفظ.</div>';
        }

        var rackLocationLabel = appHelpers.formatRackLocation(entry.location);
        var legacyLocationMarkup = entry.legacyLocation
            ? '<small class="inventory-count-legacy-location">موقع قديم: ' + escapeHtml(entry.legacyLocation) + '</small>'
            : '';
        var actionMarkup = '';
        if (entry.isSaving) {
            actionMarkup = countSavingMarkup(entry);
        } else if (isDeletedConflict) {
            actionMarkup = '<button class="primary-button" type="button" data-count-action="exclude-deleted">استبعاد المنتج المحذوف</button>';
        } else if (isInvalidConflict) {
            actionMarkup = '<button class="secondary-button" type="button" data-count-action="refresh-conflict">إعادة فحص الكمية</button>';
        } else if (isVersionConflict) {
            actionMarkup = '<button class="secondary-button" type="button" data-count-action="refresh-conflict">تحديث الرصيد وإعادة العد</button>';
        } else if (isInvalidVersionConflict) {
            actionMarkup = '<button class="secondary-button" type="button" data-count-action="refresh-conflict">إعادة فحص إصدار المخزون</button>';
        } else if (entry.status === 'excluded') {
            actionMarkup = '<div class="inventory-count-recorded"><span>المنتج مستبعد من الجرد</span><strong>—</strong></div>';
        } else if (entry.status === 'applied') {
            actionMarkup = '<div class="inventory-count-recorded"><span>تم اعتماد الكمية وتحديث المخزون</span><strong>' +
                escapeHtml(formatNumber(entry.countedQuantity)) + ' قطعة</strong></div>';
            if (canEditAppliedEntry(entry)) {
                actionMarkup += '<button class="secondary-button" type="button" data-count-action="edit-recorded">تصحيح نتيجة العد</button>';
            }
        } else if (isRecorded && editingEntryId !== entry.id) {
            actionMarkup = '<div class="inventory-count-recorded"><span>' +
                (entry.status === 'applied' ? 'تم اعتماد نتيجة العد' : 'الكمية المسجلة في الجرد') +
                '</span><strong>' + escapeHtml(formatNumber(entry.countedQuantity)) + ' قطعة</strong></div>' +
                (entry.status === 'counted'
                    ? '<button class="secondary-button" type="button" data-count-action="edit-recorded">تعديل نتيجة العد</button>'
                    : '');
        } else if (editingEntryId === entry.id) {
            actionMarkup = '<div class="inventory-count-editor"><label for="inventoryActualQuantity">أدخل الكمية الفعلية التي عددتها</label>' +
                '<input id="inventoryActualQuantity" type="number" min="0" step="0.01" inputmode="decimal" value="' +
                escapeHtml(entry.countedQuantity === null || entry.countedQuantity === undefined ? entry.expectedQuantity : entry.countedQuantity) + '">' +
                '<button class="primary-button" type="button" data-count-action="save-count">حفظ ومتابعة</button>' +
                '<button class="secondary-button" type="button" data-count-action="cancel-edit">إلغاء</button></div>';
        } else {
            actionMarkup = '<div class="inventory-count-actions">' +
                '<button class="primary-button inventory-count-correct" type="button" data-count-action="correct"><i class="fas fa-check" aria-hidden="true"></i> الكمية صحيحة</button>' +
                '<button class="secondary-button inventory-count-edit" type="button" data-count-action="edit"><i class="fas fa-pen" aria-hidden="true"></i> تعديل الكمية</button>' +
                '</div>';
        }

        var navigation = '<div class="inventory-count-navigation">' +
            '<button type="button" data-count-action="previous"' + (index <= 0 ? ' disabled' : '') + '><i class="fas fa-arrow-right" aria-hidden="true"></i> السابق</button>' +
            pauseButtonMarkup() +
            (entry.status === 'pending' || entry.status === 'conflict'
                ? '<button type="button" data-count-action="skip">تخطي مؤقتًا <i class="fas fa-arrow-left" aria-hidden="true"></i></button>'
                : '<button type="button" data-count-action="next">التالي <i class="fas fa-arrow-left" aria-hidden="true"></i></button>') +
            '</div>';
        $('inventoryCountProduct').innerHTML =
            navigation +
            (session.legacyCountMigration
                ? '<p class="inventory-count-setup-note">حُدّثت هذه الجلسة القديمة؛ أعد عدّ المنتجات التي لم يكن مخزونها قد اعتُمد.</p>'
                : '') +
            '<div class="inventory-count-expected"><div class="inventory-count-product-info">' +
            '<div class="inventory-count-product-name-slot"><h2 class="inventory-count-product-name" title="' +
            escapeHtml(entry.name) + '">' + escapeHtml(entry.name) + '</h2></div>' +
            (entry.categoryName
                ? '<p class="inventory-count-product-category">' + escapeHtml(entry.categoryName) + '</p>'
                : '<p class="inventory-count-product-category">بدون فئة</p>') +
            legacyLocationMarkup + '</div><span class="inventory-count-expected-divider" aria-hidden="true"></span>' +
            '<div class="inventory-count-expected-reading">' +
            '<span class="inventory-count-location"><i class="fas fa-location-dot" aria-hidden="true"></i>' +
            escapeHtml(rackLocationLabel ? 'مكان القطعة: ' + rackLocationLabel : 'بلا رقم رف') + '</span>' +
            '<div class="inventory-count-expected-quantity"><span>الكمية المسجلة الآن</span><strong>' +
            escapeHtml(currentStockDisplay(entry)) + '</strong><span>قطعة</span></div></div></div>' +
            conflictMessage + productCount + actionMarkup;
        if (editingEntryId === entry.id) {
            window.requestAnimationFrame(function () {
                var input = $('inventoryActualQuantity');
                if (input) {
                    input.focus();
                    input.select();
                }
            });
        }
    }

    function renderReview() {
        setVisiblePanel('inventoryCountReview');
        var summary = renderSummary('inventoryReviewSummary');
        var notCounted = entries.filter(function (entry) { return !isComplete(entry); });
        if (notCounted.length) {
            showError('بقيت منتجات لم تُراجع بعد. أكمل عدّها قبل اعتماد الجرد.');
            renderCountWork();
            return;
        }
        var awaitingApply = entries.filter(function (entry) { return entry.status === 'counted'; }).length;
        $('inventoryReviewDescription').textContent =
            'تمت مراجعة ' + formatNumber(summary.countedProducts) + ' من أصل ' + formatNumber(summary.totalProducts) +
            ' منتجًا. عدد الفروقات ' + formatNumber(summary.differences) + '، والقطع المعدودة ' +
            formatNumber(summary.countedPieces) + '.' +
            (Number(session.schemaVersion) >= LIVE_SESSION_SCHEMA_VERSION
                ? ' حُدّث مخزون كل منتج مباشرة بعد حفظ عدّه.'
                : '');
        var differenceRows = entries.filter(function (entry) {
            return (entry.status === 'counted' || entry.status === 'applied') &&
                helpers.normalizeQuantity(entry.countedQuantity) !== helpers.normalizeQuantity(entry.expectedQuantity);
        });
        $('inventoryCountDifferences').innerHTML = differenceRows.length
            ? differenceRows.map(function (entry) {
                var applied = entry.status === 'applied';
                return '<div class="inventory-count-difference-row"><strong>' + escapeHtml(entry.name) + '</strong>' +
                    '<span>المسجل ' + escapeHtml(formatNumber(entry.expectedQuantity)) + '</span>' +
                    '<span>المعدود ' + escapeHtml(formatNumber(entry.countedQuantity)) + '</span>' +
                    (applied
                        ? canEditAppliedEntry(entry)
                            ? '<button type="button" data-review-entry="' + escapeHtml(entry.id) + '">تصحيح نتيجة العد</button>'
                            : '<span class="inventory-count-difference-applied">تم الاعتماد</span>'
                        : '<button type="button" data-review-entry="' + escapeHtml(entry.id) + '">مراجعة</button>') +
                    '</div>';
            }).join('')
            : '<div class="inventory-count-no-differences"><i class="fas fa-circle-check" aria-hidden="true"></i> لا توجد فروقات في الكميات.</div>';
        $('inventoryApplyButton').innerHTML = Number(session.schemaVersion) >= LIVE_SESSION_SCHEMA_VERSION
            ? '<i class="fas fa-check-double" aria-hidden="true"></i> إنهاء الجرد'
            : awaitingApply
            ? '<i class="fas fa-check-double" aria-hidden="true"></i> اعتماد الجرد وتحديث المخزون'
            : '<i class="fas fa-check-double" aria-hidden="true"></i> إنهاء الجرد';
        $('inventoryApplyButton').disabled = false;
    }

    function renderApplying(canResume) {
        setVisiblePanel('inventoryCountApplying');
        var applied = entries.filter(function (entry) { return entry.status === 'applied'; }).length;
        $('inventoryApplyingTitle').textContent = canResume ? 'الجرد بانتظار استكمال الاعتماد' : 'جارٍ اعتماد الجرد';
        $('inventoryApplyingText').textContent = canResume
            ? 'تم حفظ نتيجة كل منتج على حدة. اضغط لاستكمال المنتجات المتبقية بأمان.'
            : 'تم اعتماد ' + formatNumber(applied) + ' من ' + formatNumber(entries.length) +
                ' منتج. لا تغلق الصفحة حتى يكتمل الحفظ.';
        $('inventoryResumeApply').hidden = !canResume;
        $('inventoryResumeApply').disabled = false;
    }

    function renderCompleted() {
        setVisiblePanel('inventoryCountCompleted');
        var summary = renderSummary('inventoryCompletedSummary');
        $('inventoryCompletedDescription').textContent =
            (Number(session.schemaVersion) >= LIVE_SESSION_SCHEMA_VERSION
                ? 'اكتمل الجرد وتم حفظ تصحيحات المنتجات مباشرة.'
                : 'اكتمل الجرد واعتمدت الكميات.') + ' تمت مراجعة ' + formatNumber(summary.countedProducts) +
            ' منتجًا و' + formatNumber(summary.countedPieces) + ' قطعة، مع ' +
            formatNumber(summary.differences) + ' فروقات في الكميات.';
    }

    function renderCurrentSession() {
        clearFeedback();
        if (!session) {
            renderHome();
            return;
        }
        if (session.status === 'initializing') {
            renderHome();
            showError('لم يكتمل تجهيز إحدى جلسات الجرد. ألغِ الجلسة غير المكتملة ثم ابدأ جلسة جديدة؛ لم تُعدّل كميات المخزون.');
            return;
        }
        if (session.status === 'applying') {
            renderApplying(true);
            return;
        }
        if (session.status === 'applied' || session.status === 'completed') {
            renderCompleted();
            return;
        }
        if (session.status === 'review') {
            renderReview();
            return;
        }
        renderCountWork();
    }

    async function refreshSessions(generation) {
        var snapshot = await getAllInventorySessions();
        if (generation !== authGeneration || !activeUser) return;
        sessions = snapshot.docs.map(function (document) {
            return Object.assign({}, document.data() || {}, { id: document.id });
        }).sort(function (first, second) {
            return (Number(second.updatedAt) || Number(second.createdAt) || 0) -
                (Number(first.updatedAt) || Number(first.createdAt) || 0);
        });
        renderHome();
    }

    var activeInventoryDropdown = null;

    function dropdownOptions(control) {
        return Array.from(control.menu.querySelectorAll(control.optionSelector));
    }

    function renderInventoryDropdown(control) {
        var options = dropdownOptions(control);
        var selectedOption = options.find(function (option) {
            return option.getAttribute(control.valueAttribute) === control.getValue();
        });
        if (!selectedOption && control.fallbackValue !== undefined) {
            control.setValue(control.fallbackValue);
            selectedOption = options.find(function (option) {
                return option.getAttribute(control.valueAttribute) === control.fallbackValue;
            });
        }
        if (selectedOption) {
            var label = selectedOption.querySelector('strong');
            control.value.textContent = label ? label.textContent : selectedOption.textContent.trim();
        } else {
            control.value.textContent = control.placeholder;
        }
        options.forEach(function (option) {
            option.setAttribute('aria-selected', String(option === selectedOption));
        });
    }

    function closeInventoryDropdown(control, restoreFocus) {
        control.menu.hidden = true;
        control.trigger.setAttribute('aria-expanded', 'false');
        if (activeInventoryDropdown === control) activeInventoryDropdown = null;
        if (restoreFocus && !control.trigger.disabled) control.trigger.focus();
    }

    function openInventoryDropdown(control) {
        if (control.trigger.disabled) return;
        if (activeInventoryDropdown === control) {
            closeInventoryDropdown(control, false);
            return;
        }
        if (activeInventoryDropdown) closeInventoryDropdown(activeInventoryDropdown, false);

        var options = dropdownOptions(control);
        var currentOption = options.find(function (option) {
            return option.getAttribute(control.valueAttribute) === control.getValue();
        });
        var rect = control.trigger.getBoundingClientRect();
        var viewportWidth = window.innerWidth || document.documentElement.clientWidth;
        var viewportHeight = window.innerHeight || document.documentElement.clientHeight;
        var width = Math.min(rect.width, viewportWidth - 16);
        var maxHeight = Math.max(96, Math.min(control.maxHeight, viewportHeight - 24));
        control.menu.hidden = false;
        control.menu.style.width = width + 'px';
        control.menu.style.maxHeight = maxHeight + 'px';
        control.menu.style.left = Math.max(8, Math.min(rect.left, viewportWidth - width - 8)) + 'px';
        control.menu.style.top = '0px';
        var menuHeight = Math.min(control.menu.scrollHeight, maxHeight);
        var spaceBelow = viewportHeight - rect.bottom - 8;
        var spaceAbove = rect.top - 8;
        var top = spaceBelow >= menuHeight || spaceBelow >= spaceAbove
            ? Math.min(rect.bottom + 6, viewportHeight - menuHeight - 8)
            : Math.max(8, rect.top - menuHeight - 6);
        control.menu.style.top = top + 'px';
        control.trigger.setAttribute('aria-expanded', 'true');
        activeInventoryDropdown = control;
        (currentOption || options[0]).focus();
    }

    function bindInventoryDropdown(configuration) {
        var control = {
            trigger: $(configuration.triggerId),
            menu: $(configuration.menuId),
            wrapper: $(configuration.wrapperId),
            value: $(configuration.valueId),
            optionSelector: configuration.optionSelector,
            valueAttribute: configuration.valueAttribute,
            getValue: configuration.getValue,
            setValue: configuration.setValue,
            onSelect: configuration.onSelect,
            placeholder: configuration.placeholder,
            fallbackValue: configuration.fallbackValue,
            maxHeight: configuration.maxHeight
        };
        control.trigger.addEventListener('click', function () {
            openInventoryDropdown(control);
        });
        control.trigger.addEventListener('keydown', function (event) {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                if (control.menu.hidden) {
                    openInventoryDropdown(control);
                    return;
                }
                var options = dropdownOptions(control);
                var selectedIndex = options.findIndex(function (option) {
                    return option.getAttribute(control.valueAttribute) === control.getValue();
                });
                var offset = event.key === 'ArrowDown' ? 1 : -1;
                var nextIndex = (selectedIndex + offset + options.length) % options.length;
                options[nextIndex].focus();
            } else if (event.key === 'Escape' && !control.menu.hidden) {
                event.preventDefault();
                closeInventoryDropdown(control, true);
            }
        });
        control.menu.addEventListener('click', function (event) {
            var option = event.target.closest(control.optionSelector);
            if (!option) return;
            control.setValue(option.getAttribute(control.valueAttribute));
            if (control.onSelect) control.onSelect(control.getValue());
            renderInventoryDropdown(control);
            closeInventoryDropdown(control, true);
        });
        control.menu.addEventListener('keydown', function (event) {
            var option = event.target.closest(control.optionSelector);
            if (!option) return;
            var options = dropdownOptions(control);
            var currentIndex = options.indexOf(option);
            var nextIndex = currentIndex;
            if (event.key === 'ArrowDown') nextIndex = (currentIndex + 1) % options.length;
            else if (event.key === 'ArrowUp') nextIndex = (currentIndex - 1 + options.length) % options.length;
            else if (event.key === 'Home') nextIndex = 0;
            else if (event.key === 'End') nextIndex = options.length - 1;
            else if (event.key === 'Escape') {
                event.preventDefault();
                closeInventoryDropdown(control, true);
                return;
            } else if (event.key === 'Tab') {
                closeInventoryDropdown(control, false);
                return;
            } else return;
            event.preventDefault();
            options[nextIndex].focus();
        });
        renderInventoryDropdown(control);
        return control;
    }

    function renderCategoryOptions() {
        var menu = $('inventoryCountCategoryMenu');
        menu.replaceChildren();
        if (!categories.some(function (category) { return category.id === selectedCategoryId; })) {
            selectedCategoryId = '';
        }
        categories.forEach(function (category) {
            var option = document.createElement('button');
            option.type = 'button';
            option.className = 'app-select-option inventory-count-picker-option inventory-count-category-option';
            option.setAttribute('role', 'option');
            option.setAttribute('aria-selected', 'false');
            option.setAttribute('data-inventory-category', category.id);
            var icon = document.createElement('i');
            icon.className = category.id ? 'fas fa-tag' : 'fas fa-tags';
            icon.setAttribute('aria-hidden', 'true');
            var label = document.createElement('span');
            label.className = 'inventory-count-picker-option-text';
            var name = document.createElement('strong');
            name.textContent = category.name;
            label.appendChild(name);
            var check = document.createElement('span');
            check.className = 'app-select-option-check';
            check.setAttribute('aria-hidden', 'true');
            check.textContent = '✓';
            option.append(icon, label, check);
            menu.appendChild(option);
        });
        if (categoryDropdown) renderInventoryDropdown(categoryDropdown);
    }

    function appendCountFilterOption(menu, attributeName, value, label, iconClass) {
        var option = document.createElement('button');
        option.type = 'button';
        option.className = 'app-select-option inventory-count-picker-option';
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', 'false');
        option.setAttribute(attributeName, value);
        var icon = document.createElement('i');
        icon.className = iconClass;
        icon.setAttribute('aria-hidden', 'true');
        var text = document.createElement('span');
        text.className = 'inventory-count-picker-option-text';
        var title = document.createElement('strong');
        title.textContent = label;
        text.appendChild(title);
        var check = document.createElement('span');
        check.className = 'app-select-option-check';
        check.setAttribute('aria-hidden', 'true');
        check.textContent = '✓';
        option.append(icon, text, check);
        menu.appendChild(option);
    }

    function renderLetterOptions(products) {
        var menu = $('inventoryCountLetterMenu');
        var letters = helpers.getProductInitialLetters(products);
        menu.replaceChildren();
        appendCountFilterOption(menu, 'data-inventory-letter', '', 'جميع الحروف', 'fas fa-font');
        letters.forEach(function (letter) {
            appendCountFilterOption(menu, 'data-inventory-letter', letter, 'حرف ' + letter, 'fas fa-font');
        });
        if (selectedLetter && letters.indexOf(selectedLetter) === -1) selectedLetter = '';
        if (letterDropdown) renderInventoryDropdown(letterDropdown);
    }

    function renderLocationOptions(products) {
        var menu = $('inventoryCountLocationMenu');
        var optionsByKey = new Map();
        (Array.isArray(products) ? products : []).forEach(function (product) {
            var key = inventoryLocationKey(product);
            if (!key || optionsByKey.has(key)) return;
            var rackNumber = appHelpers.normalizeRackNumber(product.location);
            optionsByKey.set(key, {
                key: key,
                label: rackNumber === null
                    ? String(product.legacyLocation || '').trim()
                    : appHelpers.formatRackLocation(rackNumber),
                rackNumber: rackNumber
            });
        });
        locationOptions = Array.from(optionsByKey.values()).sort(function (first, second) {
            if (first.rackNumber !== null && second.rackNumber !== null) {
                return first.rackNumber - second.rackNumber;
            }
            if (first.rackNumber !== null) return -1;
            if (second.rackNumber !== null) return 1;
            return first.label.localeCompare(second.label, 'ar', { sensitivity: 'base' });
        });
        menu.replaceChildren();
        appendCountFilterOption(menu, 'data-inventory-location', '', 'جميع الأماكن', 'fas fa-map-location-dot');
        locationOptions.forEach(function (option) {
            appendCountFilterOption(menu, 'data-inventory-location', option.key, option.label, 'fas fa-location-dot');
        });
        if (selectedLocation && !optionsByKey.has(selectedLocation)) selectedLocation = '';
        if (locationDropdown) renderInventoryDropdown(locationDropdown);
    }

    async function refreshCountFilterOptions(generation) {
        var snapshot = await readFromCurrentAccount(currentUserCollection('items'));
        if (generation !== authGeneration || !activeUser) return;
        var products = snapshot.docs.map(mapInventoryProduct);
        renderLetterOptions(products);
        renderLocationOptions(products);
        $('inventoryCountLetterTrigger').disabled = false;
        $('inventoryCountLocationTrigger').disabled = false;
    }

    function bindInventoryPickers() {
        bindInventoryDropdown({
            triggerId: 'inventoryCountModeTrigger',
            menuId: 'inventoryCountModeMenu',
            wrapperId: 'inventoryCountModePicker',
            valueId: 'inventoryCountModeValue',
            optionSelector: '[data-inventory-mode]',
            valueAttribute: 'data-inventory-mode',
            getValue: function () { return selectedCountMode; },
            setValue: function (value) { selectedCountMode = value; },
            onSelect: function (value) {
                if (!['alphabetical', 'category', 'location'].includes(value)) {
                    throw new Error('نوع الجرد المحدد غير صالح.');
                }
                $('inventoryCountCategoryPicker').hidden = value !== 'category';
                $('inventoryCountLetterPicker').hidden = value !== 'alphabetical';
                $('inventoryCountLocationPicker').hidden = value !== 'location';
            },
            fallbackValue: 'alphabetical',
            maxHeight: 280
        });
        bindInventoryDropdown({
            triggerId: 'inventoryCountScopeTrigger',
            menuId: 'inventoryCountScopeMenu',
            wrapperId: 'inventoryCountScopePicker',
            valueId: 'inventoryCountScopeValue',
            optionSelector: '[data-inventory-scope-option]',
            valueAttribute: 'data-inventory-scope-option',
            getValue: function () { return selectedStockScope; },
            setValue: function (value) {
                if (!['available', 'zero', 'all'].includes(value)) {
                    throw new Error('نطاق المنتجات المحدد غير صالح.');
                }
                selectedStockScope = value;
            },
            fallbackValue: 'available',
            maxHeight: 280
        });
        categoryDropdown = bindInventoryDropdown({
            triggerId: 'inventoryCountCategoryTrigger',
            menuId: 'inventoryCountCategoryMenu',
            wrapperId: 'inventoryCountCategoryControl',
            valueId: 'inventoryCountCategoryValue',
            optionSelector: '[data-inventory-category]',
            valueAttribute: 'data-inventory-category',
            getValue: function () { return selectedCategoryId; },
            setValue: function (value) { selectedCategoryId = value; },
            placeholder: 'اختر الفئة',
            maxHeight: 320
        });
        letterDropdown = bindInventoryDropdown({
            triggerId: 'inventoryCountLetterTrigger',
            menuId: 'inventoryCountLetterMenu',
            wrapperId: 'inventoryCountLetterControl',
            valueId: 'inventoryCountLetterValue',
            optionSelector: '[data-inventory-letter]',
            valueAttribute: 'data-inventory-letter',
            getValue: function () { return selectedLetter; },
            setValue: function (value) { selectedLetter = value; },
            fallbackValue: '',
            maxHeight: 320
        });
        locationDropdown = bindInventoryDropdown({
            triggerId: 'inventoryCountLocationTrigger',
            menuId: 'inventoryCountLocationMenu',
            wrapperId: 'inventoryCountLocationControl',
            valueId: 'inventoryCountLocationValue',
            optionSelector: '[data-inventory-location]',
            valueAttribute: 'data-inventory-location',
            getValue: function () { return selectedLocation; },
            setValue: function (value) { selectedLocation = value; },
            fallbackValue: '',
            maxHeight: 320
        });
        renderLetterOptions([]);
        renderLocationOptions([]);
        document.addEventListener('click', function (event) {
            if (activeInventoryDropdown && !activeInventoryDropdown.wrapper.contains(event.target)) {
                closeInventoryDropdown(activeInventoryDropdown, false);
            }
        });
        document.addEventListener('scroll', function (event) {
            if (activeInventoryDropdown && !activeInventoryDropdown.menu.contains(event.target)) {
                closeInventoryDropdown(activeInventoryDropdown, false);
            }
        }, true);
        window.addEventListener('resize', function () {
            if (activeInventoryDropdown) closeInventoryDropdown(activeInventoryDropdown, false);
        });
        renderCategoryOptions();
    }

    async function refreshCategories(generation) {
        var snapshot = await readFromCurrentAccount(currentUserCollection('categories'));
        if (generation !== authGeneration || !activeUser) return;
        categories = snapshot.docs.map(function (document) {
            var data = document.data() || {};
            return {
                id: document.id,
                name: String(data.name || '').trim() || 'فئة بدون اسم'
            };
        }).sort(function (first, second) {
            return first.name.localeCompare(second.name, 'ar', { sensitivity: 'base' });
        });
        renderCategoryOptions();
    }

    async function pauseSession(generation) {
        if (!session || isBusy) return;
        if (editingEntryId) {
            showError('احفظ نتيجة العد أو ألغِ تعديل الكمية قبل إيقاف الجرد مؤقتًا.');
            return;
        }
        isBusy = true;
        clearFeedback();
        session = null;
        entries = [];
        editingEntryId = '';
        renderHome();
        try {
            await refreshSessions(generation);
        } catch (error) {
            console.error('Unable to refresh sessions after pausing inventory count:', error);
            showError(error && error.message ? error.message : 'تعذر تحديث جلسات الجرد بعد الإيقاف المؤقت.');
        } finally {
            isBusy = false;
        }
    }

    async function loadSession(sessionId, generation) {
        if (isBusy) return;
        isBusy = true;
        clearFeedback();
        try {
            var sessionSnapshot = await readFromCurrentAccount(sessionReference(sessionId));
            if (generation !== authGeneration || !activeUser) return;
            if (!sessionSnapshot.exists) throw new Error('جلسة الجرد غير موجودة؛ حدّث الصفحة وحاول مجددًا.');
            var loadedSession = Object.assign({}, sessionSnapshot.data() || {}, { id: sessionSnapshot.id });
            var entrySnapshot = await readFromCurrentAccount(entriesReference(sessionId).orderBy('sequence', 'asc'));
            if (generation !== authGeneration || !activeUser) return;
            loadedSession.schemaVersion = Number(loadedSession.schemaVersion) || 1;
            loadedSession.sortMode = loadedSession.sortMode === 'rack' ? 'rack' : 'name';
            loadedSession.countMode = loadedSession.countMode === 'category' ? 'category' : 'all';
            loadedSession.categoryId = String(loadedSession.categoryId || '');
            loadedSession.categoryName = String(loadedSession.categoryName || '');
            loadedSession.stockScope = ['available', 'zero', 'all'].includes(loadedSession.stockScope)
                ? loadedSession.stockScope
                : 'all';
            var loadedEntries = entrySnapshot.docs.map(function (document) {
                var data = document.data() || {};
                var rackNumber = appHelpers.normalizeRackNumber(data.location);
                var legacyLocation = rackNumber === null ? (data.legacyLocation || data.location || '') : '';
                return Object.assign({}, data, {
                    id: document.id,
                    location: rackNumber,
                    legacyLocation: legacyLocation === null || legacyLocation === undefined ? '' : String(legacyLocation).trim(),
                    currentQuantity: undefined,
                    stockLoaded: false
                });
            });
            if (loadedSession.status === 'initializing') {
                session = loadedSession;
                entries = loadedEntries;
                renderCurrentSession();
                return;
            }
            if (loadedEntries.length !== Number(loadedSession.totalProducts)) {
                var applicationStarted = loadedSession.status === 'applying';
                renderHome();
                showError(applicationStarted
                    ? 'عدد سجلات المنتجات المحفوظة لا يطابق الجلسة بعد بدء الاعتماد. أوقفنا المتابعة لمنع تعديل غير مكتمل؛ لا تغيّر المخزون يدويًا قبل مراجعة السجلات.'
                    : 'عدد سجلات المنتجات المحفوظة لا يطابق الجلسة. أوقفنا المتابعة لمنع اعتماد جرد ناقص؛ ألغِ الجلسة إذا لم يبدأ اعتمادها.');
                return;
            }
            if (loadedSession.schemaVersion < LIVE_SESSION_SCHEMA_VERSION &&
                loadedSession.status !== 'applying' &&
                loadedSession.status !== 'applied' &&
                loadedSession.status !== 'abandoned' &&
                loadedSession.status !== 'cancelled') {
                var migration = await migrateLegacySession(loadedSession, loadedEntries);
                loadedSession = migration.session;
                loadedEntries = migration.entries;
            }
            if (generation !== authGeneration || !activeUser) return;
            session = loadedSession;
            entries = loadedEntries;
            editingEntryId = '';
            if (session.status === 'active' && !hasIncompleteEntries(entries)) {
                session.status = 'review';
                session.updatedAt = Date.now();
                await writeCollection('inventoryCountSessions').doc(session.id).update({
                    status: 'review',
                    updatedAt: session.updatedAt
                });
            }
            await refreshVisibleStock();
            if (generation !== authGeneration || !activeUser) return;
            renderCurrentSession();
        } catch (error) {
            console.error('Unable to load inventory count session:', error);
            showError(error && error.message ? error.message : 'تعذر تحميل جلسة الجرد.');
            renderHome();
        } finally {
            isBusy = false;
        }
    }

    async function startSession() {
        if (isBusy || !activeUser) return;
        isBusy = true;
        var stockScope = selectedStockScope;
        var countMode = selectedCountMode === 'category' ? 'category' : 'all';
        var sortMode = selectedCountMode === 'location' ? 'rack' : 'name';
        var initialLetter = selectedCountMode === 'alphabetical' ? selectedLetter : '';
        var locationFilterKey = selectedCountMode === 'location' ? selectedLocation : '';
        var locationFilter = locationOptions.find(function (option) {
            return option.key === locationFilterKey;
        });
        var locationFilterLabel = selectedCountMode === 'location'
            ? locationFilter ? locationFilter.label : 'جميع الأماكن'
            : '';
        var category = categories.find(function (candidate) {
            return candidate.id === selectedCategoryId;
        });
        clearFeedback();
        $('inventoryStartButton').disabled = true;
        $('inventoryCountSetup').querySelectorAll('button').forEach(function (button) { button.disabled = true; });
        $('inventoryCountModeTrigger').disabled = true;
        $('inventoryCountCategoryTrigger').disabled = true;
        try {
            if (countMode === 'category' && !category) {
                throw new Error('اختر فئة صحيحة قبل بدء الجرد.');
            }
            var existing = await getActiveInventorySessions();
            if (existing.docs.length) {
                await refreshSessions(authGeneration);
                return;
            }

            var productSnapshot = await readFromCurrentAccount(currentUserCollection('items'));
            var currencySnapshot = await readFromCurrentAccount(currentUserCollection('currencySettings').doc('settings'));
            var products = productSnapshot.docs.map(mapInventoryProduct);
            if (countMode === 'category') {
                products = helpers.filterProductsByCategory(products, category.id);
            } else if (selectedCountMode === 'alphabetical') {
                products = helpers.filterProductsByInitialLetter(products, initialLetter);
            } else if (selectedCountMode === 'location') {
                products = helpers.filterProductsByLocation(products, locationFilterKey);
            }
            var invalidProduct = products.find(function (product) {
                return product.expectedQuantity === null;
            });
            if (invalidProduct) {
                throw new Error('الكمية المسجلة للمنتج «' + invalidProduct.name + '» غير صالحة. أصلحها في التطبيق قبل بدء الجرد.');
            }
            products = helpers.filterProductsByStockScope(products, stockScope);
            products = helpers.sortProducts(products, sortMode);
            if (!products.length) {
                if (countMode === 'category') {
                    throw new Error('لا توجد منتجات في فئة «' + category.name + '» تطابق نطاق المخزون المختار.');
                }
                if (selectedCountMode === 'alphabetical' && initialLetter) {
                    throw new Error('لا توجد منتجات تبدأ بحرف «' + initialLetter + '» وتطابق نطاق المخزون المختار.');
                }
                if (selectedCountMode === 'location' && locationFilterKey) {
                    throw new Error('لا توجد منتجات في مكان «' + locationFilterLabel + '» تطابق نطاق المخزون المختار.');
                }
                var emptyScopeMessage = stockScope === 'zero'
                    ? 'لا توجد منتجات بكمية صفر لبدء هذا الجرد.'
                    : stockScope === 'available'
                        ? 'لا توجد منتجات متوفرة بكمية أكبر من صفر لبدء الجرد.'
                        : 'لا توجد منتجات في المخزون لبدء الجرد.';
                throw new Error(emptyScopeMessage);
            }

            var currencyData = currencySnapshot.exists ? currencySnapshot.data() || {} : {};
            var exchangeRate = helpers.finiteNumber(currencyData.exchangeRate);
            if (exchangeRate === null || exchangeRate <= 0) exchangeRate = null;
            var secondaryCurrencyEnabled = currencyData.secondaryCurrencyEnabled === true && exchangeRate !== null;
            displayCurrencyMode = ['primary', 'secondary', 'both'].indexOf(currencyData.defaultPriceDisplayCurrency) !== -1
                ? currencyData.defaultPriceDisplayCurrency
                : 'primary';
            var now = Date.now();
            var sessionRef = currentUserCollection('inventoryCountSessions').doc();
            var sessionData = {
                schemaVersion: LIVE_SESSION_SCHEMA_VERSION,
                status: 'initializing',
                totalProducts: products.length,
                completedCount: 0,
                currentIndex: 0,
                applyProgress: 0,
                countMode: countMode,
                categoryId: countMode === 'category' ? category.id : null,
                categoryName: countMode === 'category' ? category.name : '',
                sortMode: sortMode,
                initialLetter: initialLetter,
                initialLetterLabel: selectedCountMode === 'alphabetical'
                    ? (initialLetter ? 'حرف ' + initialLetter : 'جميع الحروف')
                    : '',
                locationFilterKey: locationFilterKey,
                locationFilterLabel: locationFilterLabel,
                stockScope: stockScope,
                exchangeRate: exchangeRate,
                secondaryCurrencyEnabled: secondaryCurrencyEnabled,
                secondaryCurrencyName: String(currencyData.secondaryCurrencyName || currencyData.secondaryCurrencySymbol || 'ل.س').trim() || 'ل.س',
                defaultPriceDisplayCurrency: displayCurrencyMode,
                createdAt: now,
                updatedAt: now
            };
            var sessionBatch = createWriteBatch();
            sessionBatch.set(sessionRef, sessionData);
            await sessionBatch.commit();

            for (var start = 0; start < products.length; start += 400) {
                var entryBatch = createWriteBatch();
                products.slice(start, start + 400).forEach(function (product, offset) {
                    var sequence = start + offset;
                    entryBatch.set(sessionRef.collection('entries').doc(product.id), {
                        productId: product.id,
                        name: product.name,
                        categoryId: product.categoryId,
                        categoryName: product.categoryName,
                        location: product.location,
                        legacyLocation: product.legacyLocation,
                        countedQuantity: null,
                        status: 'pending',
                        sequence: sequence,
                        createdAt: now,
                        updatedAt: now
                    });
                });
                await entryBatch.commit();
            }
            await writeCollection('inventoryCountSessions').doc(sessionRef.id).update({
                status: 'active',
                updatedAt: Date.now()
            });
            session = Object.assign({}, sessionData, { id: sessionRef.id, status: 'active' });
            entries = products.map(function (product, index) {
                return Object.assign({}, product, {
                    id: product.id,
                    // The stock check reads the product by productId; without it a
                    // freshly started session marked every product as deleted.
                    productId: product.id,
                    expectedQuantity: undefined,
                    expectedStockRevision: null,
                    expectedUpdatedAt: null,
                    currentQuantity: undefined,
                    purchasePrice: null,
                    stockLoaded: false,
                    countedQuantity: null,
                    status: 'pending',
                    sequence: index
                });
            });
            await refreshVisibleStock();
            renderCurrentSession();
        } catch (error) {
            console.error('Unable to start inventory count:', error);
            showError(error && error.message ? error.message : 'تعذر بدء جلسة الجرد.');
            try {
                await refreshSessions(authGeneration);
            } catch (refreshError) {
                console.error('Unable to refresh inventory count sessions:', refreshError);
            }
        } finally {
            isBusy = false;
            $('inventoryStartButton').disabled = false;
            $('inventoryCountSetup').querySelectorAll('button').forEach(function (button) { button.disabled = false; });
            $('inventoryCountModeTrigger').disabled = false;
            $('inventoryCountCategoryTrigger').disabled = false;
        }
    }

    async function abandonSession(sessionId) {
        var savedSession = sessions.find(function (candidate) { return candidate.id === sessionId; });
        if (!savedSession || !['initializing', 'migrating', 'active', 'review', 'needs_review'].includes(savedSession.status) || isBusy) return;
        var confirmMessage = Number(savedSession.schemaVersion) >= LIVE_SESSION_SCHEMA_VERSION
            ? 'إلغاء هذه الجلسة؟ ستبقى التصحيحات التي حُفظت على المنتجات، ولن تتغير المنتجات التي لم تُعدّ.'
            : 'إلغاء هذه الجلسة؟ لن تتغير كميات المخزون، وستبقى الجلسة محفوظة كسجل ملغى.';
        if (!window.confirm(confirmMessage)) return;
        isBusy = true;
        clearFeedback();
        try {
            await writeCollection('inventoryCountSessions').doc(sessionId).update({
                status: 'cancelled',
                cancelledAt: Date.now(),
                updatedAt: Date.now()
            });
            sessions = sessions.map(function (candidate) {
                return candidate.id === sessionId
                    ? Object.assign({}, candidate, { status: 'cancelled', cancelledAt: Date.now() })
                    : candidate;
            });
            if (session && session.id === sessionId) {
                session = null;
                entries = [];
            }
            renderHome();
        } catch (error) {
            console.error('Unable to abandon inventory count session:', error);
            showError(error && error.message ? error.message : 'تعذر إلغاء الجلسة.');
        } finally {
            isBusy = false;
        }
    }

    async function updateSessionPosition(index) {
        if (!session || isBusy || index < 0 || index >= entries.length) return;
        isBusy = true;
        clearFeedback();
        try {
            await writeCollection('inventoryCountSessions').doc(session.id).update({
                currentIndex: index,
                updatedAt: Date.now()
            });
            session.currentIndex = index;
            editingEntryId = '';
            await refreshVisibleStock();
            renderCountWork();
        } catch (error) {
            console.error('Unable to save inventory count position:', error);
            showError(error && error.message ? error.message : 'تعذر حفظ موضع الجرد.');
        } finally {
            isBusy = false;
        }
    }

    async function markEntryCounted(entry, quantity) {
        if (!session || isBusy) return;
        if (Number(session.schemaVersion) < LIVE_SESSION_SCHEMA_VERSION) {
            return markLegacyEntryCounted(entry, quantity);
        }
        var normalizedQuantity = helpers.normalizeQuantity(quantity);
        if (normalizedQuantity === null) {
            showError('أدخل كمية صحيحة لا تقل عن صفر.');
            return;
        }
        if (!entry.stockLoaded || helpers.normalizeQuantity(entry.expectedQuantity) === null ||
            helpers.normalizeStockRevision(entry.expectedStockRevision) === null) {
            showError('تعذر التحقق من رصيد المنتج الحالي. حدّث الرصيد قبل حفظ العد.');
            return;
        }

        isBusy = true;
        clearFeedback();
        entry.isSaving = true;
        entry.savingQuantity = normalizedQuantity;
        renderCountWork();
        setCountActionButtonsBusy(true);
        try {
            var expectedStock = {
                quantity: entry.expectedQuantity,
                stockRevision: entry.expectedStockRevision,
                updatedAt: entry.expectedUpdatedAt
            };
            var now = Date.now();
            var result = await runInventoryTransaction(function (transaction) {
                var sessionRef = sessionReference(session.id);
                var entryRef = entriesReference(session.id).doc(entry.id);
                var itemRef = currentUserCollection('items').doc(entry.productId);
                return Promise.all([
                    transaction.get(sessionRef),
                    transaction.get(entryRef),
                    transaction.get(itemRef)
                ]).then(function (snapshots) {
                    var sessionSnapshot = snapshots[0];
                    var entrySnapshot = snapshots[1];
                    var itemSnapshot = snapshots[2];
                    if (!sessionSnapshot.exists || !entrySnapshot.exists) {
                        throw new Error('جلسة الجرد أو سجل المنتج غير موجود.');
                    }
                    var latestSession = sessionSnapshot.data() || {};
                    var latestEntry = entrySnapshot.data() || {};
                    if (!['active', 'review', 'needs_review'].includes(latestSession.status)) {
                        throw new Error('تغيرت حالة جلسة الجرد؛ حدّث الصفحة قبل متابعة العد.');
                    }
                    var isAppliedEntry = latestEntry.status === 'applied';
                    if (latestEntry.status !== 'pending' && !isAppliedEntry) {
                        throw new Error('تغيرت حالة المنتج في الجلسة؛ أعد تحميله قبل متابعة العد.');
                    }
                    var stockVersion = expectedStock;
                    if (isAppliedEntry) {
                        if (helpers.normalizeQuantity(latestEntry.appliedQuantity) === null ||
                            helpers.normalizeStockRevision(latestEntry.stockRevisionAfterCount) === null ||
                            !Object.prototype.hasOwnProperty.call(latestEntry, 'appliedUpdatedAt')) {
                            throw new Error('لا تتوفر بيانات كافية للتحقق من آخر تصحيح؛ حدّث الصفحة قبل المتابعة.');
                        }
                        stockVersion = {
                            quantity: latestEntry.appliedQuantity,
                            stockRevision: latestEntry.stockRevisionAfterCount,
                            updatedAt: latestEntry.appliedUpdatedAt
                        };
                    }

                    var conflictReason = '';
                    var latestQuantity = null;
                    var itemData = null;
                    if (!itemSnapshot.exists) {
                        conflictReason = 'deleted';
                    } else {
                        itemData = itemSnapshot.data() || {};
                        latestQuantity = helpers.normalizeQuantity(itemData.quantity);
                        if (latestQuantity === null) {
                            conflictReason = 'invalid-stock';
                        } else if (helpers.normalizeStockRevision(itemData.stockRevision) === null) {
                            conflictReason = 'invalid-stock-version';
                        } else if (helpers.stockVersionChanged(stockVersion, itemData)) {
                            conflictReason = 'quantity-changed';
                        }
                    }

                    if (conflictReason) {
                        transaction.update(entryRef, {
                            status: 'conflict',
                            conflictReason: conflictReason,
                            expectedQuantity: latestQuantity,
                            expectedStockRevision: itemData ? helpers.normalizeStockRevision(itemData.stockRevision) : null,
                            expectedUpdatedAt: itemData && itemData.updatedAt !== undefined ? itemData.updatedAt : null,
                            countedQuantity: null,
                            updatedAt: now
                        });
                        transaction.update(sessionRef, {
                            status: 'needs_review',
                            completedCount: Math.max(
                                0,
                                (helpers.finiteNumber(latestSession.completedCount) || 0) - (isAppliedEntry ? 1 : 0)
                            ),
                            currentIndex: entry.sequence,
                            updatedAt: now
                        });
                        return {
                            conflictReason: conflictReason,
                            wasApplied: isAppliedEntry,
                            latestQuantity: latestQuantity,
                            stockRevision: itemData ? helpers.normalizeStockRevision(itemData.stockRevision) : null,
                            updatedAt: itemData && itemData.updatedAt !== undefined ? itemData.updatedAt : null
                        };
                    }

                    var stockRevision = helpers.normalizeStockRevision(itemData.stockRevision);
                    var stockChanged = normalizedQuantity !== latestQuantity;
                    if (stockChanged) {
                        transaction.update(itemRef, {
                            quantity: normalizedQuantity,
                            stockRevision: incrementStockRevision(),
                            updatedAt: now
                        });
                    }
                    var nextEntries = entries.map(function (candidate) {
                        return candidate.id === entry.id
                            ? Object.assign({}, candidate, {
                                status: 'applied',
                                expectedQuantity: isAppliedEntry ? latestEntry.expectedQuantity : latestQuantity,
                                expectedStockRevision: stockRevision,
                                expectedUpdatedAt: itemData.updatedAt === undefined ? null : itemData.updatedAt,
                                countedQuantity: normalizedQuantity,
                                purchasePrice: helpers.normalizePurchasePrice(itemData.purchasePrice),
                                stockRevisionAfterCount: stockRevision + (stockChanged ? 1 : 0),
                                appliedUpdatedAt: stockChanged ? now : itemData.updatedAt === undefined ? null : itemData.updatedAt,
                                countedAt: now,
                                appliedAt: now,
                                appliedQuantity: normalizedQuantity,
                                currentQuantity: normalizedQuantity,
                                conflictReason: null
                            })
                            : candidate;
                    });
                    var nextIndex = session.sortMode === 'rack'
                        ? nextRackEntryIndex(nextEntries, entry)
                        : findNextIncomplete(nextEntries, Number(entry.sequence), true);
                    var nextStatus = isAppliedEntry && latestSession.status === 'needs_review'
                        ? 'needs_review'
                        : nextIndex === -1 ? 'review' : 'active';
                    transaction.update(entryRef, {
                        status: 'applied',
                        expectedQuantity: isAppliedEntry ? latestEntry.expectedQuantity : latestQuantity,
                        expectedStockRevision: stockRevision,
                        expectedUpdatedAt: itemData.updatedAt === undefined ? null : itemData.updatedAt,
                        countedQuantity: normalizedQuantity,
                        purchasePrice: helpers.normalizePurchasePrice(itemData.purchasePrice),
                        stockRevisionAfterCount: stockRevision + (stockChanged ? 1 : 0),
                        appliedUpdatedAt: stockChanged ? now : itemData.updatedAt === undefined ? null : itemData.updatedAt,
                        countedAt: now,
                        appliedAt: now,
                        appliedQuantity: normalizedQuantity,
                        conflictReason: null,
                        updatedAt: now
                    });
                    transaction.update(sessionRef, {
                        status: nextStatus,
                        completedCount: countableProducts(nextEntries),
                        currentIndex: nextIndex === -1 ? entry.sequence : nextIndex,
                        updatedAt: now
                    });
                    return {
                        nextEntries: nextEntries,
                        nextIndex: nextIndex,
                        nextStatus: nextStatus
                    };
                });
            });

            if (result.conflictReason) {
                delete entry.isSaving;
                delete entry.savingQuantity;
                entry.status = 'conflict';
                entry.conflictReason = result.conflictReason;
                entry.expectedQuantity = result.latestQuantity;
                entry.expectedStockRevision = result.stockRevision;
                entry.expectedUpdatedAt = result.updatedAt;
                entry.currentQuantity = result.latestQuantity;
                entry.countedQuantity = null;
                entry.stockLoaded = true;
                session.status = 'needs_review';
                if (result.wasApplied) {
                    session.completedCount = Math.max(0, (helpers.finiteNumber(session.completedCount) || 0) - 1);
                }
                session.currentIndex = entry.sequence;
                editingEntryId = '';
                renderCountWork();
                setCountActionButtonsBusy(true);
                showError(result.conflictReason === 'quantity-changed'
                    ? 'تغيّر سجل المنتج أثناء العد؛ لم يُحفظ العدد. حدّث الرصيد وأعد العد.'
                    : result.conflictReason === 'deleted'
                        ? 'حُذف المنتج من المخزون؛ لم يُحفظ العدد.'
                        : 'تعذر التحقق من رصيد المنتج؛ لم يُحفظ العدد.');
                return;
            }

            entries = result.nextEntries;
            entries.forEach(function (candidate) {
                delete candidate.isSaving;
                delete candidate.savingQuantity;
            });
            session.status = result.nextStatus;
            session.completedCount = countableProducts(entries);
            session.currentIndex = result.nextIndex === -1 ? entry.sequence : result.nextIndex;
            editingEntryId = '';
            if (result.nextStatus === 'review') {
                renderReview();
            } else {
                renderCountWork();
            }
        } catch (error) {
            delete entry.isSaving;
            delete entry.savingQuantity;
            renderCountWork();
            setCountActionButtonsBusy(true);
            console.error('Unable to save inventory count immediately:', error);
            showError(error && error.message ? error.message : 'تعذر حفظ نتيجة العد وتحديث المخزون.');
        } finally {
            isBusy = false;
            setCountActionButtonsBusy(false);
        }
    }

    async function markLegacyEntryCounted(entry, quantity) {
        if (!session || isBusy) return;
        var normalizedQuantity = helpers.normalizeQuantity(quantity);
        if (normalizedQuantity === null) {
            showError('أدخل كمية صحيحة لا تقل عن صفر.');
            return;
        }
        isBusy = true;
        clearFeedback();
        entry.isSaving = true;
        entry.savingQuantity = normalizedQuantity;
        renderCountWork();
        setCountActionButtonsBusy(true);
        try {
            var nextEntries = entries.map(function (candidate) {
                return candidate.id === entry.id
                    ? Object.assign({}, candidate, { status: 'counted', countedQuantity: normalizedQuantity })
                    : candidate;
            });
            var nextIndex = session.sortMode === 'rack'
                ? nextRackEntryIndex(nextEntries, entry)
                : findNextIncomplete(nextEntries, Number(entry.sequence), true);
            var nextStatus = nextIndex === -1 ? 'review' : 'active';
            var now = Date.now();
            await runInventoryTransaction(function (transaction) {
                return Promise.all([
                    transaction.get(sessionReference(session.id)),
                    transaction.get(entriesReference(session.id).doc(entry.id))
                ]).then(function (snapshots) {
                    var sessionSnapshot = snapshots[0];
                    var entrySnapshot = snapshots[1];
                    if (!sessionSnapshot.exists || !entrySnapshot.exists) throw new Error('جلسة الجرد أو المنتج غير موجود.');
                    var latestSession = sessionSnapshot.data() || {};
                    var latestEntry = entrySnapshot.data() || {};
                    if (latestSession.status !== 'active' && latestSession.status !== 'needs_review') {
                        throw new Error('تغيرت حالة جلسة الجرد؛ حدّث الصفحة قبل متابعة العد.');
                    }
                    if (latestEntry.status === 'applied' || latestEntry.status === 'excluded') {
                        throw new Error('تم اعتماد هذا المنتج مسبقًا ولا يمكن تعديل نتيجته.');
                    }
                    transaction.update(entriesReference(session.id).doc(entry.id), {
                        status: 'counted',
                        countedQuantity: normalizedQuantity,
                        countedAt: now,
                        conflictReason: null,
                        updatedAt: now
                    });
                    transaction.update(sessionReference(session.id), {
                        status: nextStatus,
                        completedCount: countableProducts(nextEntries),
                        currentIndex: nextIndex === -1 ? entry.sequence : nextIndex,
                        updatedAt: now
                    });
                    return true;
                });
            });
            nextEntries.forEach(function (candidate) {
                delete candidate.isSaving;
                delete candidate.savingQuantity;
            });
            entries = nextEntries;
            session.status = nextStatus;
            session.completedCount = countableProducts(entries);
            session.currentIndex = nextIndex === -1 ? entry.sequence : nextIndex;
            editingEntryId = '';
            if (nextStatus === 'review') renderReview();
            else {
                renderCountWork();
                setCountActionButtonsBusy(true);
            }
        } catch (error) {
            delete entry.isSaving;
            delete entry.savingQuantity;
            renderCountWork();
            setCountActionButtonsBusy(true);
            console.error('Unable to save inventory count:', error);
            showError(error && error.message ? error.message : 'تعذر حفظ نتيجة العد. لم تُعتمد هذه الكمية.');
        } finally {
            isBusy = false;
            setCountActionButtonsBusy(false);
        }
    }

    async function excludeDeletedEntry(entry) {
        if (!session || isBusy) return;
        if (!window.confirm('تأكيد استبعاد «' + entry.name + '»؟ سيظهر ضمن المنتجات المستبعدة ولن يُحدّث المخزون.')) return;
        isBusy = true;
        clearFeedback();
        try {
            var nextEntries = entries.map(function (candidate) {
                return candidate.id === entry.id
                    ? Object.assign({}, candidate, { status: 'excluded', countedQuantity: null })
                    : candidate;
            });
            var nextIndex = session.sortMode === 'rack'
                ? nextRackEntryIndex(nextEntries, entry)
                : findNextIncomplete(nextEntries, Number(entry.sequence), true);
            var nextStatus = nextIndex === -1 ? 'review' : 'active';
            var now = Date.now();
            await runInventoryTransaction(function (transaction) {
                var itemRef = currentUserCollection('items').doc(entry.productId);
                return Promise.all([
                    transaction.get(sessionReference(session.id)),
                    transaction.get(entriesReference(session.id).doc(entry.id)),
                    transaction.get(itemRef)
                ]).then(function (snapshots) {
                    if (!snapshots[0].exists || !snapshots[1].exists) throw new Error('جلسة الجرد أو سجل المنتج غير موجود.');
                    var currentEntry = snapshots[1].data() || {};
                    var liveSession = snapshots[0].data() || {};
                    var isPendingDeletion = Number(liveSession.schemaVersion) >= LIVE_SESSION_SCHEMA_VERSION &&
                        currentEntry.status === 'pending';
                    if (snapshots[2].exists ||
                        (!isPendingDeletion && (currentEntry.status !== 'conflict' || currentEntry.conflictReason !== 'deleted'))) {
                        throw new Error('لم يعد المنتج في حالة تسمح باستبعاده. حدّث الصفحة.');
                    }
                    transaction.update(entriesReference(session.id).doc(entry.id), {
                        status: 'excluded',
                        countedQuantity: null,
                        excludedAt: now,
                        updatedAt: now
                    });
                    transaction.update(sessionReference(session.id), {
                        status: nextStatus,
                        completedCount: countableProducts(nextEntries),
                        currentIndex: nextIndex === -1 ? entry.sequence : nextIndex,
                        updatedAt: now
                    });
                });
            });
            entries = nextEntries;
            session.status = nextStatus;
            session.completedCount = countableProducts(entries);
            session.currentIndex = nextIndex === -1 ? entry.sequence : nextIndex;
            await refreshVisibleStock();
            if (nextStatus === 'review') renderReview();
            else renderCountWork();
        } catch (error) {
            console.error('Unable to exclude deleted inventory count entry:', error);
            showError(error && error.message ? error.message : 'تعذر استبعاد المنتج.');
        } finally {
            isBusy = false;
        }
    }

    async function refreshConflictEntry(entry) {
        if (!session || isBusy) return;
        if (Number(session.schemaVersion) < LIVE_SESSION_SCHEMA_VERSION) {
            return refreshLegacyConflictEntry(entry);
        }
        isBusy = true;
        clearFeedback();
        try {
            var sessionRef = sessionReference(session.id);
            var entryRef = entriesReference(session.id).doc(entry.id);
            var itemRef = currentUserCollection('items').doc(entry.productId);
            var now = Date.now();
            var latestStock = await runInventoryTransaction(function (transaction) {
                return Promise.all([
                    transaction.get(sessionRef),
                    transaction.get(entryRef),
                    transaction.get(itemRef)
                ]).then(function (snapshots) {
                    if (!snapshots[0].exists || !snapshots[1].exists) {
                        throw new Error('جلسة الجرد أو سجل المنتج غير موجود.');
                    }
                    var currentEntry = snapshots[1].data() || {};
                    var liveSession = snapshots[0].data() || {};
                    var refreshablePendingEntry = Number(liveSession.schemaVersion) >= LIVE_SESSION_SCHEMA_VERSION &&
                        currentEntry.status === 'pending';
                    if (currentEntry.status !== 'conflict' && !refreshablePendingEntry) {
                        throw new Error('تغيرت حالة المنتج؛ حدّث الصفحة وحاول مجددًا.');
                    }
                    if (!snapshots[2].exists) {
                        return { deleted: true };
                    }
                    var productData = snapshots[2].data() || {};
                    var quantity = helpers.normalizeQuantity(productData.quantity);
                    var revision = helpers.normalizeStockRevision(productData.stockRevision);
                    if (quantity === null) throw new Error('الكمية المسجلة ما زالت غير صالحة. أصلحها في التطبيق ثم أعد الفحص.');
                    if (revision === null) throw new Error('تعذر التحقق من إصدار مخزون المنتج؛ راجع سجل المنتج قبل العد.');
                    transaction.update(entryRef, {
                        expectedQuantity: quantity,
                        expectedStockRevision: revision,
                        expectedUpdatedAt: productData.updatedAt === undefined ? null : productData.updatedAt,
                        purchasePrice: helpers.normalizePurchasePrice(productData.purchasePrice),
                        countedQuantity: null,
                        status: 'pending',
                        conflictReason: null,
                        updatedAt: now
                    });
                    transaction.update(sessionRef, {
                        status: 'active',
                        currentIndex: entry.sequence,
                        updatedAt: now
                    });
                    return {
                        quantity: quantity,
                        revision: revision,
                        updatedAt: productData.updatedAt === undefined ? null : productData.updatedAt,
                        purchasePrice: helpers.normalizePurchasePrice(productData.purchasePrice)
                    };
                });
            });
            if (latestStock.deleted) {
                entry.conflictReason = 'deleted';
                entry.currentQuantity = null;
                renderCountWork();
                showError('لم يعد المنتج موجودًا في المخزون. استبعده من الجلسة أو أعده من التطبيق أولًا.');
                return;
            }
            Object.assign(entry, {
                expectedQuantity: latestStock.quantity,
                expectedStockRevision: latestStock.revision,
                expectedUpdatedAt: latestStock.updatedAt,
                currentQuantity: latestStock.quantity,
                purchasePrice: latestStock.purchasePrice,
                countedQuantity: null,
                status: 'pending',
                conflictReason: null,
                stockLoaded: true
            });
            session.status = 'active';
            session.currentIndex = entry.sequence;
            editingEntryId = '';
            renderCountWork();
        } catch (error) {
            console.error('Unable to refresh conflicted live inventory product:', error);
            showError(error && error.message ? error.message : 'تعذر إعادة فحص المنتج.');
        } finally {
            isBusy = false;
        }
    }

    async function refreshLegacyConflictEntry(entry) {
        if (!session || isBusy) return;
        isBusy = true;
        clearFeedback();
        try {
            var productSnapshot = await readFromCurrentAccount(currentUserCollection('items').doc(entry.productId));
            if (!productSnapshot.exists) {
                entry.conflictReason = 'deleted';
                renderCountWork();
                showError('لم يعد المنتج موجودًا في المخزون. استبعده من الجلسة أو أعده من التطبيق أولًا.');
                return;
            }
            var productData = productSnapshot.data() || {};
            var latestQuantity = helpers.normalizeQuantity(productData.quantity);
            if (latestQuantity === null) throw new Error('الكمية ما زالت غير صالحة. أصلحها في التطبيق ثم أعد الفحص.');
            var nextEntries = entries.map(function (candidate) {
                return candidate.id === entry.id
                    ? Object.assign({}, candidate, {
                        expectedQuantity: latestQuantity,
                        purchasePrice: helpers.normalizePurchasePrice(productData.purchasePrice),
                        status: 'pending',
                        countedQuantity: null,
                        conflictReason: null
                    })
                    : candidate;
            });
            var now = Date.now();
            await runInventoryTransaction(function (transaction) {
                return Promise.all([
                    transaction.get(sessionReference(session.id)),
                    transaction.get(entriesReference(session.id).doc(entry.id))
                ]).then(function (snapshots) {
                    if (!snapshots[0].exists || !snapshots[1].exists) throw new Error('جلسة الجرد أو المنتج غير موجود.');
                    var currentEntry = snapshots[1].data() || {};
                    if (currentEntry.status !== 'conflict') throw new Error('تغيرت حالة المنتج؛ حدّث الصفحة وحاول مجددًا.');
                    transaction.update(entriesReference(session.id).doc(entry.id), {
                        expectedQuantity: latestQuantity,
                        purchasePrice: helpers.normalizePurchasePrice(productData.purchasePrice),
                        countedQuantity: null,
                        status: 'pending',
                        conflictReason: null,
                        updatedAt: now
                    });
                    transaction.update(sessionReference(session.id), {
                        status: 'active',
                        currentIndex: entry.sequence,
                        updatedAt: now
                    });
                });
            });
            entries = nextEntries;
            session.status = 'active';
            session.currentIndex = entry.sequence;
            editingEntryId = '';
            renderCountWork();
        } catch (error) {
            console.error('Unable to refresh conflicted inventory product:', error);
            showError(error && error.message ? error.message : 'تعذر إعادة فحص المنتج.');
        } finally {
            isBusy = false;
        }
    }

    function openApplyConfirmation() {
        if (!session || session.status !== 'review' || hasIncompleteEntries(entries)) {
            showError('أكمل مراجعة كل المنتجات قبل اعتماد الجرد.');
            return;
        }
        var liveCountSession = Number(session.schemaVersion) >= LIVE_SESSION_SCHEMA_VERSION;
        var summary = helpers.summarizeEntries(entries);
        var pendingChanges = entries.filter(function (entry) {
            return entry.status === 'counted' &&
                helpers.normalizeQuantity(entry.countedQuantity) !== helpers.normalizeQuantity(entry.expectedQuantity);
        }).length;
        $('inventoryApplyDialogTitle').textContent = liveCountSession ? 'إنهاء الجرد؟' : 'اعتماد نتائج الجرد؟';
        $('inventoryConfirmApply').textContent = liveCountSession ? 'نعم، أنهِ الجرد' : 'نعم، اعتمد الجرد';
        $('inventoryApplyDialogDescription').textContent = liveCountSession
            ? 'تم تحديث مخزون كل منتج مباشرة بعد حفظ عدّه. سيؤدي هذا الإجراء إلى إنهاء الجلسة فقط. قيمة رأس المال المحصاة ' +
                formatMoney(summary.capitalPrimary) + ' $.'
            : 'سيتم تحديث كمية ' + formatNumber(pendingChanges) + ' منتج مختلف، والتحقق من بقية المنتجات. ' +
                'لن يتم تجاوز أي حركة مخزون حدثت بعد العد؛ ستتوقف العملية عند وجود تعارض لتعيد عدّ المنتج. ' +
                'قيمة رأس المال المحصاة ' + formatMoney(summary.capitalPrimary) + ' $.';
        $('inventoryApplyDialog').showModal();
    }

    async function markApplyConflicts(conflicts, sessionRef) {
        var now = Date.now();
        var batch = createWriteBatch();
        conflicts.forEach(function (conflict) {
            var update = {
                status: 'conflict',
                conflictReason: conflict.reason,
                latestQuantity: conflict.latestQuantity,
                countedQuantity: null,
                updatedAt: now
            };
            if (conflict.latestQuantity !== null) update.expectedQuantity = conflict.latestQuantity;
            var entryReference = entriesReference(session.id).doc(conflict.entry.id);
            if (conflict.reason === 'missing-entry') {
                var restoredEntry = Object.assign({}, conflict.entry, update);
                delete restoredEntry.id;
                batch.set(entryReference, restoredEntry);
            } else {
                batch.update(entryReference, update);
            }
        });
        batch.update(sessionRef, {
            status: 'needs_review',
            currentIndex: conflicts[0].entry.sequence,
            updatedAt: now
        });
        await batch.commit();
        conflicts.forEach(function (conflict) {
            var localEntry = entries.find(function (candidate) { return candidate.id === conflict.entry.id; });
            if (!localEntry) return;
            localEntry.status = 'conflict';
            localEntry.conflictReason = conflict.reason;
            localEntry.latestQuantity = conflict.latestQuantity;
            localEntry.countedQuantity = null;
            if (conflict.latestQuantity !== null) localEntry.expectedQuantity = conflict.latestQuantity;
        });
        session.status = 'needs_review';
        session.currentIndex = conflicts[0].entry.sequence;
    }

    async function applyEntryChunk(candidates, sessionRef) {
        return runInventoryTransaction(function (transaction) {
            var references = [sessionRef];
            candidates.forEach(function (entry) {
                references.push(currentUserCollection('items').doc(entry.productId));
                references.push(entriesReference(session.id).doc(entry.id));
            });
            return Promise.all(references.map(function (reference) { return transaction.get(reference); }))
                .then(function (snapshots) {
                    var sessionSnapshot = snapshots[0];
                    if (!sessionSnapshot.exists || (sessionSnapshot.data() || {}).status !== 'applying') {
                        throw new Error('تغيرت حالة جلسة الجرد؛ أعد تحميل الصفحة قبل متابعة الاعتماد.');
                    }
                    var operations = [];
                    var conflicts = [];
                    var snapshotIndex = 1;
                    candidates.forEach(function (candidate) {
                        var itemSnapshot = snapshots[snapshotIndex++];
                        var entrySnapshot = snapshots[snapshotIndex++];
                        if (!entrySnapshot.exists) {
                            conflicts.push({ entry: candidate, reason: 'missing-entry', latestQuantity: null });
                            return;
                        }
                        var savedEntry = entrySnapshot.data() || {};
                        if (savedEntry.status === 'applied' || savedEntry.status === 'excluded') return;
                        if (!itemSnapshot.exists) {
                            conflicts.push({ entry: candidate, reason: 'deleted', latestQuantity: null });
                            return;
                        }
                        if (savedEntry.status !== 'counted') {
                            conflicts.push({ entry: candidate, reason: 'not-counted', latestQuantity: null });
                            return;
                        }
                        var itemData = itemSnapshot.data() || {};
                        var latestQuantity = helpers.normalizeQuantity(itemData.quantity);
                        if (latestQuantity === null) {
                            conflicts.push({ entry: candidate, reason: 'invalid-stock', latestQuantity: null });
                            return;
                        }
                        if (latestQuantity !== helpers.normalizeQuantity(savedEntry.expectedQuantity)) {
                            conflicts.push({ entry: candidate, reason: 'quantity-changed', latestQuantity: latestQuantity });
                            return;
                        }
                        var countedQuantity = helpers.normalizeQuantity(savedEntry.countedQuantity);
                        if (countedQuantity === null) {
                            conflicts.push({ entry: candidate, reason: 'invalid-count', latestQuantity: latestQuantity });
                            return;
                        }
                        operations.push({
                            entry: candidate,
                            entryReference: entriesReference(session.id).doc(candidate.id),
                            itemReference: currentUserCollection('items').doc(candidate.productId),
                            latestQuantity: latestQuantity,
                            countedQuantity: countedQuantity
                        });
                    });
                    if (conflicts.length) return { conflicts: conflicts };
                    var now = Date.now();
                    operations.forEach(function (operation) {
                        if (operation.countedQuantity !== operation.latestQuantity) {
                            transaction.update(operation.itemReference, {
                                quantity: operation.countedQuantity,
                                stockRevision: incrementStockRevision(),
                                updatedAt: now
                            });
                        }
                        transaction.update(operation.entryReference, {
                            status: 'applied',
                            appliedQuantity: operation.countedQuantity,
                            appliedAt: now,
                            updatedAt: now
                        });
                    });
                    var previousProgress = helpers.finiteNumber((sessionSnapshot.data() || {}).applyProgress) || 0;
                    transaction.update(sessionRef, {
                        applyProgress: previousProgress + operations.length,
                        updatedAt: now
                    });
                    return {
                        appliedIds: operations.map(function (operation) { return operation.entry.id; }),
                        applyProgress: previousProgress + operations.length
                    };
                });
        });
    }

    async function applySession() {
        if (!session || !['review', 'applying'].includes(session.status) || isBusy) return;
        setBusy(true);
        clearFeedback();
        $('inventoryApplyButton').disabled = true;
        var reference = sessionReference(session.id);
        try {
            if (Number(session.schemaVersion) >= LIVE_SESSION_SCHEMA_VERSION) {
                var completedAt = Date.now();
                await writeCollection('inventoryCountSessions').doc(session.id).update({
                    status: 'completed',
                    completedAt: completedAt,
                    updatedAt: completedAt
                });
                session.status = 'completed';
                session.completedAt = completedAt;
                session.updatedAt = completedAt;
                renderCompleted();
                return;
            }
            var now = Date.now();
            await writeCollection('inventoryCountSessions').doc(session.id).update({
                status: 'applying',
                applyProgress: entries.filter(function (entry) { return entry.status === 'applied'; }).length,
                updatedAt: now
            });
            session.status = 'applying';
            session.applyProgress = entries.filter(function (entry) { return entry.status === 'applied'; }).length;
            renderApplying(false);

            for (var start = 0; start < entries.length; start += APPLY_BATCH_SIZE) {
                var candidates = entries.slice(start, start + APPLY_BATCH_SIZE).filter(function (entry) {
                    return entry.status === 'counted';
                });
                if (!candidates.length) continue;
                var result = await applyEntryChunk(candidates, reference);
                if (result.conflicts && result.conflicts.length) {
                    await markApplyConflicts(result.conflicts, reference);
                    editingEntryId = '';
                    renderCountWork();
                    return;
                }
                (result.appliedIds || []).forEach(function (entryId) {
                    var localEntry = entries.find(function (candidate) { return candidate.id === entryId; });
                    if (localEntry) localEntry.status = 'applied';
                });
                session.applyProgress = result.applyProgress;
                renderApplying(false);
            }

            await writeCollection('inventoryCountSessions').doc(session.id).update({
                status: 'applied',
                completedAt: Date.now(),
                updatedAt: Date.now()
            });
            session.status = 'applied';
            sessions = [];
            renderCompleted();
        } catch (error) {
            console.error('Unable to apply inventory count:', error);
            if (session.status === 'applying') {
                renderApplying(true);
                showError(error && error.message
                    ? error.message + ' بقيت الجلسة محفوظة؛ يمكنك استكمال الاعتماد بعد التحقق.'
                    : 'تعذر تأكيد الاعتماد. بقيت الجلسة محفوظة لاستكمالها.');
            } else {
                renderReview();
                showError(error && error.message ? error.message : 'تعذر اعتماد الجرد.');
            }
        } finally {
            setBusy(false);
            $('inventoryApplyButton').disabled = false;
            $('inventoryResumeApply').disabled = false;
        }
    }

    async function beginApply() {
        if ($('inventoryApplyDialog').open) $('inventoryApplyDialog').close();
        await applySession();
    }

    async function openReviewEntry(entryId) {
        if (!session || isBusy) return;
        var index = entries.findIndex(function (entry) { return entry.id === entryId; });
        if (index < 0) return;
        isBusy = true;
        clearFeedback();
        try {
            await writeCollection('inventoryCountSessions').doc(session.id).update({
                status: 'active',
                currentIndex: index,
                updatedAt: Date.now()
            });
            session.status = 'active';
            session.currentIndex = index;
            editingEntryId = '';
            renderCountWork();
        } catch (error) {
            console.error('Unable to reopen inventory count entry:', error);
            showError(error && error.message ? error.message : 'تعذر فتح المنتج للمراجعة.');
        } finally {
            isBusy = false;
        }
    }

    async function finishRackReview() {
        if (!session || session.sortMode !== 'rack' || isBusy || hasIncompleteEntries(entries)) return;
        isBusy = true;
        clearFeedback();
        try {
            await writeCollection('inventoryCountSessions').doc(session.id).update({
                status: 'review',
                updatedAt: Date.now()
            });
            session.status = 'review';
            editingEntryId = '';
            renderReview();
        } catch (error) {
            console.error('Unable to return to inventory review:', error);
            showError(error && error.message ? error.message : 'تعذر العودة إلى مراجعة النتائج.');
        } finally {
            isBusy = false;
        }
    }

    async function initializeActiveUser(user, generation) {
        activeUser = user;
        database = null;
        onlineWrites = null;
        clearFeedback();
        session = null;
        entries = [];
        sessions = [];
        categories = [];
        selectedLetter = '';
        selectedLocation = '';
        $('inventoryStartButton').disabled = true;
        $('inventoryCountLetterTrigger').disabled = true;
        $('inventoryCountLocationTrigger').disabled = true;
        if (user.isAnonymous) {
            if (!window.XMetalGuestLocalStore) throw new Error('طبقة التخزين المحلي للحساب التجريبي غير متاحة.');
            var creationTime = user.metadata && user.metadata.creationTime
                ? Date.parse(user.metadata.creationTime)
                : NaN;
            var guestAccount = await window.XMetalGuestLocalStore.ensureGuestAccount(
                user.uid,
                Number.isFinite(creationTime) ? creationTime : undefined,
                Boolean(user.requiresGuestCreationTime)
            );
            if (generation !== authGeneration || !activeUser) return;
            if (guestAccount.status !== 'approved') throw new Error('الحساب التجريبي غير متاح للجرد.');
            database = window.XMetalGuestLocalStore.forUser(user.uid);
            await database.ready;
        } else {
            var persistence = await window.firebaseDbPersistenceReady;
            if (generation !== authGeneration || !activeUser) return;
            if (persistence && persistence.error) throw persistence.error;
            if (typeof window.getFirebaseDb !== 'function') throw new Error('خدمة قاعدة البيانات غير متاحة.');
            database = window.getFirebaseDb();
            if (!database) throw new Error('تعذر فتح قاعدة البيانات.');
            if (!window.IdaraFirestoreOnlineWrites || typeof window.IdaraFirestoreOnlineWrites.create !== 'function') {
                throw new Error('خدمة الحفظ الآمن غير متاحة. حدّث الصفحة وحاول مجددًا.');
            }
            onlineWrites = window.IdaraFirestoreOnlineWrites.create({
                projectId: window.firebaseProjectId,
                auth: auth,
                fieldValue: window.firebase && window.firebase.firestore ? window.firebase.firestore.FieldValue : null,
                onOffline: function (error) {
                    showError(error && error.message || 'انقطع الاتصال؛ لم يتم تأكيد التغيير.');
                },
                onOnline: function () {},
                canWrite: function () { return Boolean(auth && auth.currentUser && !auth.currentUser.isAnonymous); }
            });
        }
        if (generation !== authGeneration || !activeUser) return;
        $('inventoryAuthLoading').hidden = true;
        $('inventoryCountApp').hidden = false;
        await Promise.all([
            refreshCategories(generation),
            refreshCountFilterOptions(generation),
            refreshSessions(generation)
        ]);
        if (generation !== authGeneration || !activeUser) return;
        $('inventoryStartButton').disabled = false;
    }

    function readLaunchSession() {
        var serializedSession;
        try {
            serializedSession = window.sessionStorage.getItem(inventorySessionHandoffKey);
        } catch (error) {
            console.error('Unable to read the inventory session handoff:', error);
            return null;
        }
        if (!serializedSession) return null;
        try {
            var handoff = JSON.parse(serializedSession);
            if (!handoff || typeof handoff.uid !== 'string' || !handoff.uid ||
                (handoff.accountType !== 'guest' && handoff.accountType !== 'registered') ||
                (handoff.offlineGuest && handoff.accountType !== 'guest')) return null;
            return handoff;
        } catch (error) {
            console.error('Invalid inventory session handoff:', error);
            return null;
        }
    }

    function returnToApplication() {
        window.location.replace('index.html');
    }

    function offlineGuestFromHandoff(handoff) {
        return {
            uid: handoff.uid,
            isAnonymous: true,
            displayName: 'ضيف تجريبي',
            metadata: handoff.creationTime ? { creationTime: handoff.creationTime } : {},
            requiresGuestCreationTime: Boolean(handoff.requiresGuestCreationTime)
        };
    }

    function bindAuthentication() {
        var handoff = readLaunchSession();
        document.querySelectorAll('.inventory-count-header a[href="index.html"]').forEach(function (link) {
            link.addEventListener('click', function () {
                try {
                    window.sessionStorage.removeItem(inventorySessionHandoffKey);
                } catch (error) {
                    console.error('Unable to clear the inventory session handoff:', error);
                }
            });
        });
        if (!handoff) {
            returnToApplication();
            return;
        }

        function initializeForHandoffUser(user, generation) {
            if (!user || user.uid !== handoff.uid ||
                Boolean(user.isAnonymous) !== (handoff.accountType === 'guest')) {
                returnToApplication();
                return;
            }
            $('inventoryAuthLoading').hidden = false;
            $('inventoryCountApp').hidden = true;
            initializeActiveUser(user, generation).catch(function (error) {
                if (generation !== authGeneration) return;
                console.error('Unable to initialize inventory count page:', error);
                $('inventoryAuthLoading').hidden = true;
                $('inventoryCountApp').hidden = false;
                renderHome();
                showError(error && error.message ? error.message : 'تعذر تهيئة صفحة الجرد.');
            });
        }

        function initializeOfflineGuest(generation) {
            initializeForHandoffUser(offlineGuestFromHandoff(handoff), generation);
        }

        if (!auth || typeof auth.onAuthStateChanged !== 'function') {
            if (handoff.accountType === 'guest' && handoff.offlineGuest) {
                authGeneration += 1;
                initializeOfflineGuest(authGeneration);
            } else {
                returnToApplication();
            }
            return;
        }
        auth.onAuthStateChanged(function (user) {
            authGeneration += 1;
            var generation = authGeneration;
            if (!user && handoff.accountType === 'guest' && handoff.offlineGuest) {
                initializeOfflineGuest(generation);
                return;
            }
            initializeForHandoffUser(user, generation);
        }, function (error) {
            console.error('Inventory page auth observer failed:', error);
            if (handoff.accountType === 'guest' && handoff.offlineGuest) {
                authGeneration += 1;
                initializeOfflineGuest(authGeneration);
                return;
            }
            $('inventoryAuthLoading').hidden = true;
            $('inventoryCountApp').hidden = false;
            renderHome();
            showError('تعذر التحقق من جلسة التطبيق. ارجع إلى التطبيق وحاول مجددًا.');
        });
    }

    function bindInventoryActions() {
        bindInventoryPickers();
        $('inventoryStartButton').addEventListener('click', startSession);
        $('inventoryStartAnother').addEventListener('click', function () {
            session = null;
            entries = [];
            refreshSessions(authGeneration).catch(function (error) {
                console.error('Unable to refresh sessions before starting another inventory count:', error);
                showError(error && error.message ? error.message : 'تعذر تحديث جلسات الجرد.');
            });
        });
        $('inventorySessionList').addEventListener('click', function (event) {
            var resumeButton = event.target.closest('[data-resume-session]');
            if (resumeButton) {
                loadSession(resumeButton.dataset.resumeSession, authGeneration);
                return;
            }
            var abandonButton = event.target.closest('[data-abandon-session]');
            if (abandonButton) abandonSession(abandonButton.dataset.abandonSession);
        });
        $('inventoryCountProduct').addEventListener('click', function (event) {
            var button = event.target.closest('[data-count-action]');
            if (!button || !session) return;
            var action = button.dataset.countAction;
            if (action === 'pause') {
                pauseSession(authGeneration);
                return;
            }
            var entry = button.dataset.entryId
                ? entries.find(function (candidate) { return candidate.id === button.dataset.entryId; })
                : entries[Number(session.currentIndex)];
            if (!entry) return;
            if (action === 'correct') {
                markEntryCounted(entry, entry.expectedQuantity);
            } else if (action === 'edit' || action === 'edit-recorded') {
                editingEntryId = entry.id;
                renderCountWork();
            } else if (action === 'save-count') {
                var input = $(button.dataset.quantityInput || 'inventoryActualQuantity');
                if (input) markEntryCounted(entry, input.value);
            } else if (action === 'cancel-edit') {
                editingEntryId = '';
                renderCountWork();
            } else if (action === 'previous' && entry.sequence > 0) {
                updateSessionPosition(entry.sequence - 1);
            } else if (action === 'skip' || action === 'next') {
                var nextIndex = findNextIncomplete(entries, Number(entry.sequence), true);
                if (nextIndex === -1) {
                    if (!hasIncompleteEntries(entries)) {
                        session.status = 'review';
                        writeCollection('inventoryCountSessions').doc(session.id).update({
                            status: 'review',
                            updatedAt: Date.now()
                        }).then(renderReview).catch(function (error) {
                            console.error('Unable to open inventory review:', error);
                            showError('تعذر فتح المراجعة. حاول مجددًا.');
                        });
                    }
                } else {
                    updateSessionPosition(nextIndex);
                }
            } else if (action === 'finish-rack-review') {
                finishRackReview();
            } else if (action === 'exclude-deleted') {
                excludeDeletedEntry(entry);
            } else if (action === 'refresh-conflict') {
                refreshConflictEntry(entry);
            }
        });
        $('inventoryCountDifferences').addEventListener('click', function (event) {
            var button = event.target.closest('[data-review-entry]');
            if (button) openReviewEntry(button.dataset.reviewEntry);
        });
        $('inventoryApplyButton').addEventListener('click', openApplyConfirmation);
        $('inventoryCancelApply').addEventListener('click', function () {
            if ($('inventoryApplyDialog').open) $('inventoryApplyDialog').close();
        });
        $('inventoryConfirmApply').addEventListener('click', beginApply);
        $('inventoryResumeApply').addEventListener('click', applySession);
    }

    bindAuthentication();
    bindInventoryActions();
}());
