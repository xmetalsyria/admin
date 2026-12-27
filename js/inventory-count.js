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
    var session = null;
    var entries = [];
    var selectedSortMode = 'name';
    var selectedStockScope = 'available';
    var ACTIVE_STATUSES = ['initializing', 'active', 'review', 'applying', 'needs_review'];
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

    function showMessage(message, type) {
        var messageElement = $('inventoryCountMessage');
        messageElement.textContent = message || '';
        messageElement.hidden = !message;
        messageElement.classList.toggle('is-warning', type === 'warning');
        messageElement.classList.toggle('is-success', type === 'success');
    }

    function showError(message) {
        var errorElement = $('inventoryCountError');
        errorElement.textContent = message || '';
        errorElement.hidden = !message;
    }

    function clearFeedback() {
        showMessage('');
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

    function getCurrencyLabel(currencySession) {
        return currencySession.secondaryCurrencyEnabled
            ? currencySession.secondaryCurrencyName || 'العملة الثانوية'
            : '$';
    }

    function formatCapital(summary, currencySession) {
        var primary = formatMoney(summary.capitalPrimary) + ' $';
        var rate = helpers.finiteNumber(currencySession.exchangeRate);
        if (!currencySession.secondaryCurrencyEnabled || rate === null || rate <= 0) return escapeHtml(primary);
        var secondary = Math.round(summary.capitalPrimary * rate);
        return escapeHtml(primary) + '<br><span>' + escapeHtml(formatNumber(secondary) + ' ' + getCurrencyLabel(currencySession)) + '</span>';
    }

    function renderSummary(containerId) {
        var container = $(containerId);
        var summary = helpers.summarizeEntries(entries);
        var currencySession = session || {};
        var capitalNote = summary.missingCostProducts
            ? 'لا يشمل ' + formatNumber(summary.missingCostProducts) + ' منتجات بلا سعر شراء'
            : 'بحسب تكلفة الشراء المسجلة عند بدء الجرد';
        container.innerHTML =
            '<article class="inventory-count-summary-card"><span>المنتجات المجردة</span><strong>' +
                formatNumber(summary.countedProducts) + ' / ' + formatNumber(summary.totalProducts) +
                '</strong><small>' + escapeHtml(stockScopeLabel(currencySession.stockScope)) + ' · المستبعدة ' + formatNumber(summary.excludedProducts) + '</small></article>' +
            '<article class="inventory-count-summary-card"><span>القطع التي تم عدّها</span><strong>' +
                formatNumber(summary.countedPieces) + '</strong><small>قطعة في المنتجات المؤكدة</small></article>' +
            '<article class="inventory-count-summary-card"><span>رأس المال المحصى</span><strong>' +
                formatCapital(summary, currencySession) + '</strong><small>' + escapeHtml(capitalNote) + '</small></article>' +
            '<article class="inventory-count-summary-card"><span>فروقات الكمية</span><strong>' +
                formatNumber(summary.differences) + '</strong><small>منتج يختلف عن الرصيد المسجل</small></article>';
        return summary;
    }

    function renderHome() {
        setVisiblePanel('inventoryCountHome');
        var list = $('inventorySessionList');
        $('inventoryOpenSessions').hidden = sessions.length === 0;
        $('inventoryStartButton').hidden = sessions.length > 0;
        $('inventoryCountSetup').hidden = sessions.length > 0;
        list.replaceChildren();
        if (!sessions.length) return;

        var wrapper = document.createElement('div');
        wrapper.className = 'inventory-count-session-list';
        sessions.forEach(function (savedSession) {
            var progress = helpers.finiteNumber(savedSession.completedCount) || 0;
            var total = helpers.finiteNumber(savedSession.totalProducts) || 0;
            var statusLabel = {
                initializing: 'لم يكتمل تجهيزها',
                active: 'قيد العد',
                review: 'بانتظار المراجعة',
                applying: 'بانتظار استكمال الاعتماد',
                needs_review: 'تحتاج إعادة عدّ منتج'
            }[savedSession.status] || 'جلسة محفوظة';
            var canAbandon = ['initializing', 'active', 'review'].includes(savedSession.status);
            var card = document.createElement('article');
            card.className = 'inventory-count-session-card';
            card.innerHTML =
                '<div class="inventory-count-session-info"><strong>' + escapeHtml(statusLabel) + '</strong>' +
                '<small>' + escapeHtml(formatDate(savedSession.createdAt)) + ' · ' +
                formatNumber(progress) + ' من ' + formatNumber(total) + ' منتجًا مكتملًا</small></div>' +
                '<div class="inventory-count-session-actions">' +
                '<button type="button" data-resume-session="' + escapeHtml(savedSession.id) + '">' +
                escapeHtml(savedSession.status === 'applying' ? 'استكمال الاعتماد' : savedSession.status === 'review' ? 'مراجعة النتائج' : 'استكمال الجرد') +
                '</button>' +
                (canAbandon ? '<button type="button" data-abandon-session="' + escapeHtml(savedSession.id) + '">إلغاء الجلسة</button>' : '') +
                '</div>';
            wrapper.appendChild(card);
        });
        list.appendChild(wrapper);
    }

    function stockScopeLabel(scope) {
        if (scope === 'zero') return 'صفرية المخزون فقط';
        if (scope === 'all') return 'جميع المنتجات';
        if (scope === 'available') return 'المتوفرة فقط';
        return 'نطاق سابق';
    }

    function renderCountProgress(summary) {
        var processed = summary.countedProducts + summary.excludedProducts;
        var total = summary.totalProducts;
        var percent = total ? Math.min(100, Math.round(processed / total * 100)) : 0;
        $('inventoryProgressText').textContent = formatNumber(processed) + ' من ' + formatNumber(total) + ' منتجًا تمت مراجعته';
        $('inventoryProgressPercent').textContent = percent + '%';
        $('inventoryProgressBar').style.width = percent + '%';
    }

    function rackKey(entry) {
        var rackNumber = appHelpers.normalizeRackNumber(entry.location);
        return rackNumber === null ? 'unassigned' : 'rack:' + rackNumber;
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

    function inputIdForEntry(entry) {
        return 'inventoryRackActualQuantity-' + Number(entry.sequence);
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
            } else {
                conflictMessage = '<div class="inventory-count-conflict">تغيّر رصيد المنتج أثناء الجرد. أعد عدّه قبل الاعتماد.</div>';
            }
        }

        var actionMarkup = '';
        if (entry.status === 'conflict' && entry.conflictReason === 'deleted') {
            actionMarkup = '<button class="primary-button" type="button" data-count-action="exclude-deleted" data-entry-id="' + escapeHtml(entry.id) + '">استبعاد المنتج المحذوف</button>';
        } else if (entry.status === 'conflict' && entry.conflictReason === 'invalid-stock') {
            actionMarkup = '<button class="secondary-button" type="button" data-count-action="refresh-conflict" data-entry-id="' + escapeHtml(entry.id) + '">إعادة فحص الكمية</button>';
        } else if (entry.status === 'excluded') {
            actionMarkup = '<div class="inventory-count-recorded"><span>مستبعد من الجرد</span><strong>—</strong></div>';
        } else if (entry.status === 'applied') {
            actionMarkup = '<div class="inventory-count-recorded"><span>تم اعتماد الكمية</span><strong>' + escapeHtml(formatNumber(entry.countedQuantity)) + ' قطعة</strong></div>';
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
            '<div class="inventory-count-rack-quantity"><small>الكمية المسجلة</small><strong>' + escapeHtml(formatNumber(entry.expectedQuantity)) + '</strong></div></div>' +
            conflictMessage + actionMarkup + '</div>';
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
        var rackTitle = currentGroup.rackNumber === null
            ? 'بلا رقم رف'
            : 'الرف ' + formatNumber(currentGroup.rackNumber);
        var pendingCount = currentGroup.entries.filter(function (entry) { return !isComplete(entry); }).length;
        $('inventoryCountProduct').innerHTML =
            '<div class="inventory-count-rack-heading"><div><small>جرد حسب الرف · الترتيب تصاعدي</small><h2>' +
            escapeHtml(rackTitle) + '</h2></div><span>' + formatNumber(currentGroup.entries.length) + ' منتجات</span></div>' +
            (currentGroup.rackNumber === null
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
        session.currentIndex = index;
        editingEntryId = editingEntryId === entry.id ? editingEntryId : '';
        var isDeletedConflict = entry.status === 'conflict' && entry.conflictReason === 'deleted';
        var isInvalidConflict = entry.status === 'conflict' && entry.conflictReason === 'invalid-stock';
        var isRecorded = entry.status === 'counted' || entry.status === 'applied';
        var productCount = entry.status === 'excluded'
            ? '<div class="inventory-count-conflict">تم استبعاد هذا المنتج المحذوف من النظام من الجرد.</div>'
            : '';
        var conflictMessage = '';
        if (isDeletedConflict) {
            conflictMessage = '<div class="inventory-count-conflict">حُذف المنتج من المخزون بعد بدء الجرد. لن يُعتمد الجرد حتى تستبعده صراحةً.</div>';
        } else if (isInvalidConflict) {
            conflictMessage = '<div class="inventory-count-conflict">تعذرت قراءة كمية صالحة لهذا المنتج. أصلح الكمية في التطبيق ثم أعد فحص المنتج.</div>';
        } else if (entry.status === 'conflict') {
            conflictMessage = '<div class="inventory-count-conflict">تغيّرت الكمية المسجلة أثناء الجرد. أُحدّث الرصيد المتوقع إلى ' +
                formatNumber(entry.expectedQuantity) + '؛ أعد عدّ المنتج قبل الاعتماد.</div>';
        }

        var rackLocationLabel = appHelpers.formatRackLocation(entry.location);
        var legacyLocationMarkup = entry.legacyLocation
            ? '<small class="inventory-count-legacy-location">موقع قديم: ' + escapeHtml(entry.legacyLocation) + '</small>'
            : '';
        var actionMarkup = '';
        if (isDeletedConflict) {
            actionMarkup = '<button class="primary-button" type="button" data-count-action="exclude-deleted">استبعاد المنتج المحذوف</button>';
        } else if (isInvalidConflict) {
            actionMarkup = '<button class="secondary-button" type="button" data-count-action="refresh-conflict">إعادة فحص الكمية</button>';
        } else if (entry.status === 'excluded') {
            actionMarkup = '<div class="inventory-count-recorded"><span>المنتج مستبعد من الجرد</span><strong>—</strong></div>';
        } else if (entry.status === 'applied') {
            actionMarkup = '<div class="inventory-count-recorded"><span>تم اعتماد الكمية وتحديث المخزون</span><strong>' +
                escapeHtml(formatNumber(entry.countedQuantity)) + ' قطعة</strong></div>';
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
            (entry.status === 'pending' || entry.status === 'conflict'
                ? '<button type="button" data-count-action="skip">تخطي مؤقتًا <i class="fas fa-arrow-left" aria-hidden="true"></i></button>'
                : '<button type="button" data-count-action="next">التالي <i class="fas fa-arrow-left" aria-hidden="true"></i></button>') +
            '</div>';
        $('inventoryCountProduct').innerHTML =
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
            '<div class="inventory-count-expected-quantity"><span>الكمية المسجلة حاليًا</span><strong>' +
            escapeHtml(formatNumber(entry.expectedQuantity)) + '</strong><span>قطعة</span></div></div></div>' +
            conflictMessage + productCount + actionMarkup + navigation;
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
            formatNumber(summary.countedPieces) + '.';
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
                        ? '<span class="inventory-count-difference-applied">تم الاعتماد</span>'
                        : '<button type="button" data-review-entry="' + escapeHtml(entry.id) + '">مراجعة</button>') +
                    '</div>';
            }).join('')
            : '<div class="inventory-count-no-differences"><i class="fas fa-circle-check" aria-hidden="true"></i> لا توجد فروقات في الكميات.</div>';
        $('inventoryApplyButton').innerHTML = awaitingApply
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
            'اكتمل الجرد واعتمدت الكميات. تمت مراجعة ' + formatNumber(summary.countedProducts) +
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
        if (session.status === 'applied') {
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
        var snapshot = await getActiveInventorySessions();
        if (generation !== authGeneration || !activeUser) return;
        sessions = snapshot.docs.map(function (document) {
            return Object.assign({}, document.data() || {}, { id: document.id });
        }).sort(function (first, second) {
            return (Number(second.updatedAt) || Number(second.createdAt) || 0) -
                (Number(first.updatedAt) || Number(first.createdAt) || 0);
        });
        renderHome();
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
            loadedSession.sortMode = loadedSession.sortMode === 'rack' ? 'rack' : 'name';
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
                    legacyLocation: legacyLocation === null || legacyLocation === undefined ? '' : String(legacyLocation).trim()
                });
            });
            session = loadedSession;
            entries = loadedEntries;
            editingEntryId = '';
            if (session.status === 'initializing') {
                renderCurrentSession();
                return;
            }
            if (entries.length !== Number(session.totalProducts)) {
                var applicationStarted = session.status === 'applying';
                session = null;
                entries = [];
                renderHome();
                showError(applicationStarted
                    ? 'عدد سجلات المنتجات المحفوظة لا يطابق الجلسة بعد بدء الاعتماد. أوقفنا المتابعة لمنع تعديل غير مكتمل؛ لا تغيّر المخزون يدويًا قبل مراجعة السجلات.'
                    : 'عدد سجلات المنتجات المحفوظة لا يطابق الجلسة. أوقفنا المتابعة لمنع اعتماد جرد ناقص؛ ألغِ الجلسة إذا لم يبدأ اعتمادها.');
                return;
            }
            if (session.status === 'active' && !hasIncompleteEntries(entries)) {
                session.status = 'review';
                session.updatedAt = Date.now();
                await writeCollection('inventoryCountSessions').doc(session.id).update({
                    status: 'review',
                    updatedAt: session.updatedAt
                });
            }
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
        var sortMode = selectedSortMode;
        var stockScope = selectedStockScope;
        clearFeedback();
        $('inventoryStartButton').disabled = true;
        $('inventoryCountSetup').querySelectorAll('button').forEach(function (button) { button.disabled = true; });
        try {
            var existing = await getActiveInventorySessions();
            if (existing.docs.length) {
                sessions = existing.docs.map(function (document) {
                    return Object.assign({}, document.data() || {}, { id: document.id });
                }).sort(function (first, second) {
                    return (Number(second.updatedAt) || Number(second.createdAt) || 0) -
                        (Number(first.updatedAt) || Number(first.createdAt) || 0);
                });
                renderHome();
                showMessage('توجد جلسة جرد محفوظة. استكملها أو ألغها قبل بدء جلسة جديدة.', 'warning');
                return;
            }

            var productSnapshot = await readFromCurrentAccount(currentUserCollection('items'));
            var currencySnapshot = await readFromCurrentAccount(currentUserCollection('currencySettings').doc('settings'));
            var products = productSnapshot.docs.map(function (document) {
                var data = document.data() || {};
                var quantity = helpers.normalizeQuantity(data.quantity);
                if (quantity === null) {
                    throw new Error('الكمية المسجلة للمنتج «' + (data.name || document.id) + '» غير صالحة. أصلحها في التطبيق قبل بدء الجرد.');
                }
                var rackNumber = appHelpers.normalizeRackNumber(data.location);
                var oldLocation = data.location === null || data.location === undefined ? '' : String(data.location).trim();
                return {
                    id: document.id,
                    name: String(data.name || '').trim() || 'منتج بدون اسم',
                    categoryName: String(data.categoryName || '').trim(),
                    location: rackNumber,
                    legacyLocation: rackNumber === null ? oldLocation : '',
                    expectedQuantity: quantity,
                    purchasePrice: helpers.normalizePurchasePrice(data.purchasePrice)
                };
            });
            products = helpers.filterProductsByStockScope(products, stockScope);
            products = helpers.sortProducts(products, sortMode);
            if (!products.length) {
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
            var now = Date.now();
            var sessionRef = currentUserCollection('inventoryCountSessions').doc();
            var sessionData = {
                schemaVersion: 1,
                status: 'initializing',
                totalProducts: products.length,
                completedCount: 0,
                currentIndex: 0,
                applyProgress: 0,
                sortMode: sortMode,
                stockScope: stockScope,
                exchangeRate: exchangeRate,
                secondaryCurrencyEnabled: secondaryCurrencyEnabled,
                secondaryCurrencyName: String(currencyData.secondaryCurrencyName || currencyData.secondaryCurrencySymbol || 'ل.س').trim() || 'ل.س',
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
                        categoryName: product.categoryName,
                        location: product.location,
                        legacyLocation: product.legacyLocation,
                        expectedQuantity: product.expectedQuantity,
                        countedQuantity: null,
                        purchasePrice: product.purchasePrice,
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
                    countedQuantity: null,
                    status: 'pending',
                    sequence: index
                });
            });
            sessions = [];
            renderCurrentSession();
            showMessage('بدأ الجرد. الرصيد المعروض لقطة عند بدء الجلسة؛ يفضّل إيقاف حركات المخزون حتى الاعتماد.', 'warning');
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
        }
    }

    async function abandonSession(sessionId) {
        var savedSession = sessions.find(function (candidate) { return candidate.id === sessionId; });
        if (!savedSession || !['initializing', 'active', 'review'].includes(savedSession.status) || isBusy) return;
        if (!window.confirm('إلغاء هذه الجلسة؟ لن تتغير كميات المخزون، لكن ستبقى الجلسة محفوظة كسجل ملغى.')) return;
        isBusy = true;
        clearFeedback();
        try {
            await writeCollection('inventoryCountSessions').doc(sessionId).update({
                status: 'abandoned',
                abandonedAt: Date.now(),
                updatedAt: Date.now()
            });
            sessions = sessions.filter(function (candidate) { return candidate.id !== sessionId; });
            if (session && session.id === sessionId) {
                session = null;
                entries = [];
            }
            renderHome();
            showMessage('أُلغيت جلسة الجرد دون تغيير المخزون.', 'success');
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
        var normalizedQuantity = helpers.normalizeQuantity(quantity);
        if (normalizedQuantity === null) {
            showError('أدخل كمية صحيحة لا تقل عن صفر.');
            return;
        }
        isBusy = true;
        clearFeedback();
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
            entries = nextEntries;
            session.status = nextStatus;
            session.completedCount = countableProducts(entries);
            session.currentIndex = nextIndex === -1 ? entry.sequence : nextIndex;
            editingEntryId = '';
            if (nextStatus === 'review') renderReview();
            else renderCountWork();
        } catch (error) {
            console.error('Unable to save inventory count:', error);
            showError(error && error.message ? error.message : 'تعذر حفظ نتيجة العد. لم تُعتمد هذه الكمية.');
        } finally {
            isBusy = false;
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
                return Promise.all([
                    transaction.get(sessionReference(session.id)),
                    transaction.get(entriesReference(session.id).doc(entry.id))
                ]).then(function (snapshots) {
                    if (!snapshots[0].exists || !snapshots[1].exists) throw new Error('جلسة الجرد أو المنتج غير موجود.');
                    var currentEntry = snapshots[1].data() || {};
                    if (currentEntry.status !== 'conflict' || currentEntry.conflictReason !== 'deleted') {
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
            showMessage('تم تحديث الرصيد المتوقع. أعد عدّ المنتج الآن.', 'warning');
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
        var summary = helpers.summarizeEntries(entries);
        var pendingChanges = entries.filter(function (entry) {
            return entry.status === 'counted' &&
                helpers.normalizeQuantity(entry.countedQuantity) !== helpers.normalizeQuantity(entry.expectedQuantity);
        }).length;
        $('inventoryApplyDialogDescription').textContent =
            'سيتم تحديث كمية ' + formatNumber(pendingChanges) + ' منتج مختلف، والتحقق من بقية المنتجات. ' +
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
                    var appliedCount = entries.filter(function (entry) { return entry.status === 'applied'; }).length;
                    showMessage(
                        appliedCount
                            ? 'تم اعتماد ' + formatNumber(appliedCount) + ' منتجًا قبل اكتشاف تعارض. أعد عدّ المنتج المحدد ثم استكمل الاعتماد.'
                            : 'تغير رصيد منتج أثناء الجرد. أعد عدّه قبل اعتماد النتائج.',
                        'warning'
                    );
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
        await refreshSessions(generation);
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
        $('inventoryCountSetup').addEventListener('click', function (event) {
            var sortButton = event.target.closest('[data-inventory-sort]');
            var scopeButton = event.target.closest('[data-inventory-scope]');
            if (sortButton) {
                selectedSortMode = sortButton.dataset.inventorySort;
                $('inventoryCountSetup').querySelectorAll('[data-inventory-sort]').forEach(function (button) {
                    var selected = button === sortButton;
                    button.classList.toggle('is-selected', selected);
                    button.setAttribute('aria-pressed', String(selected));
                });
            }
            if (scopeButton) {
                selectedStockScope = scopeButton.dataset.inventoryScope;
                $('inventoryCountSetup').querySelectorAll('[data-inventory-scope]').forEach(function (button) {
                    var selected = button === scopeButton;
                    button.classList.toggle('is-selected', selected);
                    button.setAttribute('aria-pressed', String(selected));
                });
            }
        });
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
                    } else {
                        showMessage('هذا آخر منتج غير مكتمل. أكمل عدّه أو عُد إلى منتج مؤجل.', 'warning');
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
