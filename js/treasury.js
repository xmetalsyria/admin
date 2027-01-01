/* Treasury (الخزينة).
 *
 * A payment method is a real account: money sits in it. Sales put money in,
 * settlements put money in later, withdrawals take money out, and transfers move
 * money between two accounts of the same currency. This screen shows the live
 * balance of every account and records the two manual movements.
 *
 * Balances are never stored as a number that can drift: they are recomputed from
 * the records (sales receipts + settlement movements - withdrawals + transfers),
 * exactly the way the payment-methods screen already counts receipts.
 */
(function (global) {
    'use strict';

    // Treasury movements live in the existing customerMovements ledger on purpose:
    // Firestore rules only allow writes to a fixed list of collections, and this
    // one is already a money ledger the app reads, syncs and backs up. Each entry
    // is marked with recordType so the customer code ignores it.
    var MOVEMENTS = 'customerMovements';
    var CURRENCIES = ['primary', 'secondary'];

    var state = {
        ready: false,
        movements: [],
        loading: false,
        formOpen: false,
        type: 'withdrawal',
        unsubscribe: null
    };

    function ctx() {
        return global.xmetalContext || null;
    }

    function database() {
        var context = ctx();
        if (!context) throw new Error('لم يكتمل تحميل التطبيق بعد.');
        return context.database();
    }

    function uid() {
        var context = ctx();
        return context && context.uid ? context.uid() : '';
    }

    function collection(name) {
        var id = uid();
        if (!id) throw new Error('سجّل الدخول أو افتح التطبيق أولًا.');
        return database().collection('users').doc(id).collection(name);
    }

    function el(id) {
        return document.getElementById(id);
    }

    function num(value) {
        var parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : 0;
    }

    function round2(value) {
        return Math.round((num(value) + Number.EPSILON) * 1e10) / 1e10;
    }

    function escapeHtml(value) {
        return String(value === null || value === undefined ? '' : value)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function notify(message) {
        var toast = el('toast');
        if (!toast) return;
        toast.textContent = message;
        toast.classList.add('is-visible');
        window.clearTimeout(notify.timer);
        notify.timer = window.setTimeout(function () { toast.classList.remove('is-visible'); }, 2600);
    }

    function newId(prefix) {
        return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    }

    function currencySettings() {
        var context = ctx();
        var settings = context && context.currency ? context.currency() || {} : {};
        var rate = Number(settings.exchangeRate);
        return {
            enabled: Boolean(settings.secondaryCurrencyEnabled) && rate > 0,
            rate: rate > 0 ? rate : 0,
            name: settings.secondaryCurrencyName || 'ل.س',
            mode: ['primary', 'secondary', 'both'].indexOf(settings.defaultPriceDisplayCurrency) !== -1
                ? settings.defaultPriceDisplayCurrency : 'primary'
        };
    }

    function unit(currency) {
        return currency === 'secondary' ? currencySettings().name : '$';
    }

    // Amounts are shown in the currency the money actually sits in, never converted.
    function amountText(currency, value) {
        var amount = round2(value);
        var text = currency === 'secondary'
            ? new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(Math.round(amount))
            : new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.round(amount * 100) / 100);
        return text + ' ' + unit(currency);
    }

    function stamp(timestamp) {
        var value = num(timestamp);
        if (!value) return '';
        try {
            return new Intl.DateTimeFormat('ar-SY-u-nu-latn', {
                day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
                hour12: true, timeZone: 'Asia/Damascus'
            }).format(new Date(value));
        } catch (error) {
            return new Date(value).toLocaleString();
        }
    }

    // ------------------------------------------------------------ model

    function methods() {
        if (global.XMetalCustomers && typeof global.XMetalCustomers.methods === 'function') {
            return global.XMetalCustomers.methods() || [];
        }
        return [];
    }

    function methodById(id) {
        return methods().filter(function (method) { return method.id === id; })[0] || null;
    }

    function methodCurrencyOf(method) {
        if (global.XMetalCustomers && typeof global.XMetalCustomers.methodCurrencyOf === 'function') {
            return global.XMetalCustomers.methodCurrencyOf(method);
        }
        return method && method.currency === 'secondary' ? 'secondary' : 'primary';
    }

    function receipts(methodId) {
        if (global.XMetalCustomers && typeof global.XMetalCustomers.methodReceipts === 'function') {
            return global.XMetalCustomers.methodReceipts(methodId) || { primary: 0, secondary: 0 };
        }
        return { primary: 0, secondary: 0 };
    }

    function emptyBuckets() {
        var buckets = {};
        methods().forEach(function (method) { buckets[method.id] = { primary: 0, secondary: 0 }; });
        return buckets;
    }

    // Receipts per account plus the manual movements, recomputed every render.
    function balances() {
        var buckets = emptyBuckets();
        methods().forEach(function (method) {
            var received = receipts(method.id);
            buckets[method.id] = { primary: num(received.primary), secondary: num(received.secondary) };
        });
        state.movements.forEach(function (movement) {
            var currency = movement.currency === 'secondary' ? 'secondary' : 'primary';
            var amount = Math.abs(num(movement.amount));
            if (!amount) return;
            if (movement.type === 'withdrawal') {
                if (buckets[movement.fromMethodId]) buckets[movement.fromMethodId][currency] -= amount;
            } else if (movement.type === 'transfer') {
                if (buckets[movement.fromMethodId]) buckets[movement.fromMethodId][currency] -= amount;
                if (buckets[movement.toMethodId]) buckets[movement.toMethodId][currency] += amount;
            }
        });
        return buckets;
    }

    function totalsByCurrency(buckets) {
        var totals = { primary: 0, secondary: 0 };
        methods().forEach(function (method) {
            var bucket = buckets[method.id];
            if (!bucket) return;
            CURRENCIES.forEach(function (currency) { totals[currency] = round2(totals[currency] + bucket[currency]); });
        });
        return totals;
    }

    function accountBalance(methodId, currency) {
        var bucket = balances()[methodId];
        return bucket ? round2(bucket[currency]) : 0;
    }

    // ------------------------------------------------------------ render

    function renderTotals(buckets) {
        var host = el('xmTreasuryTotals');
        if (!host) return;
        var totals = totalsByCurrency(buckets);
        var cards = CURRENCIES.filter(function (currency) {
            return currency === 'primary' || currencySettings().enabled || Math.abs(totals[currency]) > 0.004;
        }).map(function (currency) {
            return '<div class="xm-treasury-total">' +
                '<span>' + (currency === 'secondary' ? 'رصيد ' + escapeHtml(currencySettings().name) : 'رصيد الدولار') + '</span>' +
                '<strong>' + escapeHtml(amountText(currency, totals[currency])) + '</strong>' +
                '</div>';
        }).join('');
        host.innerHTML = cards;
    }

    function renderAccounts(buckets) {
        var host = el('xmTreasuryAccounts');
        if (!host) return;
        var list = methods();
        if (!list.length) {
            host.innerHTML = '<div class="xm-empty is-compact"><i class="fas fa-wallet" aria-hidden="true"></i>' +
                '<span>لا حسابات بعد. أضف طريقة دفع أولًا.</span></div>';
            return;
        }
        host.innerHTML = list.map(function (method) {
            var own = methodCurrencyOf(method);
            var bucket = buckets[method.id] || { primary: 0, secondary: 0 };
            var main = round2(bucket[own]);
            var other = own === 'primary' ? 'secondary' : 'primary';
            var extra = Math.abs(round2(bucket[other])) > 0.004
                ? '<span class="xm-account-extra">+ ' + escapeHtml(amountText(other, bucket[other])) + '</span>'
                : '';
            // The balance stays in the currency the money is actually in. When the app
            // is set to show prices in the other currency, the equivalent is added
            // underneath so no screen breaks the display rule.
            var settings = currencySettings();
            var displayMode = settings.enabled ? (settings.mode || 'primary') : 'primary';
            if (settings.enabled && settings.rate > 0 && displayMode !== 'primary' && own === 'primary') {
                extra += '<span class="xm-account-extra">≈ ' + escapeHtml(amountText('secondary', main * settings.rate)) + '</span>';
            } else if (settings.enabled && settings.rate > 0 && displayMode === 'primary' && own === 'secondary') {
                extra += '<span class="xm-account-extra">≈ ' + escapeHtml(amountText('primary', main / settings.rate)) + '</span>';
            }
            var negative = main < -0.004;
            return '<article class="xm-account-card">' +
                '<header><div class="xm-account-title"><strong>' + escapeHtml(method.name) + '</strong>' +
                '<span>' + escapeHtml(method.type === 'bank' ? 'بنك' : method.type === 'wallet' ? 'محفظة إلكترونية' : 'نقدي') +
                ' · ' + escapeHtml(unit(own)) + '</span></div>' +
                '<div class="xm-account-balance' + (negative ? ' is-negative' : '') + '">' +
                escapeHtml(amountText(own, main)) + extra + '</div></header>' +
                '<div class="xm-account-actions">' +
                '<button type="button" class="xm-account-action" data-xm-treasury-move="withdrawal" data-method="' + escapeHtml(method.id) + '">' +
                '<i class="fas fa-arrow-up-from-bracket" aria-hidden="true"></i> سحب</button>' +
                '<button type="button" class="xm-account-action" data-xm-treasury-move="transfer" data-method="' + escapeHtml(method.id) + '">' +
                '<i class="fas fa-right-left" aria-hidden="true"></i> تحويل</button>' +
                '</div>' +
                '</article>';
        }).join('');
    }

    function methodName(id) {
        var method = methodById(id);
        return method ? method.name : '';
    }

    // Every record that moved money in or out of a drawer, derived from the same
    // receipts list the balance uses, plus the two manual movements. The effects add
    // up to the balance shown above, so the list explains the number instead of
    // being a separate story.
    function ledgerEntries() {
        var entries = [];
        if (global.XMetalCustomers && typeof global.XMetalCustomers.receiptEntries === 'function') {
            global.XMetalCustomers.receiptEntries().forEach(function (entry) {
                var customer = entry.customerId && global.XMetalCustomers.customerNameById
                    ? global.XMetalCustomers.customerNameById(entry.customerId)
                    : '';
                entries.push({
                    manual: false,
                    kind: entry.source,
                    timestamp: num(entry.timestamp),
                    currency: entry.currency,
                    effect: num(entry.amount),
                    title: entry.title,
                    detail: [methodName(entry.methodId), customer].filter(Boolean).join(' · '),
                    note: ''
                });
            });
        }
        if (global.XMetalCustomers && typeof global.XMetalCustomers.debtEntries === 'function') {
            global.XMetalCustomers.debtEntries().forEach(function (entry) {
                var customer = entry.customerId && global.XMetalCustomers.customerNameById
                    ? global.XMetalCustomers.customerNameById(entry.customerId)
                    : '';
                entries.push({
                    manual: false,
                    kind: 'debt',
                    timestamp: num(entry.timestamp),
                    currency: entry.currency,
                    effect: 0,
                    amount: num(entry.amount),
                    title: entry.title,
                    detail: [customer, 'دين — لا يؤثر على الرصيد'].filter(Boolean).join(' · '),
                    note: ''
                });
            });
        }
        state.movements.forEach(function (movement) {
            var currency = movement.currency === 'secondary' ? 'secondary' : 'primary';
            var amount = Math.abs(num(movement.amount));
            if (!amount) return;
            if (movement.type === 'withdrawal') {
                entries.push({
                    manual: true,
                    id: movement.id,
                    kind: 'withdrawal',
                    timestamp: num(movement.timestamp),
                    currency: currency,
                    effect: -amount,
                    amount: amount,
                    title: 'سحب',
                    detail: methodName(movement.fromMethodId),
                    note: movement.note || ''
                });
            } else if (movement.type === 'transfer') {
                entries.push({
                    manual: true,
                    id: movement.id,
                    kind: 'transfer',
                    timestamp: num(movement.timestamp),
                    currency: currency,
                    effect: 0,
                    amount: amount,
                    title: 'تحويل',
                    detail: methodName(movement.fromMethodId) + ' ← ' + methodName(movement.toMethodId),
                    note: movement.note || ''
                });
            }
        });
        return entries.sort(function (left, right) { return num(right.timestamp) - num(left.timestamp); });
    }

    function entryEffectText(entry) {
        if (entry.kind === 'transfer') return amountText(entry.currency, entry.amount);
        if (entry.kind === 'debt') return amountText(entry.currency, entry.amount);
        var sign = entry.effect < 0 ? '− ' : '+ ';
        return sign + amountText(entry.currency, Math.abs(entry.effect));
    }

    function renderLogFoot(entries) {
        var foot = el('xmTreasuryLogFoot');
        if (!foot) return;
        var net = { primary: 0, secondary: 0 };
        entries.forEach(function (entry) {
            if (!net[entry.currency] && net[entry.currency] !== 0) return;
            net[entry.currency] = round2(net[entry.currency] + num(entry.effect));
        });
        var parts = CURRENCIES.filter(function (currency) {
            return currency === 'primary' || currencySettings().enabled || Math.abs(net[currency]) > 0.004;
        }).map(function (currency) {
            return amountText(currency, net[currency]);
        });
        foot.innerHTML = '<span>مجموع الحركات</span><strong>' + escapeHtml(parts.join(' · ')) + '</strong>';
    }

    function renderMovements() {
        var host = el('xmTreasuryLog');
        if (!host) return;
        var entries = ledgerEntries();
        if (!entries.length) {
            host.innerHTML = '<div class="xm-empty is-compact"><i class="fas fa-clock-rotate-left" aria-hidden="true"></i>' +
                '<span>لا حركات بعد.</span></div>';
            renderLogFoot(entries);
            return;
        }
        host.innerHTML = entries.slice(0, 60).map(function (entry) {
            var effectClass = (entry.kind === 'transfer' || entry.kind === 'debt')
                ? 'is-neutral'
                : (entry.effect < 0 ? 'is-out' : 'is-in');
            var meta = [entry.detail, entry.note].filter(Boolean).join(' · ');
            return '<article class="xm-movement-row">' +
                '<div class="xm-movement-info">' +
                '<strong>' + escapeHtml(entry.title) + '</strong>' +
                (meta ? '<span>' + escapeHtml(meta) + '</span>' : '') +
                '<span class="xm-movement-time">' + escapeHtml(stamp(entry.timestamp)) + '</span>' +
                '</div>' +
                '<div class="xm-movement-side">' +
                '<strong class="xm-movement-effect ' + effectClass + '">' + escapeHtml(entryEffectText(entry)) + '</strong>' +
                (entry.manual
                    ? '<button type="button" class="xm-method-delete xm-movement-delete" data-xm-treasury-delete="' + escapeHtml(entry.id) + '" aria-label="حذف الحركة">' +
                      '<i class="fas fa-trash" aria-hidden="true"></i></button>'
                    : '') +
                '</div>' +
                '</article>';
        }).join('');
        renderLogFoot(entries);
    }

    function renderForm() {
        var host = el('xmTreasuryFormHost');
        if (!host) return;
        var list = methods();
        if (!state.formOpen || !list.length) {
            host.innerHTML = '';
            return;
        }
        var isTransfer = state.type === 'transfer';
        var sourceId = el('xmTreasuryFrom') ? el('xmTreasuryFrom').value : '';
        var fromOptions = list.map(function (method) {
            return '<option value="' + escapeHtml(method.id) + '">' + escapeHtml(method.name) + ' · ' + escapeHtml(unit(methodCurrencyOf(method))) + '</option>';
        }).join('');
        var source = methodById(sourceId) || list[0];
        var sourceCurrency = methodCurrencyOf(source);
        var targets = list.filter(function (method) {
            return method.id !== source.id && methodCurrencyOf(method) === sourceCurrency;
        });
        var toOptions = targets.map(function (method) {
            return '<option value="' + escapeHtml(method.id) + '">' + escapeHtml(method.name) + '</option>';
        }).join('');
        host.innerHTML = '<section class="xm-method-card xm-treasury-card">' +
            '<div class="xm-method-card-head"><strong>' + (isTransfer ? 'تحويل بين حسابين' : 'سحب من حساب') + '</strong>' +
            '<span>' + escapeHtml(amountText(sourceCurrency, accountBalance(source.id, sourceCurrency)) + ' متاح') + '</span></div>' +
            '<form id="xmTreasuryForm" novalidate>' +
            '<div class="xm-method-fields">' +
            '<label class="xm-field xm-field--wide"><span>' + (isTransfer ? 'من حساب' : 'الحساب') + '</span>' +
            '<select id="xmTreasuryFrom">' + fromOptions + '</select></label>' +
            (isTransfer
                ? '<label class="xm-field xm-field--wide"><span>إلى حساب</span><select id="xmTreasuryTo">' +
                  (toOptions || '<option value="">لا يوجد حساب آخر بنفس العملة</option>') + '</select></label>'
                : '') +
            '<label class="xm-field"><span>المبلغ (' + escapeHtml(unit(sourceCurrency)) + ')</span>' +
            '<input id="xmTreasuryAmount" type="number" inputmode="decimal" min="0" step="any" placeholder="0" autocomplete="off"></label>' +
            '<label class="xm-field"><span>ملاحظة (اختياري)</span>' +
            '<input id="xmTreasuryNote" type="text" maxlength="60" autocomplete="off"></label>' +
            '</div>' +
            '<button class="xm-primary-pill xm-method-submit" type="submit">' +
            '<i class="fas ' + (isTransfer ? 'fa-right-left' : 'fa-arrow-up-from-bracket') + '" aria-hidden="true"></i> ' +
            (isTransfer ? 'تنفيذ التحويل' : 'تسجيل السحب') + '</button>' +
            '</form>' +
            '<p class="xm-error" id="xmTreasuryError" role="alert"></p>' +
            '</section>';
        bindForm();
    }

    function render() {
        var buckets = balances();
        renderTotals(buckets);
        renderAccounts(buckets);
        renderMovements();
        renderForm();
    }

    // ------------------------------------------------------------ data

    async function loadMovements(force) {
        // The screen is opened repeatedly; keep the last read for a minute instead of
        // pulling the whole movement history again on every open.
        if (!force && state.movementsLoaded && Date.now() - (state.movementsLoadedAt || 0) < 60000) return;
        state.loading = true;
        try {
            var snapshot = await collection(MOVEMENTS).limit(3000).get();
            state.movementsLoaded = true;
            state.movementsLoadedAt = Date.now();
            state.movements = snapshot.docs.map(function (doc) {
                return Object.assign({ id: doc.id }, doc.data());
            }).filter(function (movement) {
                return movement.recordType === 'accountMovement';
            });
        } catch (error) {
            console.error('Treasury movements failed to load:', error);
            state.movements = state.movements || [];
        }
        state.loading = false;
    }

    async function refresh(force) {
        if (global.XMetalCustomers && typeof global.XMetalCustomers.refreshReceipts === 'function') {
            try { await global.XMetalCustomers.refreshReceipts(); } catch (error) { /* receipts stay as they are */ }
        }
        await loadMovements(force);
        render();
    }

    async function recordActivity(actionType, entity, entityId, details) {
        var context = ctx();
        if (!context || typeof context.recordActivity !== 'function') return;
        try {
            await context.recordActivity(actionType, entity, entityId || null, details, null, null);
        } catch (error) {
            console.error('Operations log entry failed:', error);
        }
    }

    async function saveMovement(payload) {
        var id = newId(payload.type === 'transfer' ? 'tr_' : 'wd_');
        var doc = {
            recordType: 'accountMovement',
            kind: payload.type,
            type: payload.type,
            fromMethodId: payload.fromMethodId,
            amount: payload.amount,
            currency: payload.currency,
            note: payload.note || '',
            timestamp: payload.timestamp
        };
        // Firestore refuses undefined field values, so the target is only set when it exists.
        if (payload.type === 'transfer' && payload.toMethodId) doc.toMethodId = payload.toMethodId;
        await collection(MOVEMENTS).doc(id).set(doc);
        return Object.assign({ id: id }, doc);
    }

    async function submitMovement() {
        var error = el('xmTreasuryError');
        if (error) error.textContent = '';
        var fromSelect = el('xmTreasuryFrom');
        var fromId = fromSelect ? fromSelect.value : '';
        var from = methodById(fromId);
        if (!from) throw new Error('اختر الحساب أولًا.');
        var currency = methodCurrencyOf(from);
        var amount = round2(num(el('xmTreasuryAmount') ? el('xmTreasuryAmount').value : 0));
        if (!(amount > 0)) throw new Error('أدخل مبلغًا أكبر من صفر.');
        var available = accountBalance(fromId, currency);
        if (amount > available + 0.005) {
            throw new Error('المبلغ أكبر من الرصيد المتاح في هذا الحساب (' + amountText(currency, available) + ').');
        }
        var payload = {
            type: state.type,
            fromMethodId: fromId,
            amount: amount,
            currency: currency,
            note: (el('xmTreasuryNote') ? el('xmTreasuryNote').value : '').trim(),
            timestamp: Date.now()
        };
        if (state.type === 'transfer') {
            var toSelect = el('xmTreasuryTo');
            var toId = toSelect ? toSelect.value : '';
            var to = methodById(toId);
            if (!to) throw new Error('اختر الحساب الذي سيستلم المبلغ.');
            if (to.id === from.id) throw new Error('اختر حسابين مختلفين.');
            if (methodCurrencyOf(to) !== currency) throw new Error('التحويل يكون بين حسابين بنفس العملة.');
            payload.toMethodId = to.id;
        }
        var saved = await saveMovement(payload);
        state.movements.push(saved);
        var text = payload.type === 'transfer'
            ? 'تحويل ' + amountText(currency, amount) + ' من ' + from.name + ' إلى ' + methodById(payload.toMethodId).name +
              (payload.note ? ' — ' + payload.note : '')
            : 'سحب ' + amountText(currency, amount) + ' من ' + from.name + (payload.note ? ' — ' + payload.note : '');
        await recordActivity(payload.type, payload.type, saved.id, text);
        state.formOpen = false;
        render();
        scrollToTop(el('xmTreasuryModal'));
        notify(payload.type === 'transfer' ? 'تم تسجيل التحويل.' : 'تم تسجيل السحب.');
    }

    async function deleteMovement(id) {
        var movement = state.movements.filter(function (entry) { return entry.id === id; })[0];
        if (!movement) return;
        if (!window.confirm('حذف هذه الحركة؟ سيُعاد الرصيد كما كان.')) return;
        await collection(MOVEMENTS).doc(id).delete();
        state.movements = state.movements.filter(function (entry) { return entry.id !== id; });
        var currency = movement.currency === 'secondary' ? 'secondary' : 'primary';
        var from = methodById(movement.fromMethodId);
        await recordActivity('deleted', movement.type, id,
            'حذف ' + (movement.type === 'transfer' ? 'تحويل' : 'سحب') + ' ' + amountText(currency, movement.amount) +
            (from ? ' — ' + from.name : ''));
        render();
        notify('تم حذف الحركة.');
    }

    // ------------------------------------------------------------ wiring

    function openForm(type, methodId) {
        state.type = type === 'transfer' ? 'transfer' : 'withdrawal';
        state.formOpen = true;
        render();
        var fromSelect = el('xmTreasuryFrom');
        if (fromSelect && methodId) fromSelect.value = methodId;
        if (fromSelect && methodId) render();
        var amount = el('xmTreasuryAmount');
        if (amount) window.setTimeout(function () { amount.focus(); }, 80);
    }

    function bindForm() {
        var form = el('xmTreasuryForm');
        if (form) {
            form.addEventListener('submit', function (event) {
                event.preventDefault();
                var button = form.querySelector('button[type="submit"]');
                if (button) button.disabled = true;
                submitMovement().catch(function (error) {
                    var host = el('xmTreasuryError');
                    if (host) host.textContent = error && error.message ? error.message : 'تعذر تسجيل الحركة.';
                }).then(function () {
                    if (button) button.disabled = false;
                });
            });
        }
        var fromSelect = el('xmTreasuryFrom');
        if (fromSelect) {
            fromSelect.addEventListener('change', function () { renderForm(); });
        }
    }

    // The treasury opens at its top: the balances come before the history.
    function scrollToTop(modal) {
        if (!modal) return;
        modal.scrollTop = 0;
        var body = modal.querySelector('.xm-body');
        if (body) body.scrollTop = 0;
        var inner = modal.querySelector('.modal');
        if (inner) inner.scrollTop = 0;
    }

    function bind() {
        var openButton = el('xmMenuTreasury');
        if (openButton) {
            openButton.addEventListener('click', function () {
                var modal = el('xmTreasuryModal');
                if (modal) modal.hidden = false;
                scrollToTop(modal);
                refresh().catch(function (error) {
                    notify(error && error.message ? error.message : 'تعذر تحميل الخزينة.');
                });
            });
        }
        var modal = el('xmTreasuryModal');
        if (modal) {
            modal.addEventListener('click', function (event) {
                var closer = event.target.closest('[data-xm-close]');
                if (closer) {
                    modal.hidden = true;
                    return;
                }
                var move = event.target.closest('[data-xm-treasury-move]');
                if (move) {
                    openForm(move.getAttribute('data-xm-treasury-move'), move.getAttribute('data-method'));
                    return;
                }
                var remove = event.target.closest('[data-xm-treasury-delete]');
                if (remove) {
                    deleteMovement(remove.getAttribute('data-xm-treasury-delete')).catch(function (error) {
                        notify(error && error.message ? error.message : 'تعذر حذف الحركة.');
                    });
                }
            });
        }
    }

    var MARKUP = [
        '<div class="modal-backdrop xm-backdrop" id="xmTreasuryModal" hidden>',
        '  <section class="modal xm-modal xm-modal--tall" role="dialog" aria-modal="true" aria-labelledby="xmTreasuryTitle">',
        '    <button class="close-button" data-xm-close="xmTreasuryModal" type="button" aria-label="إغلاق">×</button>',
        '    <div class="xm-body">',
        '    <header class="xm-head"><div><p class="eyebrow">الأرصدة</p><h2 id="xmTreasuryTitle">الخزينة</h2></div></header>',
        '    <p class="xm-methods-hint">رصيد كل حساب محسوب من المبيعات والسدادات ناقص السحوبات ومضافًا إليها التحويلات.</p>',
        '    <div class="xm-treasury-totals" id="xmTreasuryTotals"></div>',
        '    <div class="xm-account-list" id="xmTreasuryAccounts"></div>',
        '    <div id="xmTreasuryFormHost"></div>',
        '    <div class="xm-treasury-log-head"><strong>حركات الخزينة</strong><span>كل حركة أثّرت على الرصيد</span></div>',
        '    <div class="xm-treasury-log" id="xmTreasuryLog"></div>',
        '    <div class="xm-treasury-log-foot" id="xmTreasuryLogFoot"></div>',
        '    </div>',
        '  </section>',
        '</div>'
    ].join('\n');

    function boot() {
        if (state.ready) return;
        var menu = el('toolbarMenu');
        if (!menu) return;
        var holder = document.createElement('div');
        holder.innerHTML = MARKUP;
        while (holder.firstChild) document.body.appendChild(holder.firstChild);
        if (!el('xmMenuTreasury')) {
            var button = document.createElement('button');
            button.className = 'toolbar-menu-item';
            button.id = 'xmMenuTreasury';
            button.type = 'button';
            button.innerHTML = '<i class="fas fa-vault" aria-hidden="true"></i><span>الخزينة</span>';
            var anchor = el('accountMenuButton');
            if (anchor && anchor.parentNode === menu) menu.insertBefore(button, anchor);
            else menu.appendChild(button);
        }
        bind();
        state.ready = true;
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        window.setTimeout(boot, 0);
    }
    // The app rebuilds the toolbar when the account changes.
    document.addEventListener('visibilitychange', function () {
        if (!document.hidden) boot();
    });

    global.XMetalTreasury = {
        boot: boot,
        refresh: refresh,
        open: function () {
            var modal = el('xmTreasuryModal');
            if (modal) modal.hidden = false;
            scrollToTop(modal);
            return refresh();
        },
        balances: balances
    };
})(window);
