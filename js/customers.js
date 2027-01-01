/* Customers, debts and settlements.
 *
 * Every customer carries a summary that is updated inside the same transaction as
 * each movement (sale, payment, cancellation), so the cards and the debts screen
 * never read the full ledger. The ledger itself is the audit trail behind those
 * numbers, with a running balance after every movement.
 *
 * Movement documents use deterministic ids (sale_<saleId>, cancel_<saleId>,
 * pay_<random>) which makes every write idempotent: replaying a save cannot
 * double count, and editing a sale replaces its movement instead of adding one.
 */
(function (global) {
    'use strict';

    var CUSTOMERS = 'customers';
    var MOVEMENTS = 'customerMovements';
    var TOTALS_DOC = 'customerTotals';
    var CURRENCIES = ['primary', 'secondary'];
    var CURRENCY_LABELS = { primary: '$', secondary: 'ل.س' };
    var METHODS = 'paymentMethods';
    var DEFAULT_METHOD_ID = 'cash';
    var DEFAULT_METHOD_NAME = 'نقدي';
    // A payment method carries a type and the currency it actually takes in.
    var METHOD_TYPES = [
        { id: 'cash', label: 'نقدي' },
        { id: 'bank', label: 'بنك' },
        { id: 'wallet', label: 'محفظة إلكترونية' }
    ];
    var LEDGER_LIMIT = 300;

    var state = {
        ready: false,
        customers: [],
        totals: {
            debt: { primary: 0, secondary: 0 },
            paid: { primary: 0, secondary: 0 },
            totalDebt: 0,
            totalPaid: 0,
            debtorsCount: 0,
            customersCount: 0
        },
        search: '',
        openCustomerId: '',
        ledger: [],
        ledgerLoading: false,
        paymentMethods: [],
        paymentCurrency: 'primary',
        settleRemainder: false,
        openingCurrency: 'primary',
        openingKind: 'cash',
        openingItems: [],
        moveEditId: '',
        moveEditKind: 'cash',
        moveEditItems: [],
        moveEditCurrency: 'primary',
        unsubscribers: [],
        selection: {
            invoice: { dirty: false, customerId: '', type: 'cash', paidAmount: '', methodId: '', currency: 'primary' },
            sale: { dirty: false, customerId: '', type: 'cash', paidAmount: '', methodId: '', currency: 'primary' }
        },
        pendingDeleteId: '',
        receiptMovements: [],
        receiptSales: [],
        editingMethodId: '',
        statementPages: [],
        statementCustomerId: '',
        statementNumber: 0
    };

    // ---------------------------------------------------------------- helpers

    function ctx() {
        return global.xmetalContext || null;
    }

    function database() {
        var context = ctx();
        if (!context) throw new Error('لم يكتمل تحميل التطبيق بعد.');
        return context.database();
    }

    function currentUid() {
        var context = ctx();
        return context && context.uid ? context.uid() : '';
    }

    function collection(name) {
        var uid = currentUid();
        if (!uid) throw new Error('سجّل الدخول أو افتح التطبيق أولًا.');
        return database().collection('users').doc(uid).collection(name);
    }

    function num(value) {
        var parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : 0;
    }

    // Money is kept at working precision (6 decimals) so a price entered in the
    // secondary currency survives the round trip: 5000 / 14500 must come back as
    // exactly 5000, never 4930. Display formatting does its own rounding.
    function round2(value) {
        return Math.round((num(value) + Number.EPSILON) * 1e10) / 1e10;
    }

    // Small converted values keep enough decimals to stay meaningful (10 ل.س is
    // 0.0007 $, not 0 $).
    function smallAmountText(value) {
        var amount = Math.abs(num(value));
        var digits = amount > 0 && amount < 1 ? 4 : 2;
        return new Intl.NumberFormat('en-US', { maximumFractionDigits: digits }).format(round2(value));
    }

    function numberText(value) {
        return new Intl.NumberFormat('ar-SA-u-nu-latn', {
            minimumFractionDigits: 0,
            maximumFractionDigits: 2
        }).format(round2(value));
    }

    // Every amount follows the display method chosen in the currency section:
    // primary only, secondary only, or both side by side.
    function displayCurrency() {
        var context = ctx();
        var settings = context && context.currency ? context.currency() || {} : {};
        var rate = Number(settings.exchangeRate);
        return {
            enabled: Boolean(settings.secondaryCurrencyEnabled) && rate > 0,
            rate: rate > 0 ? rate : 0,
            mode: settings.defaultPriceDisplayCurrency || 'primary',
            name: settings.secondaryCurrencyName || 'ل.س'
        };
    }

    function money(value) {
        var amount = round2(value);
        var primary = numberText(amount) + ' $';
        var settings = displayCurrency();
        if (!settings.enabled) return primary;
        var secondary = numberText(amount * settings.rate) + ' ' + settings.name;
        if (settings.mode === 'secondary') return secondary;
        if (settings.mode === 'both') return primary + ' / ' + secondary;
        return primary;
    }

    function moneyOrDash(value) {
        var amount = num(value);
        return amount ? money(amount) : '—';
    }

    function formatClock(timestamp) {
        var parts = new Intl.DateTimeFormat('en-GB', {
            hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Damascus'
        }).formatToParts(new Date(num(timestamp)));
        var hour = '', minute = '', dayPeriod = '';
        parts.forEach(function (part) {
            if (part.type === 'hour') hour = part.value;
            if (part.type === 'minute') minute = part.value;
            if (part.type === 'dayPeriod') dayPeriod = part.value;
        });
        return hour + ':' + minute + ' ' + (/pm/i.test(dayPeriod) ? 'م' : 'ص');
    }

    function amountHtml(value) {
        var amount = round2(value);
        var settings = displayCurrency();
        var primary = numberText(amount) + ' $';
        if (!settings.enabled) return escapeHtml(primary);
        var secondary = numberText(amount * settings.rate) + ' ' + settings.name;
        if (settings.mode === 'secondary') {
            return '<span class="xm-amount"><bdi>' + escapeHtml(secondary) + '</bdi></span>';
        }
        if (settings.mode === 'both') {
            return '<span class="xm-amount"><bdi>' + escapeHtml(primary) + '</bdi>' +
                '<small><bdi>' + escapeHtml(secondary) + '</bdi></small></span>';
        }
        return escapeHtml(primary);
    }

    function formatDate(timestamp) {
        var value = num(timestamp);
        if (!value) return '—';
        return formatDay(value) + ' ' + formatClock(value);
    }

    function formatDay(timestamp) {
        var value = num(timestamp);
        if (!value) return '—';
        return new Intl.DateTimeFormat('ar-SA-u-nu-latn', {
            dateStyle: 'medium',
            timeZone: 'Asia/Damascus'
        }).format(new Date(value));
    }

    function escapeHtml(value) {
        return String(value === undefined || value === null ? '' : value)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function initials(name) {
        var parts = String(name || '').trim().split(/\s+/).filter(Boolean);
        if (!parts.length) return '؟';
        if (parts.length === 1) return parts[0].slice(0, 2);
        return (parts[0][0] || '') + '\u2009' + (parts[1][0] || '');
    }

    function movementKey(saleId) {
        return String(saleId || '').replace(/^sale_/, '');
    }

    function newId(prefix) {
        var random = Math.random().toString(36).slice(2, 10);
        return prefix + Date.now().toString(36) + random;
    }

    function notify(message) {
        var context = ctx();
        if (context && context.notify) context.notify(message);
        else console.log(message);
    }

    function currencySnapshot() {
        var context = ctx();
        var settings = context && context.currency ? context.currency() || {} : {};
        var enabled = Boolean(settings.secondaryCurrencyEnabled) &&
            Number(settings.exchangeRate) > 0;
        return {
            enabled: enabled,
            exchangeRate: enabled ? Number(settings.exchangeRate) : null,
            secondaryName: enabled ? (settings.secondaryCurrencyName || 'ل.س') : ''
        };
    }

    // Every customer keeps an independent set of numbers per currency: purchases,
    // settled amount and outstanding balance. Old records that only carry the flat
    // primary-currency fields are read as primary-currency buckets, so existing
    // debts stay valid without a migration.
    function emptyBucket() {
        return { purchases: 0, paid: 0, balance: 0 };
    }

    function normalizeBucket(row) {
        var data = row && typeof row === 'object' ? row : {};
        return {
            purchases: round2(data.purchases),
            paid: round2(data.paid),
            balance: round2(data.balance)
        };
    }

    function normalizeSummary(summary) {
        var data = summary && typeof summary === 'object' ? summary : {};
        var stored = data.byCurrency && typeof data.byCurrency === 'object' ? data.byCurrency : null;
        var byCurrency = {};
        CURRENCIES.forEach(function (code) {
            if (stored && stored[code]) byCurrency[code] = normalizeBucket(stored[code]);
            else if (code === 'primary') {
                byCurrency.primary = {
                    purchases: round2(data.totalPurchases),
                    paid: round2(data.totalPaid),
                    balance: round2(data.balance)
                };
            } else byCurrency.secondary = emptyBucket();
        });
        return {
            byCurrency: byCurrency,
            // flat primary-currency mirrors, kept for older screens and records
            totalPurchases: byCurrency.primary.purchases,
            totalPaid: byCurrency.primary.paid,
            balance: byCurrency.primary.balance,
            oldestDebtAt: num(data.oldestDebtAt),
            lastMovementAt: num(data.lastMovementAt),
            movementsCount: Math.max(0, Math.floor(num(data.movementsCount))),
            nextSeq: Math.max(0, Math.floor(num(data.nextSeq)))
        };
    }

    // Currencies that have any activity for this customer.
    function activeCurrencies(summary) {
        return CURRENCIES.filter(function (code) {
            var row = summary.byCurrency[code] || emptyBucket();
            return Math.abs(row.purchases) > 0.004 || Math.abs(row.paid) > 0.004 || Math.abs(row.balance) > 0.004;
        });
    }

    function currencyLinesHtml(summary, field, extraClass) {
        var codes = activeCurrencies(summary);
        if (!codes.length) codes = ['primary'];
        return codes.map(function (code, index) {
            var value = summary.byCurrency[code][field];
            var cls = (extraClass ? extraClass : '') + (index > 0 ? ' is-secondary-line' : '');
            return '<span class="' + cls.trim() + '">' + escapeHtml(amountIn(code, value)) + '</span>';
        }).join('');
    }

    function summaryDebt(summary) {
        return round2(normalizeBucket(summary.byCurrency.primary).balance + normalizeBucket(summary.byCurrency.secondary).balance * 0);
    }

    function hasAnyDebt(summary) {
        return normalizeSummary(summary).byCurrency.primary.balance > 0.004 ||
            normalizeSummary(summary).byCurrency.secondary.balance > 0.004;
    }

    function normalizeTotals(totals) {
        var data = totals && typeof totals === 'object' ? totals : {};
        var storedDebt = data.debt && typeof data.debt === 'object' ? data.debt : null;
        var storedPaid = data.paid && typeof data.paid === 'object' ? data.paid : null;
        return {
            debt: {
                primary: round2(storedDebt ? storedDebt.primary : data.totalDebt),
                secondary: round2(storedDebt ? storedDebt.secondary : 0)
            },
            paid: {
                primary: round2(storedPaid ? storedPaid.primary : data.totalPaid),
                secondary: round2(storedPaid ? storedPaid.secondary : 0)
            },
            // flat mirrors of the primary currency
            totalDebt: round2(storedDebt ? storedDebt.primary : data.totalDebt),
            totalPaid: round2(storedPaid ? storedPaid.primary : data.totalPaid),
            debtorsCount: Math.max(0, Math.floor(num(data.debtorsCount))),
            customersCount: Math.max(0, Math.floor(num(data.customersCount)))
        };
    }

    function customerName(id) {
        var match = state.customers.find(function (customer) { return customer.id === id; });
        return match ? match.name : '';
    }

    // ------------------------------------------------------- payment methods

    var migratingMethods = false;

    function methodTypeId(method) {
        var type = method && method.type;
        return METHOD_TYPES.some(function (entry) { return entry.id === type; }) ? type : 'cash';
    }

    function methodTypeLabel(method) {
        var type = methodTypeId(method);
        var match = METHOD_TYPES.filter(function (entry) { return entry.id === type; })[0];
        return match ? match.label : 'نقدي';
    }

    // Every method takes exactly one currency. Methods created before this rule
    // (currency 'both' or missing) are migrated to the primary currency once.
    function methodCurrency(method) {
        if (!method) return 'primary';
        return method.currency === 'secondary' ? 'secondary' : 'primary';
    }

    function methodCurrencyLabel(method) {
        var code = methodCurrency(method);
        return code === 'both' ? 'العملتان' : currencyUnit(code);
    }

    function methodAcceptsCurrency(method, currency) {
        var scope = methodCurrency(method);
        return scope === 'both' || scope === currency;
    }

    function paymentMethodName(id) {
        var match = state.paymentMethods.find(function (entry) { return entry.id === id; });
        if (match) return match.name;
        return id ? '' : DEFAULT_METHOD_NAME;
    }

    // There is no default method any more; the oldest method is only what the
    // pickers preselect when the user has not chosen one.
    function defaultPaymentMethodId() {
        var ordered = state.paymentMethods.slice().sort(function (a, b) {
            return (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0);
        });
        var first = ordered[0];
        return first ? first.id : DEFAULT_METHOD_ID;
    }

    // Old methods carried 'both' (or no currency). Give each of them one currency
    // so no method can ever take two currencies again.
    async function migrateMethodCurrencies() {
        if (migratingMethods) return;
        migratingMethods = true;
        try {
            var legacy = state.paymentMethods.filter(function (method) {
                return method.currency !== 'primary' && method.currency !== 'secondary';
            });
            for (var index = 0; index < legacy.length; index += 1) {
                var method = legacy[index];
                await collection(METHODS).doc(method.id).set({
                    currency: method.currency === 'secondary' ? 'secondary' : 'primary',
                    isDefault: false,
                    migratedAt: Date.now()
                }, { merge: true });
            }
        } catch (error) {
            console.error('Unable to migrate payment method currencies:', error);
        } finally {
            migratingMethods = false;
        }
    }

    async function addPaymentMethod(name, type, currency) {
        var value = String(name || '').trim();
        if (!value) throw new Error('أدخل اسم طريقة الدفع.');
        var duplicate = state.paymentMethods.some(function (entry) {
            return String(entry.name || '').trim() === value;
        });
        if (duplicate) throw new Error('هذه الطريقة موجودة مسبقًا.');
        var typeId = METHOD_TYPES.some(function (entry) { return entry.id === type; }) ? type : 'cash';
        var currencyId = currency === 'secondary' ? 'secondary' : 'primary';
        await collection(METHODS).doc(newId('pm_')).set({
            name: value,
            type: typeId,
            currency: currencyId,
            createdAt: Date.now()
        });
        return value;
    }

    async function updatePaymentMethod(id, name, type, currency) {
        var method = state.paymentMethods.find(function (entry) { return entry.id === id; });
        if (!method) throw new Error('طريقة الدفع غير موجودة.');
        var value = String(name || '').trim();
        if (!value) throw new Error('أدخل اسم طريقة الدفع.');
        var duplicate = state.paymentMethods.some(function (entry) {
            return entry.id !== id && String(entry.name || '').trim() === value;
        });
        if (duplicate) throw new Error('هذه الطريقة موجودة مسبقًا.');
        var typeId = METHOD_TYPES.some(function (entry) { return entry.id === type; }) ? type : methodTypeId(method);
        var patch = { name: value, type: typeId, currency: currency === 'secondary' ? 'secondary' : 'primary', updatedAt: Date.now() };
        await collection(METHODS).doc(id).set(patch, { merge: true });
        return value;
    }

    async function deletePaymentMethod(id) {
        var method = state.paymentMethods.find(function (entry) { return entry.id === id; });
        if (!method) return;
        var usedMovement = await collection(MOVEMENTS).where('methodId', '==', id).limit(1).get();
        if (!usedMovement.empty) throw new Error('هذه الطريقة مستخدمة في عمليات سابقة، لا يمكن حذفها.');
        var usedSale = await collection('sales').where('paymentMethodId', '==', id).limit(1).get();
        if (!usedSale.empty) throw new Error('هذه الطريقة مستخدمة في عمليات سابقة، لا يمكن حذفها.');
        await collection(METHODS).doc(id).delete();
    }

    // How much each method has actually taken in, per currency, summed from the
    // movements themselves (cash sales, partial payments and settlements).
    function movementReceived(movement, bucket) {
        var kind = movement.kind || 'sale';
        var currency = movement.currency === 'secondary' ? 'secondary' : 'primary';
        if (kind === 'sale') {
            if (movement.paymentType === 'cash') {
                bucket[currency] += num(movement.totalDelta);
            } else if (movement.paymentType === 'partial') {
                var paidCurrency = movement.paidCurrency === 'secondary' ? 'secondary' : currency;
                bucket[paidCurrency] += num(movement.paidDelta);
            }
        } else if (kind === 'payment') {
            var received = movement.receivedCurrency === 'secondary' ? 'secondary' : (movement.receivedCurrency === 'primary' ? 'primary' : currency);
            bucket[received] += Math.abs(num(movement.receivedAmount) || num(movement.paidDelta));
        } else if (kind === 'cancel') {
            if (movement.paymentType === 'cash') {
                bucket[currency] -= Math.abs(num(movement.totalDelta));
            } else if (movement.paymentType === 'partial') {
                var cancelCurrency = movement.paidCurrency === 'secondary' ? 'secondary' : currency;
                bucket[cancelCurrency] -= Math.abs(num(movement.paidDelta));
            }
        }
    }

    function saleRate(sale) {
        return num(sale.exchangeRateAtSale) || displayCurrency().rate || 0;
    }

    // What a sale actually put in a drawer, in the currency the money sits in.
    // paidAmount is stored in the currency of the sale itself; totalAmount is always
    // stored in the primary currency, so it only becomes a secondary amount after the
    // rate that was in force at the sale is applied.
    function saleReceivedAmount(sale, currency) {
        var saleCurrency = sale.saleCurrency === 'secondary' ? 'secondary' : 'primary';
        var rate = saleRate(sale);
        var paid = num(sale.paidAmount);
        if (paid > 0) {
            if (currency === saleCurrency) return roundAmount(currency, paid);
            if (!rate) return 0;
            return currency === 'secondary'
                ? roundAmount('secondary', paid * rate)
                : roundAmount('primary', paid / rate);
        }
        if (currency === 'secondary') return rate ? roundAmount('secondary', num(sale.totalAmount) * rate) : 0;
        return roundAmount('primary', num(sale.totalAmount));
    }

    function receiptEntryTitle(movement) {
        var kind = movement.kind || 'sale';
        if (kind === 'payment') return 'تسديد دين';
        if (kind === 'cancel') return 'إلغاء بيع';
        var items = Array.isArray(movement.items) ? movement.items : [];
        var first = items[0] && items[0].name ? String(items[0].name) : '';
        if (!first) return 'بيع';
        return items.length > 1
            ? 'بيع: ' + first + ' و' + (items.length - 1) + ' أصناف'
            : 'بيع: ' + first;
    }

    // One list of receipts, built from the records themselves: sales carry what was
    // taken at the counter (cash and the paid part of a partial sale), and the
    // settlement movements carry what came in later. A sale that is not linked to a
    // customer still went into a drawer, so those sales are read directly. The balance
    // and the treasury ledger both read this list, so they can never disagree.
    function receiptEntries() {
        var entries = [];
        var linked = {};
        (state.receiptMovements || []).forEach(function (movement) {
            if (!movement) return;
            if (movement.saleId) linked[movement.saleId] = true;
            var kind = movement.kind || 'sale';
            if (kind !== 'sale' && kind !== 'payment' && kind !== 'cancel') return;
            var bucket = { primary: 0, secondary: 0 };
            movementReceived(movement, bucket);
            CURRENCIES.forEach(function (currency) {
                var amount = round2(bucket[currency]);
                if (!amount) return;
                entries.push({
                    source: kind,
                    reference: movement.saleId || movement.id || '',
                    timestamp: num(movement.timestamp),
                    methodId: movement.methodId || '',
                    currency: currency,
                    amount: amount,
                    title: receiptEntryTitle(movement),
                    customerId: movement.customerId || ''
                });
            });
        });
        (state.receiptSales || []).forEach(function (sale) {
            if (!sale || sale.status === 'cancelled') return;
            if (sale.saleId && linked[sale.saleId]) return;
            if (sale.id && linked[sale.id]) return;
            var type = sale.paymentType || 'cash';
            if (type !== 'cash') return;
            var saleCurrency = sale.saleCurrency === 'secondary' ? 'secondary' : 'primary';
            var amount = saleReceivedAmount(sale, saleCurrency);
            if (!amount) return;
            entries.push({
                source: 'sale',
                reference: sale.saleId || sale.id || '',
                timestamp: num(sale.timestamp),
                methodId: sale.paymentMethodId || defaultPaymentMethodId(),
                currency: saleCurrency,
                amount: amount,
                title: sale.itemName ? 'بيع: ' + sale.itemName : 'بيع',
                customerId: sale.customerId || ''
            });
        });
        return entries;
    }

    function methodReceipts(methodId) {
        var bucket = { primary: 0, secondary: 0 };
        receiptEntries().forEach(function (entry) {
            if ((entry.methodId || '') !== methodId) return;
            bucket[entry.currency] = round2(bucket[entry.currency] + entry.amount);
        });
        return bucket;
    }

    async function loadReceiptMovements() {
        try {
            var snapshot = await collection(MOVEMENTS).limit(3000).get();
            state.receiptMovements = snapshot.docs.map(function (doc) { return doc.data(); });
        } catch (error) {
            state.receiptMovements = state.receiptMovements || [];
        }
        var context = ctx();
        if (context && context.sales) {
            state.receiptSales = context.sales() || [];
        }
        if (!state.receiptSales.length) {
            try {
                var salesSnapshot = await collection('sales').limit(3000).get();
                state.receiptSales = salesSnapshot.docs.map(function (doc) { return Object.assign({ id: doc.id }, doc.data()); });
            } catch (error) {
                state.receiptSales = state.receiptSales || [];
            }
        }
        renderPaymentMethods();
    }

    function renderPaymentMethods() {
        var currencyField = el('xmMethodCurrencyField');
        if (currencyField) currencyField.hidden = !displayCurrency().enabled;
        var list = el('xmMethodList');
        if (!list) return;
        if (!state.paymentMethods.length) {
            list.innerHTML = '<div class="xm-empty is-compact"><i class="fas fa-wallet" aria-hidden="true"></i>' +
                '<span>لا طرق دفع بعد.</span></div>';
            return;
        }
        list.innerHTML = state.paymentMethods.map(function (method) {
            var received = methodReceipts(method.id);
            var receivedText = CURRENCIES.filter(function (code) {
                return Math.abs(received[code]) > 0.004;
            }).map(function (code) { return amountIn(code, received[code]); }).join(' · ');
            return '<div class="xm-method-row">' +
                '<div class="xm-method-info">' +
                '<span class="xm-method-name">' + escapeHtml(method.name) + '</span>' +
                '<span class="xm-method-meta">' + escapeHtml(methodTypeLabel(method)) + ' · ' + escapeHtml(methodCurrencyLabel(method)) + '</span>' +
                '<span class="xm-method-received">المقبوض: ' + (receivedText || '0') + '</span>' +
                '</div>' +
                '<div class="xm-method-actions">' +
                '<button type="button" class="xm-method-edit" data-xm-method-edit="' + escapeHtml(method.id) + '">تعديل</button>' +
                '<button type="button" class="xm-method-delete" data-xm-method-delete="' + escapeHtml(method.id) + '">' +
                '<i class="fas fa-trash" aria-hidden="true"></i> حذف</button>' +
                '</div>' +
                '</div>';
        }).join('');
    }

    function renderMethodOptions(select, selectedId, currency) {
        if (!select) return;
        var current = selectedId !== undefined ? selectedId : select.value;
        var usable = state.paymentMethods.filter(function (method) {
            return !currency || methodAcceptsCurrency(method, currency);
        });
        if (!usable.length) usable = state.paymentMethods;
        select.innerHTML = usable.map(function (method) {
            return '<option value="' + escapeHtml(method.id) + '">' + escapeHtml(method.name) + '</option>';
        }).join('');
        if (current && state.paymentMethods.some(function (m) { return m.id === current; })) select.value = current;
        else select.value = defaultPaymentMethodId();
    }

    // ------------------------------------------------------------ write model

    // Applies one movement to a customer summary and to the global totals.
    // sign = 1 applies it, sign = -1 takes it back (used when replacing or removing).
    function movementCurrency(movement) {
        return movement && movement.currency === 'secondary' ? 'secondary' : 'primary';
    }

    function applyToSummary(summary, totals, movement, sign) {
        var currency = movementCurrency(movement);
        var wasDebtor = hasAnyDebt(summary);
        var row = summary.byCurrency[currency] || (summary.byCurrency[currency] = emptyBucket());
        row.purchases = round2(row.purchases + sign * num(movement.totalDelta));
        row.paid = round2(row.paid + sign * num(movement.paidDelta));
        row.balance = round2(row.balance + sign * num(movement.balanceDelta));
        if (row.balance < 0 && Math.abs(row.balance) < 0.005) row.balance = 0;

        // A payment in one currency can settle a debt kept in the other one; the
        // debt currency is reduced by the converted amount and its settled total
        // grows by the same value.
        var applied = movement.appliedCurrency;
        if (applied && CURRENCIES.indexOf(applied) !== -1 && applied !== currency) {
            var target = summary.byCurrency[applied] || (summary.byCurrency[applied] = emptyBucket());
            var appliedDelta = num(movement.appliedDelta);
            target.balance = round2(target.balance + sign * appliedDelta);
            target.paid = round2(target.paid - sign * appliedDelta);
            if (target.balance < 0 && Math.abs(target.balance) < 0.005) target.balance = 0;
        }

        summary.movementsCount = Math.max(0, summary.movementsCount + sign);
        summary.lastMovementAt = Math.max(summary.lastMovementAt, num(movement.timestamp));
        summary.totalPurchases = summary.byCurrency.primary.purchases;
        summary.totalPaid = summary.byCurrency.primary.paid;
        summary.balance = summary.byCurrency.primary.balance;

        var movementStamp = num(movement.timestamp);
        if (!hasAnyDebt(summary)) summary.oldestDebtAt = 0;
        else if (sign > 0 && num(movement.balanceDelta) > 0 && movementStamp) {
            // a debt added with an older date is now the oldest one still open
            summary.oldestDebtAt = summary.oldestDebtAt ? Math.min(summary.oldestDebtAt, movementStamp) : movementStamp;
        } else if (!summary.oldestDebtAt) summary.oldestDebtAt = movementStamp;

        CURRENCIES.forEach(function (code) {
            totals.debt[code] = round2(totals.debt[code] + sign * (code === currency ? num(movement.balanceDelta) : 0) +
                (applied === code ? sign * num(movement.appliedDelta) : 0));
            totals.paid[code] = round2(totals.paid[code] + sign * (code === currency ? num(movement.paidDelta) : 0) -
                (applied === code ? sign * num(movement.appliedDelta) : 0));
            if (totals.debt[code] < 0 && Math.abs(totals.debt[code]) < 0.005) totals.debt[code] = 0;
        });
        totals.totalDebt = totals.debt.primary;
        totals.totalPaid = totals.paid.primary;
        var isDebtor = hasAnyDebt(summary);
        totals.debtorsCount += (isDebtor ? 1 : 0) - (wasDebtor ? 1 : 0);
        if (totals.debtorsCount < 0) totals.debtorsCount = 0;
    }

    async function getMovement(id) {
        var snapshot = await collection(MOVEMENTS).doc(id).get();
        return snapshot.exists ? Object.assign({ id: id }, snapshot.data()) : null;
    }

    // Writes (or replaces) one movement and keeps the summary and totals in step.
    async function applyMovement(movement) {
        var db = database();
        var customerRef = collection(CUSTOMERS).doc(movement.customerId);
        var movementRef = collection(MOVEMENTS).doc(movement.id);
        var totalsRef = collection('stats').doc(TOTALS_DOC);
        var saleRef = movement.saleId ? collection('sales').doc(movement.saleId) : null;
        var context = currencySnapshot();

        return db.runTransaction(function (transaction) {
            var reads = [transaction.get(customerRef), transaction.get(movementRef), transaction.get(totalsRef)];
            return Promise.all(reads).then(function (snapshots) {
                if (!snapshots[0].exists) throw new Error('الزبون غير موجود.');
                var customer = snapshots[0].data() || {};
                var existing = snapshots[1].exists ? Object.assign({ id: movement.id }, snapshots[1].data()) : null;
                var totals = normalizeTotals(snapshots[2].exists ? snapshots[2].data() : null);
                var summary = normalizeSummary(customer.summary);

                if (existing) applyToSummary(summary, totals, existing, -1);
                applyToSummary(summary, totals, movement, 1);
                if (!existing) summary.nextSeq = (summary.nextSeq || 0) + 1;

                var now = Date.now();
                var record = Object.assign({}, movement, {
                    seq: existing ? num(existing.seq) : summary.nextSeq,
                    balanceAfter: summary.byCurrency.primary.balance,
                    balancesAfter: {
                        primary: summary.byCurrency.primary.balance,
                        secondary: summary.byCurrency.secondary.balance
                    },
                    exchangeRate: movement.exchangeRate !== undefined ? movement.exchangeRate : context.exchangeRate,
                    secondaryName: movement.secondaryName !== undefined ? movement.secondaryName : context.secondaryName,
                    secondaryEnabled: movement.secondaryEnabled !== undefined ? movement.secondaryEnabled : context.enabled,
                    updatedAt: now
                });
                transaction.set(movementRef, record);
                transaction.set(customerRef, {
                    summary: summary,
                    updatedAt: now
                }, { merge: true });
                transaction.set(totalsRef, Object.assign({}, totals, { updatedAt: now }));
                if (saleRef) {
                    transaction.set(saleRef, {
                        customerId: movement.customerId,
                        customerName: customerName(movement.customerId) || customer.name || '',
                        paymentType: movement.paymentType || 'debt',
                        paidAmount: round2(movement.paidDelta),
                        dueAmount: round2(movement.balanceDelta),
                        paymentMethodId: movement.methodId || '',
                        paymentMethodName: movement.methodName || ''
                    }, { merge: true });
                }
                return { summary: summary, totals: totals, replaced: Boolean(existing) };
            });
        }).then(function (result) {
            if (result && result.replaced) return recomputeBalances(movement.customerId).then(function () { return result; });
            return result;
        });
    }

    // Editing an earlier movement changes every later running balance, so the stored
    // balanceAfter values are rebuilt in order after the edit.
    async function recomputeBalances(customerId) {
        if (!customerId) return;
        var snapshot = await collection(MOVEMENTS).where('customerId', '==', customerId).get();
        var rows = snapshot.docs.map(function (doc) {
            return { ref: doc.ref, id: doc.id, data: doc.data() };
        }).sort(function (a, b) { return num(a.data.seq) - num(b.data.seq); });
        var balance = 0;
        var batch = database().batch();
        var changed = 0;
        rows.forEach(function (row) {
            balance = round2(balance + num(row.data.balanceDelta));
            if (round2(num(row.data.balanceAfter)) !== balance) {
                batch.update(row.ref, { balanceAfter: balance });
                changed += 1;
            }
        });
        if (changed) await batch.commit();
    }

    async function removeMovement(id) {
        var db = database();
        var movementRef = collection(MOVEMENTS).doc(id);
        var totalsRef = collection('stats').doc(TOTALS_DOC);
        return db.runTransaction(function (transaction) {
            return Promise.all([transaction.get(movementRef), transaction.get(totalsRef)]).then(function (snapshots) {
                if (!snapshots[0].exists) return null;
                var movement = Object.assign({ id: id }, snapshots[0].data());
                var customerRef = collection(CUSTOMERS).doc(movement.customerId);
                return transaction.get(customerRef).then(function (customerSnapshot) {
                    if (!customerSnapshot.exists) {
                        transaction.delete(movementRef);
                        return null;
                    }
                    var customer = customerSnapshot.data() || {};
                    var summary = normalizeSummary(customer.summary);
                    var totals = normalizeTotals(snapshots[1].exists ? snapshots[1].data() : null);
                    applyToSummary(summary, totals, movement, -1);
                    var now = Date.now();
                    transaction.delete(movementRef);
                    transaction.set(customerRef, { summary: summary, updatedAt: now }, { merge: true });
                    transaction.set(totalsRef, Object.assign({}, totals, { updatedAt: now }));
                    return null;
                });
            });
        });
    }

    // ------------------------------------------------------------ recorders

    function saleItemsFromInvoice(invoice) {
        var lines = Array.isArray(invoice.invoiceItems) ? invoice.invoiceItems : [];
        return lines.map(function (line) {
            return {
                name: line.name || line.itemName || 'منتج',
                quantity: num(line.quantity),
                unitPrice: num(line.unitPrice),
                lineTotal: round2(num(line.unitPrice) * num(line.quantity))
            };
        });
    }

    // A sale can be paid in full, left on credit, or paid in part. The debt always
    // stays in the primary currency; a part payment in the secondary currency is
    // converted with the rate that is in force at the moment of the sale.
    // A sale keeps its own currency: nothing is converted for storage. A part
    // payment is taken in that same currency.
    function paymentSplit(prefix, paymentType, total, saleCurrency) {
        var selection = state.selection[prefix] || {};
        var entered = round2(num(selection.paidAmount));
        var paid = paymentType === 'debt' ? 0 : total;
        if (paymentType === 'partial') {
            paid = Math.min(roundAmount(saleCurrency, entered), total);
            if (!(paid > 0)) paid = 0;
        }
        var methodId = paymentType === 'debt' ? '' : (selection.methodId || defaultPaymentMethodId());
        return {
            paid: paid,
            currency: saleCurrency,
            methodId: methodId,
            methodName: methodId ? paymentMethodName(methodId) : ''
        };
    }

    // A sale with no linked customer leaves no movement, so the sale document
    // itself must carry how it was paid; the sales list shows that as the badge.
    async function recordSalePaymentFields(saleId, prefix, paymentType, total, saleCurrency) {
        if (!saleId) return;
        var selection = state.selection[prefix] || {};
        var split = paymentSplit(prefix, paymentType, total, saleCurrency);
        var payload = {
            paymentType: paymentType,
            paidAmount: round2(split.paid),
            dueAmount: round2(total - split.paid)
        };
        // Only record the method when the user actually picked one, so receipt
        // totals keep attributing unlinked cash sales to the default method.
        if (selection.methodId) {
            payload.paymentMethodId = split.methodId;
            payload.paymentMethodName = split.methodName;
        }
        await collection('sales').doc(saleId).set(payload, { merge: true });
    }

    async function recordInvoiceSale(invoice, previousInvoice) {
        if (!invoice || !invoice.saleId) return;
        if (invoice.status === 'cancelled') return;
        var selection = state.selection.invoice;
        var movementId = 'sale_' + movementKey(invoice.saleId);
        var existing = await getMovement(movementId);
        var customerId = selection.dirty ? selection.customerId : (existing ? existing.customerId : '');
        var paymentType = selection.dirty ? selection.type : (existing ? (existing.paymentType || 'cash') : 'cash');
        selection.dirty = false;

        var saleCurrency = invoice.saleCurrency === 'secondary' ? 'secondary' : 'primary';
        var saleRate = num(invoice.exchangeRateAtSale) || displayCurrency().rate || 0;
        var totalPrimary = round2(num(invoice.totalAmount));
        var total = saleCurrency === 'secondary'
            ? roundAmount('secondary', totalPrimary * saleRate)
            : roundAmount('primary', totalPrimary);
        if (!customerId) {
            if (existing) await removeMovement(movementId);
            await recordSalePaymentFields(invoice.saleId, 'invoice', paymentType, total, saleCurrency);
            return;
        }
        var split = paymentSplit('invoice', paymentType, total, saleCurrency);
        await applyMovement({
            id: movementId,
            customerId: customerId,
            kind: 'sale',
            saleId: invoice.saleId,
            saleType: 'invoice',
            invoiceNumber: num(invoice.invoiceNumber),
            items: saleItemsFromInvoice(invoice),
            totalDelta: total,
            paidDelta: split.paid,
            balanceDelta: round2(total - split.paid),
            paymentType: paymentType,
            methodId: split.methodId,
            methodName: split.methodName,
            paymentCurrency: paymentType === 'partial' ? split.currency : 'primary',
            paymentAmount: split.paid,
            paymentExchangeRate: null,
            paymentCurrencyName: '',
            currency: saleCurrency,
            saleCurrency: saleCurrency,
            saleExchangeRate: saleRate || null,
            saleTotalOriginal: saleCurrency === 'secondary' ? total : null,
            note: invoice.invoiceNote || '',
            timestamp: num(invoice.timestamp) || Date.now(),
            createdAt: existing ? num(existing.createdAt) || Date.now() : Date.now()
        });
        var invoiceDebt = round2(total - split.paid);
        if (invoiceDebt > 0.004) {
            await auditAction('created', 'debt', invoice.saleId,
                'تسجيل دين على الزبون «' + (customerName(customerId) || '') + '» بمقدار ' + amountIn(saleCurrency, invoiceDebt) +
                ' ضمن فاتورة مبيعات ' + (invoice.invoiceNumber ? String(invoice.invoiceNumber).padStart(6, '0') : ''),
                null, { customerId: customerId, saleId: invoice.saleId, currency: saleCurrency, amount: invoiceDebt, paymentType: paymentType });
        }
    }

    async function recordQuickSale(sale, previousSale) {
        if (!sale || !sale.saleId) return;
        if (sale.status === 'cancelled') return;
        var selection = state.selection.sale;
        var movementId = 'sale_' + movementKey(sale.saleId);
        var existing = await getMovement(movementId);
        var customerId = selection.dirty ? selection.customerId : (existing ? existing.customerId : '');
        var paymentType = selection.dirty ? selection.type : (existing ? (existing.paymentType || 'cash') : 'cash');
        selection.dirty = false;

        var saleCurrency = sale.saleCurrency === 'secondary' ? 'secondary' : 'primary';
        var saleRate = num(sale.exchangeRateAtSale) || displayCurrency().rate || 0;
        var totalPrimary = round2(num(sale.totalAmount));
        var total = saleCurrency === 'secondary'
            ? roundAmount('secondary', totalPrimary * saleRate)
            : roundAmount('primary', totalPrimary);
        if (!customerId) {
            if (existing) await removeMovement(movementId);
            await recordSalePaymentFields(sale.saleId, 'sale', paymentType, total, saleCurrency);
            return;
        }
        var split = paymentSplit('sale', paymentType, total, saleCurrency);
        await applyMovement({
            id: movementId,
            customerId: customerId,
            kind: 'sale',
            saleId: sale.saleId,
            saleType: 'item',
            invoiceNumber: 0,
            items: [{
                name: sale.itemName || 'منتج',
                quantity: num(sale.quantity),
                unitPrice: num(sale.unitPrice),
                lineTotal: total
            }],
            totalDelta: total,
            paidDelta: split.paid,
            balanceDelta: round2(total - split.paid),
            paymentType: paymentType,
            methodId: split.methodId,
            methodName: split.methodName,
            paymentCurrency: paymentType === 'partial' ? split.currency : 'primary',
            paymentAmount: split.paid,
            paymentExchangeRate: null,
            paymentCurrencyName: '',
            currency: saleCurrency,
            saleCurrency: saleCurrency,
            saleExchangeRate: saleRate || null,
            saleTotalOriginal: saleCurrency === 'secondary' ? total : null,
            note: sale.note || '',
            timestamp: num(sale.timestamp) || Date.now(),
            createdAt: existing ? num(existing.createdAt) || Date.now() : Date.now()
        });
        var quickDebt = round2(total - split.paid);
        if (quickDebt > 0.004) {
            await auditAction('created', 'debt', sale.saleId,
                'تسجيل دين على الزبون «' + (customerName(customerId) || '') + '» بمقدار ' + amountIn(saleCurrency, quickDebt) +
                ' ضمن بيع «' + (sale.itemName || 'منتج') + '»',
                null, { customerId: customerId, saleId: sale.saleId, currency: saleCurrency, amount: quickDebt, paymentType: paymentType });
        }
    }

    async function reverseSaleMovement(saleId, timestamp) {
        if (!saleId) return;
        var original = await getMovement('sale_' + movementKey(saleId));
        if (!original) return;
        var cancelId = 'cancel_' + movementKey(saleId);
        var existingCancel = await getMovement(cancelId);
        if (existingCancel) return;
        await applyMovement({
            id: cancelId,
            customerId: original.customerId,
            kind: 'cancel',
            saleId: saleId,
            saleType: original.saleType,
            invoiceNumber: original.invoiceNumber,
            items: original.items || [],
            totalDelta: -round2(num(original.totalDelta)),
            paidDelta: -round2(num(original.paidDelta)),
            balanceDelta: -round2(num(original.balanceDelta)),
            currency: original.currency === 'secondary' ? 'secondary' : 'primary',
            appliedCurrency: original.appliedCurrency || null,
            appliedDelta: original.appliedCurrency ? -round2(num(original.appliedDelta)) : 0,
            paymentType: original.paymentType,
            note: 'إلغاء',
            timestamp: num(timestamp) || Date.now(),
            createdAt: Date.now()
        });
    }

    function reverseInvoiceSale(cancelledInvoice, invoice) {
        var saleId = (cancelledInvoice && cancelledInvoice.saleId) || (invoice && invoice.saleId);
        return reverseSaleMovement(saleId, Date.now());
    }

    function reverseQuickSale(sale) {
        return reverseSaleMovement(sale && sale.saleId, Date.now());
    }

    // ل.س is stored as whole numbers, $ with two decimals.
    function roundAmount(currency, value) {
        return currency === 'secondary'
            ? Math.round(num(value))
            : Math.round(num(value) * 100) / 100;
    }

    function amountIn(currency, value) {
        var amount = round2(value);
        var text = currency === 'secondary'
            ? new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(Math.round(amount))
            : new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.round(amount * 100) / 100);
        return text + ' ' + currencyUnit(currency);
    }

    function currencyUnit(currency) {
        var settings = displayCurrency();
        return currency === 'secondary' ? (settings.name || 'ل.س') : '$';
    }

    // Every consequential action goes to the operations log; a failed log entry
    // must never undo or block the action itself.
    async function auditAction(actionType, entity, entityId, details, before, after) {
        var context = ctx();
        if (!context || typeof context.recordActivity !== 'function') return false;
        try {
            await context.recordActivity(actionType, entity, entityId || null, details, before || null, after || null);
            return true;
        } catch (error) {
            console.error('Operations log entry failed:', error);
            return false;
        }
    }

    async function recordPayment(customerId, amount, note, timestamp, options) {
        var opts = options || {};
        var settings = displayCurrency();
        var currency = opts.currency === 'secondary' && settings.enabled ? 'secondary' : 'primary';
        var entered = round2(amount);
        if (!customerId) throw new Error('اختر الزبون أولًا.');
        if (!(entered > 0)) throw new Error('أدخل مبلغًا أكبر من صفر.');
        var customer = state.customers.find(function (entry) { return entry.id === customerId; });
        if (!customer) throw new Error('الزبون غير موجود.');
        var summary = normalizeSummary(customer.summary);
        var other = currency === 'primary' ? 'secondary' : 'primary';
        var ownBalance = summary.byCurrency[currency].balance;
        var otherBalance = summary.byCurrency[other].balance;

        var movement = {
            id: newId('pay_'),
            customerId: customerId,
            kind: 'payment',
            currency: currency,
            totalDelta: 0,
            paidDelta: 0,
            balanceDelta: 0,
            paymentType: 'payment',
            settlementDifference: 0,
            closesBalance: false
        };

        if (ownBalance > 0.004) {
            var value = entered;
            if (opts.closeRemainder) {
                movement.settlementDifference = round2(ownBalance - value);
                value = ownBalance;
            } else if (value > ownBalance + 0.005) {
                throw new Error('المبلغ أكبر من الدين المتبقي بهذه العملة.');
            }
            value = roundAmount(currency, value);
            movement.paidDelta = value;
            movement.balanceDelta = -value;
            movement.closesBalance = Boolean(opts.closeRemainder);
        } else if (otherBalance > 0.004) {
            var rate = settings.rate;
            if (!(rate > 0)) throw new Error('سعر الصرف غير محدد.');
            var converted = currency === 'primary'
                ? roundAmount(other, entered * rate)
                : roundAmount(other, entered / rate);
            if (converted > otherBalance + 0.005 && !opts.closeRemainder) {
                throw new Error('هذا المبلغ يعادل أكثر من الدين المتبقي (' + amountIn(other, otherBalance) + ').');
            }
            var applied = Math.min(converted, otherBalance);
            movement.receivedAmount = roundAmount(currency, entered);
            movement.receivedCurrency = currency;
            movement.appliedCurrency = other;
            movement.appliedDelta = -applied;
            movement.exchangeRate = rate;
            movement.closesBalance = Boolean(opts.closeRemainder) || converted >= otherBalance - 0.005;
            movement.settlementDifference = round2(otherBalance - applied);
        } else {
            throw new Error('لا يوجد دين على هذا الزبون.');
        }

        var methodId = opts.methodId || defaultPaymentMethodId();
        var methodLabel = paymentMethodName(methodId);
        var context = ctx();
        var logAmount = movement.appliedCurrency
            ? 'سداد ' + amountIn(movement.receivedCurrency, movement.receivedAmount) + ' = ' + amountIn(movement.appliedCurrency, Math.abs(movement.appliedDelta))
            : amountIn(currency, movement.paidDelta);
        if (context && context.recordActivity) {
            var logDetails = 'سداد من الزبون «' + customer.name + '» بطريقة «' + methodLabel + '» — ' + logAmount +
                (opts.closeRemainder ? ' (إقفال كامل المتبقي)' : '');
            try {
                await context.recordActivity('created', 'customerPayment', customerId, logDetails, null, {
                    customerId: customerId,
                    methodId: methodId,
                    methodName: methodLabel,
                    currency: currency,
                    amount: movement.paidDelta || movement.receivedAmount,
                    appliedCurrency: movement.appliedCurrency || currency,
                    appliedAmount: movement.appliedDelta ? Math.abs(movement.appliedDelta) : movement.paidDelta,
                    exchangeRate: movement.exchangeRate || null
                });
            } catch (logError) {
                console.error('Payment saved but the operations log entry failed:', logError);
            }
        }

        await applyMovement(Object.assign(movement, {
            methodId: methodId,
            methodName: methodLabel,
            note: String(note || '').trim(),
            timestamp: num(timestamp) || Date.now(),
            createdAt: Date.now()
        }));
    }

    // ------------------------------------------------------------ customer CRUD

    async function updateLinkedSalesCustomerNames(customerId, name) {
        var snapshot;
        try {
            snapshot = await collection('sales').where('customerId', '==', customerId).get();
        } catch (error) {
            var readError = new Error('تم حفظ اسم الزبون وسجل العملية، لكن تعذر العثور على فواتير المبيعات المرتبطة. أعد حفظ بيانات الزبون بالاسم نفسه لإكمال التحديث.');
            readError.cause = error;
            throw readError;
        }
        var changed = snapshot.docs.filter(function (doc) {
            return String((doc.data() || {}).customerName || '') !== name;
        });
        var updatedCount = 0;
        for (var start = 0; start < changed.length; start += 400) {
            var chunk = changed.slice(start, start + 400);
            var batch = database().batch();
            chunk.forEach(function (doc) { batch.update(doc.ref, { customerName: name }); });
            try {
                await batch.commit();
                updatedCount += chunk.length;
            } catch (error) {
                var message = 'تم حفظ اسم الزبون وسجل العملية، لكن تعذر تحديث كل أسماء فواتير المبيعات المرتبطة (' +
                    updatedCount + ' من ' + changed.length + ' عملية اكتملت). أعد حفظ بيانات الزبون بالاسم نفسه لإكمال التحديث.';
                var syncError = new Error(message);
                syncError.cause = error;
                throw syncError;
            }
        }
        return { matchedCount: snapshot.docs.length, updatedCount: updatedCount };
    }

    async function saveCustomer(input) {
        var name = String(input.name || '').trim();
        if (!name) throw new Error('اسم الزبون إلزامي.');
        var db = database();
        var totalsRef = collection('stats').doc(TOTALS_DOC);
        var id = input.id || newId('cust_');
        var customerRef = collection(CUSTOMERS).doc(id);
        var payload = {
            name: name,
            phone: String(input.phone || '').trim(),
            address: String(input.address || '').trim(),
            notes: String(input.notes || '').trim(),
            searchKey: (name + ' ' + String(input.phone || '')).toLowerCase(),
            updatedAt: Date.now()
        };
        var beforeCustomer = state.customers.find(function (entry) { return entry.id === id; }) || null;
        return db.runTransaction(function (transaction) {
            return Promise.all([transaction.get(customerRef), transaction.get(totalsRef)]).then(function (snapshots) {
                var exists = snapshots[0].exists;
                var totals = normalizeTotals(snapshots[1].exists ? snapshots[1].data() : null);
                if (!exists) {
                    payload.createdAt = Date.now();
                    payload.summary = normalizeSummary(null);
                    totals.customersCount += 1;
                }
                transaction.set(customerRef, payload, { merge: true });
                transaction.set(totalsRef, Object.assign({}, totals, { updatedAt: Date.now() }));
                return id;
            });
        }).then(async function (savedId) {
            await auditAction(
                beforeCustomer ? 'updated' : 'created',
                'customer',
                savedId,
                (beforeCustomer ? 'تعديل بيانات الزبون «' : 'إضافة زبون جديد «') + name + '»',
                beforeCustomer ? { name: beforeCustomer.name, phone: beforeCustomer.phone, address: beforeCustomer.address } : null,
                { name: name, phone: payload.phone, address: payload.address }
            );
            await updateLinkedSalesCustomerNames(savedId, name);
            var context = ctx();
            if (context && typeof context.updateSalesCustomerName === 'function') {
                context.updateSalesCustomerName(savedId, name);
            }
            return savedId;
        });
    }

    async function deleteCustomer(id) {
        var customer = state.customers.find(function (entry) { return entry.id === id; });
        if (!customer) throw new Error('الزبون غير موجود.');
        var summary = normalizeSummary(customer.summary);
        if (hasAnyDebt(summary)) {
            throw new Error('لا يمكن حذف زبون عليه دين قائم. سدّد الدين أولًا.');
        }
        var db = database();
        var customerRef = collection(CUSTOMERS).doc(id);
        var totalsRef = collection('stats').doc(TOTALS_DOC);
        var movements = await collection(MOVEMENTS).where('customerId', '==', id).get();
        return db.runTransaction(function (transaction) {
            return Promise.all([transaction.get(totalsRef)]).then(function (snapshots) {
                var totals = normalizeTotals(snapshots[0].exists ? snapshots[0].data() : null);
                totals.customersCount = Math.max(0, totals.customersCount - 1);
                if (summary.balance > 0) totals.debtorsCount = Math.max(0, totals.debtorsCount - 1);
                transaction.delete(customerRef);
                movements.docs.forEach(function (doc) { transaction.delete(doc.ref); });
                transaction.set(totalsRef, Object.assign({}, totals, { updatedAt: Date.now() }));
            });
        }).then(async function () {
            await auditAction('deleted', 'customer', id, 'حذف الزبون «' + customer.name + '» وسجل حركاته',
                { name: customer.name, phone: customer.phone, movements: movements.docs.length }, null);
        });
    }

    async function fetchMovements(customerId) {
        var snapshot = await collection(MOVEMENTS)
            .where('customerId', '==', customerId)
            .get();
        return snapshot.docs.map(function (doc) { return Object.assign({ id: doc.id }, doc.data()); })
            .sort(function (a, b) { return num(b.seq) - num(a.seq); })
            .slice(0, LEDGER_LIMIT);
    }

    async function loadLedger(customerId) {
        state.ledgerLoading = true;
        renderLedger();
        try {
            state.ledger = await fetchMovements(customerId);
        } catch (error) {
            console.error('Unable to load the customer ledger:', error);
            state.ledger = [];
            notify('تعذر تحميل سجل الزبون: ' + (error && error.message ? error.message : 'خطأ غير معروف'));
        } finally {
            state.ledgerLoading = false;
            renderLedger();
        }
    }

    // ------------------------------------------------------------ live data

    function subscribe() {
        var subscribeUid = currentUid();
        // Opening the customers section again, or coming back to the app, must not attach a
        // second set of listeners: the existing ones are still live and already hold the data.
        if (state.subscribedUid && state.subscribedUid === subscribeUid && state.unsubscribers.length) {
            renderCustomers();
            renderDebts();
            renderSaleBlocks();
            if (state.openCustomerId) renderCustomerDetail();
            return;
        }
        unsubscribe();
        state.subscribedUid = subscribeUid;
        try {
            var customersUnsub = collection(CUSTOMERS).onSnapshot(function (snapshot) {
                state.customers = snapshot.docs.filter(function (doc) {
                    // Bookkeeping documents (statement counter and friends) live
                    // beside customers but are not customers.
                    return doc.id.charAt(0) !== '_';
                }).map(function (doc) {
                    return Object.assign({ id: doc.id }, doc.data());
                }).sort(function (a, b) {
                    return normalizeSummary(b.summary).balance - normalizeSummary(a.summary).balance ||
                        String(a.name || '').localeCompare(String(b.name || ''), 'ar');
                });
                state.ready = true;
                renderCustomers();
                renderDebts();
                renderSaleBlocks();
                if (state.openCustomerId) renderCustomerDetail();
            }, function (error) {
                console.error('Customer list listener failed:', error);
            });
            var totalsUnsub = collection('stats').doc(TOTALS_DOC).onSnapshot(function (doc) {
                state.totals = normalizeTotals(doc.exists ? doc.data() : null);
                renderCustomers();
                renderDebts();
            }, function (error) {
                console.error('Customer totals listener failed:', error);
            });
            var methodsUnsub = collection(METHODS).onSnapshot(function (snapshot) {
                state.paymentMethods = snapshot.docs.map(function (doc) {
                    return Object.assign({ id: doc.id }, doc.data());
                }).sort(function (a, b) {
                    return num(a.createdAt) - num(b.createdAt);
                });
                migrateMethodCurrencies();
                renderPaymentMethods();
                renderSaleBlocks();
                if (!el('xmPaymentModal').hidden) renderPaymentForm();
            }, function (error) {
                console.error('Payment methods listener failed:', error);
            });
            state.unsubscribers = [customersUnsub, totalsUnsub, methodsUnsub];
        } catch (error) {
            console.error('Unable to watch the customer data:', error);
        }
    }

    function unsubscribe() {
        state.unsubscribers.forEach(function (fn) { try { fn(); } catch (error) { /* ignore */ } });
        state.unsubscribers = [];
        state.subscribedUid = '';
    }

    // ------------------------------------------------------------ UI markup

    var MARKUP = [
        '<div class="modal-backdrop xm-backdrop" id="customersModal" hidden>',
        '  <section class="modal xm-modal xm-modal--tall" role="dialog" aria-modal="true" aria-labelledby="customersTitle">',
        '    <button class="close-button" data-xm-close="customersModal" type="button" aria-label="إغلاق">×</button>',
        '    <div class="xm-body">',
        '    <header class="xm-head">',
        '      <div>',
        '        <p class="eyebrow">دفتر الزبائن</p>',
        '        <h2 id="customersTitle">الزبائن</h2>',
        '      </div>',
        '      <button class="xm-primary-pill" id="xmAddCustomer" type="button"><i class="fas fa-user-plus" aria-hidden="true"></i> زبون جديد</button>',
        '    </header>',
        '    <div class="xm-stat-strip" id="xmCustomerStats"></div>',
        '    <div class="xm-search-row">',
        '      <i class="fas fa-magnifying-glass" aria-hidden="true"></i>',
        '      <input id="xmCustomerSearch" type="search" placeholder="ابحث بالاسم أو رقم الهاتف" autocomplete="off">',
        '    </div>',
        '    <div class="xm-cards" id="xmCustomerCards"></div>',
        '    </div>',
        '  </section>',
        '</div>',

        '<div class="modal-backdrop xm-backdrop" id="customerDetailModal" hidden>',
        '  <section class="modal xm-modal xm-modal--tall" role="dialog" aria-modal="true" aria-labelledby="xmCustomerDetailName">',
        '    <button class="close-button" data-xm-close="customerDetailModal" type="button" aria-label="إغلاق">×</button>',
        '    <div class="xm-body"><div id="xmCustomerDetail"></div></div>',
        '  </section>',
        '</div>',

        '<div class="modal-backdrop xm-backdrop" id="xmCustomerFormModal" hidden>',
        '  <section class="modal xm-modal" role="dialog" aria-modal="true" aria-labelledby="xmCustomerFormTitle">',
        '    <button class="close-button" data-xm-close="xmCustomerFormModal" type="button" aria-label="إغلاق">×</button>',
        '    <header class="xm-head"><div><p class="eyebrow">بيانات الزبون</p><h2 id="xmCustomerFormTitle">زبون جديد</h2></div></header>',
        '    <form id="xmCustomerForm" class="xm-form" novalidate>',
        '      <label for="xmCustomerName">الاسم <span class="xm-required">*</span></label>',
        '      <input id="xmCustomerName" type="text" maxlength="120" required autocomplete="off">',
        '      <label for="xmCustomerPhone">رقم الهاتف <span class="xm-optional">اختياري</span></label>',
        '      <input id="xmCustomerPhone" type="tel" maxlength="40" dir="ltr" autocomplete="off">',
        '      <label for="xmCustomerAddress">العنوان <span class="xm-optional">اختياري</span></label>',
        '      <input id="xmCustomerAddress" type="text" maxlength="200" autocomplete="off">',
        '      <label for="xmCustomerNotes">ملاحظات <span class="xm-optional">اختياري</span></label>',
        '      <textarea id="xmCustomerNotes" rows="2" maxlength="400"></textarea>',
        '      <p class="xm-error" id="xmCustomerError" role="alert"></p>',
        '      <button class="primary-button" type="submit">حفظ</button>',
        '    </form>',
        '  </section>',
        '</div>',

        '<div class="modal-backdrop xm-backdrop" id="xmPaymentModal" hidden>',
        '  <section class="modal xm-modal" role="dialog" aria-modal="true" aria-labelledby="xmPaymentTitle">',
        '    <button class="close-button" data-xm-close="xmPaymentModal" type="button" aria-label="إغلاق">×</button>',
        '    <header class="xm-head"><div><p class="eyebrow">سداد</p><h2 id="xmPaymentTitle">تسجيل سداد</h2></div></header>',
        '    <p class="xm-pay-customer" id="xmPaymentCustomer"></p>',
        '    <form id="xmPaymentForm" class="xm-form" novalidate>',
        '      <div class="xm-amount-head">',
        '        <label for="xmPaymentAmount">المبلغ</label>',
        '        <button type="button" class="xm-currency-switch" id="xmPaymentCurrencyToggle" hidden aria-label="تبديل عملة السداد" title="تبديل عملة السداد">',
        '          <i class="fas fa-right-left" aria-hidden="true"></i><span id="xmPaymentCurrencyLabel">$</span>',
        '        </button>',
        '      </div>',
        '      <input id="xmPaymentAmount" type="number" min="0" step="0.01" inputmode="decimal" dir="ltr" required>',
        '      <div class="xm-quick-amounts" id="xmQuickAmounts"></div>',
        '      <p class="xm-settle-hint" id="xmSettleHint" hidden></p>',
        '      <label for="xmPaymentMethod">طريقة الدفع</label>',
        '      <select id="xmPaymentMethod"></select>',
        '      <label for="xmPaymentDate">التاريخ</label>',
        '      <input id="xmPaymentDate" type="date">',
        '      <label for="xmPaymentNote">ملاحظة <span class="xm-optional">اختياري</span></label>',
        '      <input id="xmPaymentNote" type="text" maxlength="200" autocomplete="off">',
        '      <p class="xm-error" id="xmPaymentError" role="alert"></p>',
        '      <button class="primary-button" type="submit">تسجيل السداد</button>',
        '    </form>',
        '  </section>',
        '</div>',

        '<div class="modal-backdrop xm-backdrop" id="xmMoveEditModal" hidden>',
        '  <section class="modal xm-modal" role="dialog" aria-modal="true" aria-labelledby="xmMoveEditTitle">',
        '    <button class="close-button" data-xm-close="xmMoveEditModal" type="button" aria-label="إغلاق">×</button>',
        '    <header class="xm-head"><div><p class="eyebrow">تعديل</p><h2 id="xmMoveEditTitle">تعديل الحركة</h2></div></header>',
        '    <p class="xm-pay-customer" id="xmMoveEditCustomer"></p>',
        '    <div id="xmMoveEditBody"></div>',
        '  </section>',
        '</div>',

        '<div class="modal-backdrop xm-backdrop" id="xmOpeningModal" hidden>',
        '  <section class="modal xm-modal xm-modal--form" role="dialog" aria-modal="true" aria-labelledby="xmOpeningTitle">',
        '    <button class="close-button" data-xm-close="xmOpeningModal" type="button" aria-label="إغلاق">×</button>',
        '    <header class="xm-head"><div><p class="eyebrow">دين</p><h2 id="xmOpeningTitle">إضافة دين</h2></div></header>',
        '    <p class="xm-pay-customer" id="xmOpeningCustomer"></p>',
        '    <form id="xmOpeningForm" class="xm-form xm-form--sections" novalidate>',
        '      <section class="xm-form-section">',
        '        <span class="xm-form-label">نوع الدين</span>',
        '        <div class="xm-opening-kinds" id="xmOpeningKinds" role="group" aria-label="نوع الدين">',
        '          <button type="button" data-xm-debt-kind="cash" class="is-active" aria-pressed="true">نقدي</button>',
        '          <button type="button" data-xm-debt-kind="purchases" aria-pressed="false">مشتريات</button>',
        '        </div>',
        '        <p class="xm-form-hint" id="xmOpeningKindHint">مبلغ أقرضته للزبون.</p>',
        '      </section>',
        '      <section class="xm-form-section">',
        '        <div class="xm-form-section-head">',
        '          <label class="xm-form-label" for="xmOpeningAmount">المبلغ <span class="xm-form-unit" id="xmOpeningAmountUnit"></span></label>',
        '          <button type="button" class="xm-currency-switch" id="xmOpeningCurrencyToggle" hidden aria-label="تبديل عملة الدين" title="تبديل عملة الدين">',
        '            <i class="fas fa-right-left" aria-hidden="true"></i><span id="xmOpeningCurrencyLabel">$</span>',
        '          </button>',
        '        </div>',
        '        <input id="xmOpeningAmount" type="number" min="0" step="0.01" inputmode="decimal" dir="ltr" required>',
        '      </section>',
        '      <section class="xm-form-section" id="xmOpeningItems" hidden>',
        '        <div class="xm-form-section-head">',
        '          <span class="xm-form-label">الأصناف</span>',
        '          <span class="xm-form-unit" id="xmOpeningItemsTotal"></span>',
        '        </div>',
        '        <div id="xmOpeningItemRows" class="xm-item-rows"></div>',
        '        <button type="button" class="xm-item-add" id="xmOpeningAddItem">',
        '          <i class="fas fa-plus" aria-hidden="true"></i> إضافة صنف</button>',
        '      </section>',
        '      <section class="xm-form-section">',
        '        <label class="xm-form-label" for="xmOpeningDate">التاريخ</label>',
        '        <input id="xmOpeningDate" type="date">',
        '        <label class="xm-form-label" for="xmOpeningNote">ملاحظة <span class="xm-form-unit">اختياري</span></label>',
        '        <input id="xmOpeningNote" type="text" maxlength="200" placeholder="مثال: دفتر قديم" autocomplete="off">',
        '      </section>',
        '      <p class="xm-error" id="xmOpeningError" role="alert"></p>',
        '      <div class="xm-form-actions">',
        '        <button class="primary-button" type="submit">إضافة الدين</button>',
        '      </div>',
        '    </form>',
        '  </section>',
        '</div>',

        '<div class="modal-backdrop xm-backdrop" id="xmPaymentMethodsModal" hidden>',
        '  <section class="modal xm-modal xm-modal--tall" role="dialog" aria-modal="true" aria-labelledby="xmPaymentMethodsTitle">',
        '    <button class="close-button" data-xm-close="xmPaymentMethodsModal" type="button" aria-label="إغلاق">×</button>',
        '    <div class="xm-body">',
        '    <header class="xm-head"><div><p class="eyebrow">التحصيل</p><h2 id="xmPaymentMethodsTitle">طرق الدفع</h2></div></header>',
        '    <p class="xm-methods-hint">هذه الطرق تظهر عند تسجيل سداد أو بيع جزئي، وتُسجَّل مع كل عملية.</p>',
        '    <section class="xm-method-card">',
        '      <div class="xm-method-card-head"><strong>إضافة طريقة دفع</strong><span>لكل طريقة عملة واحدة فقط</span></div>',
        '      <form id="xmMethodForm" class="xm-method-form" novalidate>',
        '        <label class="xm-field xm-field--wide"><span>اسم الطريقة</span>',
        '          <input id="xmMethodName" type="text" maxlength="40" placeholder="مثال: شام كاش" autocomplete="off"></label>',
        '        <div class="xm-method-fields">',
        '          <label class="xm-field"><span>النوع</span><select id="xmMethodType">',
        '            <option value="cash">نقدي</option>',
        '            <option value="bank">بنك</option>',
        '            <option value="wallet">محفظة إلكترونية</option>',
        '          </select></label>',
        '          <label class="xm-field" id="xmMethodCurrencyField"><span>العملة</span><select id="xmMethodCurrency">',
        '            <option value="primary">$ (الأساسية)</option>',
        '            <option value="secondary">' + escapeHtml(displayCurrency().name) + '</option>',
        '          </select></label>',
        '        </div>',
        '        <button class="xm-primary-pill xm-method-submit" type="submit">',
        '          <i class="fas fa-plus" aria-hidden="true"></i> إضافة الطريقة</button>',
        '      </form>',
        '    </section>',
        '    <p class="xm-error" id="xmMethodError" role="alert"></p>',
        '    <div class="xm-method-list" id="xmMethodList"></div>',
        '    </div>',
        '  </section>',
        '</div>',

        '<div class="modal-backdrop xm-backdrop" id="debtsModal" hidden>',
        '  <section class="modal xm-modal xm-modal--tall" role="dialog" aria-modal="true" aria-labelledby="debtsTitle">',
        '    <button class="close-button" data-xm-close="debtsModal" type="button" aria-label="إغلاق">×</button>',
        '    <header class="xm-head"><div><p class="eyebrow">المطالبات</p><h2 id="debtsTitle">الديون</h2></div></header>',
        '    <div class="xm-body">',
        '    <div class="xm-debt-hero" id="xmDebtHero"></div>',
        '    <div class="xm-debt-list" id="xmDebtList"></div>',
        '    </div>',
        '  </section>',
        '</div>'
    ].join('\n');

    function el(id) {
        return document.getElementById(id);
    }

    function openModal(id) {
        var modal = el(id);
        if (modal) modal.hidden = false;
    }

    function closeModal(id) {
        var modal = el(id);
        if (modal) modal.hidden = true;
    }

    // ------------------------------------------------------------ customers list

    function filteredCustomers() {
        var term = state.search.trim().toLowerCase();
        if (!term) return state.customers;
        return state.customers.filter(function (customer) {
            var haystack = (String(customer.name || '') + ' ' + String(customer.phone || '') + ' ' +
                String(customer.address || '')).toLowerCase();
            return haystack.indexOf(term) !== -1;
        });
    }

    function renderCustomers() {
        var stats = el('xmCustomerStats');
        if (stats) {
            // Totals for debts and settlements belong to the Debts section only;
            // the customer list just says how many customers there are.
            stats.innerHTML = [
                '<div class="xm-stat"><span>زبائن</span><strong>' + state.totals.customersCount + '</strong></div>'
            ].join('');
        }
        var list = el('xmCustomerCards');
        if (!list) return;
        if (!state.customers.length) {
            list.innerHTML = '<div class="xm-empty"><i class="fas fa-users" aria-hidden="true"></i>' +
                '<strong>لا يوجد زبائن بعد</strong><span>أضف أول زبون لتبدأ بربط المبيعات والأديان به.</span></div>';
            return;
        }
        var customers = filteredCustomers();
        if (!customers.length) {
            list.innerHTML = '<div class="xm-empty"><i class="fas fa-magnifying-glass" aria-hidden="true"></i>' +
                '<strong>لا نتائج</strong><span>جرّب اسمًا أو رقم هاتف آخر.</span></div>';
            return;
        }
        list.innerHTML = customers.map(function (customer) {
            var summary = normalizeSummary(customer.summary);
            var debtCodes = CURRENCIES.filter(function (code) { return summary.byCurrency[code].balance > 0.004; });
            var hasDebt = debtCodes.length > 0;
            var meta = [];
            if (customer.phone) meta.push('<span class="xm-chip"><i class="fas fa-phone" aria-hidden="true"></i>' + escapeHtml(customer.phone) + '</span>');
            if (customer.address) meta.push('<span class="xm-chip"><i class="fas fa-location-dot" aria-hidden="true"></i>' + escapeHtml(customer.address) + '</span>');
            return [
                '<article class="xm-card' + (hasDebt ? ' has-debt' : '') + '" data-customer="' + escapeHtml(customer.id) + '" tabindex="0" role="button">',
                '  <div class="xm-card-top">',
                '    <span class="xm-avatar' + (hasDebt ? ' is-debt' : '') + '">' + escapeHtml(initials(customer.name)) + '</span>',
                '    <div class="xm-card-id">',
                '      <h3>' + escapeHtml(customer.name) + '</h3>',
                hasDebt
                    ? debtCodes.map(function (code) {
                        return '<span class="xm-badge is-debt">عليه ' + escapeHtml(amountIn(code, summary.byCurrency[code].balance)) + '</span>';
                    }).join('')
                    : '<span class="xm-badge is-clear">لا دين</span>',
                '    </div>',
                '  </div>',
                meta.length ? '<div class="xm-card-meta">' + meta.join('') + '</div>' : '',
                customer.notes ? '<p class="xm-card-note">' + escapeHtml(customer.notes) + '</p>' : '',
                '  <div class="xm-card-stats">',
                '    <div><span>المشتريات</span><strong>' + currencyLinesHtml(summary, 'purchases') + '</strong></div>',
                '    <div><span>السداد</span><strong class="is-paid">' + currencyLinesHtml(summary, 'paid') + '</strong></div>',
                '    <div><span>الدين</span><strong class="' + (hasDebt ? 'is-debt' : '') + '">' + currencyLinesHtml(summary, 'balance') + '</strong></div>',
                '  </div>',
                '</article>'
            ].join('');
        }).join('');
    }

    function openCustomers() {
        state.search = '';
        var search = el('xmCustomerSearch');
        if (search) search.value = '';
        renderCustomers();
        openModal('customersModal');
    }

    // ------------------------------------------------------------ customer detail

    function openCustomer(id) {
        state.openCustomerId = id;
        state.ledger = [];
        renderCustomerDetail();
        openModal('customerDetailModal');
        loadLedger(id);
    }

    function renderCustomerDetail() {
        var host = el('xmCustomerDetail');
        if (!host) return;
        var customer = state.customers.find(function (entry) { return entry.id === state.openCustomerId; });
        if (!customer) {
            host.innerHTML = '<div class="xm-empty"><strong>الزبون غير موجود</strong><span>ربما حُذف من جهاز آخر.</span></div>';
            return;
        }
        var summary = normalizeSummary(customer.summary);
        var hasDebt = hasAnyDebt(summary);
        var meta = [];
        if (customer.phone) meta.push('<span class="xm-chip"><i class="fas fa-phone" aria-hidden="true"></i>' + escapeHtml(customer.phone) + '</span>');
        if (customer.address) meta.push('<span class="xm-chip"><i class="fas fa-location-dot" aria-hidden="true"></i>' + escapeHtml(customer.address) + '</span>');
        host.innerHTML = [
            '<header class="xm-detail-head">',
            '  <span class="xm-avatar xm-avatar-lg' + (hasDebt ? ' is-debt' : '') + '">' + escapeHtml(initials(customer.name)) + '</span>',
            '  <div class="xm-detail-id">',
            '    <p class="eyebrow">كشف حساب</p>',
            '    <h2 id="xmCustomerDetailName">' + escapeHtml(customer.name) + '</h2>',
            meta.length ? '<div class="xm-card-meta">' + meta.join('') + '</div>' : '',
            '  </div>',
            '</header>',
            customer.notes ? '<p class="xm-detail-note">' + escapeHtml(customer.notes) + '</p>' : '',
            '<div class="xm-detail-stats">',
            '  <div><span>المشتريات</span><strong>' + currencyLinesHtml(summary, 'purchases') + '</strong></div>',
            '  <div><span>السداد</span><strong class="is-paid">' + currencyLinesHtml(summary, 'paid') + '</strong></div>',
            '  <div class="is-strong"><span>الدين المتبقي</span><strong class="' + (hasDebt ? 'is-debt' : '') + '">' + currencyLinesHtml(summary, 'balance') + '</strong></div>',
            '</div>',
            '<p class="xm-oldest" id="xmOldestDebt"' + (hasDebt && summary.oldestDebtAt ? '' : ' hidden') + '>' +
                (hasDebt && summary.oldestDebtAt ? 'أقدم دين قائم منذ ' + formatDay(summary.oldestDebtAt) : '') + '</p>',
            '<div class="xm-actions">',
            hasDebt
                ? '  <button class="xm-action is-primary" data-xm-jump-settle="' + escapeHtml(customer.id) + '" type="button"><i class="fas fa-hand-holding-dollar" aria-hidden="true"></i> تسجيل سداد</button>'
                : '  <button class="xm-action is-primary" type="button" disabled><i class="fas fa-circle-check" aria-hidden="true"></i> لا دين مستحق</button>',
            '  <button class="xm-action" data-xm-opening="' + escapeHtml(customer.id) + '" type="button"><i class="fas fa-clock-rotate-left" aria-hidden="true"></i> إضافة دين</button>',
            '  <button class="xm-action" data-xm-edit="' + escapeHtml(customer.id) + '" type="button"><i class="fas fa-pen" aria-hidden="true"></i> تعديل</button>',
            '  <button class="xm-action" data-xm-export="' + escapeHtml(customer.id) + '" type="button"><i class="fas fa-file-image" aria-hidden="true"></i> تصدير الكشف</button>',
            '  <button class="xm-action is-danger" data-xm-delete="' + escapeHtml(customer.id) + '" type="button"><i class="fas fa-trash" aria-hidden="true"></i> حذف</button>',
            '</div>',
            '<h3 class="xm-section-title">سجل الحركات</h3>',
            '<div class="xm-ledger" id="xmLedger"></div>'
        ].join('');
        renderLedger();
    }

    function renderLedger() {
        var host = el('xmLedger');
        if (!host) return;
        if (state.ledgerLoading) {
            host.innerHTML = '<div class="xm-empty is-compact"><span>جارٍ تحميل السجل…</span></div>';
            return;
        }
        if (!state.ledger.length) {
            host.innerHTML = '<div class="xm-empty is-compact"><i class="fas fa-receipt" aria-hidden="true"></i>' +
                '<span>لا حركات بعد. أول بيع مرتبط بهذا الزبون سيظهر هنا.</span></div>';
            return;
        }
        host.innerHTML = renderLedgerGroups();
        renderOldestDebt();
    }

    // The oldest debt still open is read from the movements themselves, so a debt
    // added later with an older date shows its real date instead of the day it was
    // typed in.
    function renderOldestDebt() {
        var line = el('xmOldestDebt');
        if (!line) return;
        var customer = state.customers.find(function (entry) { return entry.id === state.openCustomerId; });
        if (!customer) return;
        var summary = normalizeSummary(customer.summary);
        if (!hasAnyDebt(summary)) {
            line.hidden = true;
            line.textContent = '';
            return;
        }
        var oldest = 0;
        (state.ledger || []).forEach(function (movement) {
            if (num(movement.balanceDelta) <= 0) return;
            var stamp = num(movement.timestamp);
            if (!stamp) return;
            if (!oldest || stamp < oldest) oldest = stamp;
        });
        if (!oldest) oldest = summary.oldestDebtAt;
        if (!oldest) { line.hidden = true; return; }
        line.hidden = false;
        line.textContent = 'أقدم دين قائم منذ ' + formatDay(oldest);
    }

    function ledgerCardHtml(movement) {
            var kind = movement.kind || 'sale';
            var isPayment = kind === 'payment';
            var isCancel = kind === 'cancel';
            var isOpening = kind === 'opening';
            var isPartial = !isPayment && !isCancel && !isOpening && movement.paymentType === 'partial';
            var label = isOpening ? 'دين'
                : isPayment ? 'سداد'
                : isCancel ? 'إلغاء بيع'
                : isPartial ? 'بيع جزئي'
                : (movement.paymentType === 'debt' ? 'بيع بالدين' : 'بيع نقدي');
            var badgeClass = isOpening ? 'is-debt-sale' : (isPayment ? 'is-payment' : isCancel ? 'is-cancel' : isPartial ? 'is-partial' : (movement.paymentType === 'debt' ? 'is-debt-sale' : 'is-cash-sale'));
            var icon = isOpening ? 'fa-clock-rotate-left' : (isPayment ? 'fa-hand-holding-dollar' : isCancel ? 'fa-rotate-left' : 'fa-cart-shopping');
            var currency = movement.currency === 'secondary' ? 'secondary' : 'primary';

            var items = Array.isArray(movement.items) ? movement.items : [];
            var itemsText = items.map(function (item) {
                var quantity = num(item.quantity);
                var price = isOpening ? num(item.price) : 0;
                return escapeHtml(item.name) + (quantity > 1 ? ' × ' + numberText(quantity) : '') +
                    (price > 0 ? ' (' + escapeHtml(amountIn(currency, price)) + ')' : '');
            }).join(' · ');

            // Amount: what actually changed hands, in the currency it happened in.
            var amountText;
            if (isPayment) {
                amountText = movement.appliedCurrency && movement.appliedCurrency !== currency
                    ? amountIn(movement.receivedCurrency || currency, num(movement.receivedAmount)) +
                      ' = ' + amountIn(movement.appliedCurrency, Math.abs(num(movement.appliedDelta)))
                    : amountIn(currency, num(movement.paidDelta));
            } else {
                amountText = amountIn(currency, Math.abs(num(movement.totalDelta)));
            }

            // Partial sales spell out paid, total and remaining.
            var splitLine = '';
            if (isPartial) {
                var paid = Math.abs(num(movement.paidDelta));
                var total = Math.abs(num(movement.totalDelta));
                var remaining = Math.abs(num(movement.balanceDelta));
                splitLine = '<p class="xm-ledger-split">دُفع <strong>' + escapeHtml(amountIn(currency, paid)) + '</strong>' +
                    ' من أصل <strong>' + escapeHtml(amountIn(currency, total)) + '</strong>' +
                    ' — المتبقي <strong class="is-debt">' + escapeHtml(amountIn(currency, remaining)) + '</strong></p>';
            }

            var kindChip = isOpening && movement.debtKind
                ? '<span class="xm-ledger-chip"><i class="fas fa-' + (movement.debtKind === 'purchases' ? 'bag-shopping' : 'coins') + '" aria-hidden="true"></i>' +
                  (movement.debtKind === 'purchases' ? 'مشتريات' : 'نقدي') + '</span>'
                : '';
            var methodChip = movement.methodName
                ? '<span class="xm-ledger-chip"><i class="fas fa-wallet" aria-hidden="true"></i>' + escapeHtml(movement.methodName) + '</span>'
                : '';
            var invoiceChip = num(movement.invoiceNumber)
                ? '<span class="xm-ledger-chip"><i class="fas fa-file-invoice" aria-hidden="true"></i>فاتورة ' + numberText(num(movement.invoiceNumber)) + '</span>'
                : '';

            var after = movement.balancesAfter || {};
            var balanceText = CURRENCIES.filter(function (code) {
                var value = after[code] !== undefined ? num(after[code]) : (code === currency ? num(movement.balanceAfter) : 0);
                return Math.abs(value) > 0.004;
            }).map(function (code) {
                var value = after[code] !== undefined ? num(after[code]) : num(movement.balanceAfter);
                return '<span>' + escapeHtml(amountIn(code, value)) + '</span>';
            }).join('');
            if (!balanceText) balanceText = '<span>' + escapeHtml(amountIn(currency, 0)) + '</span>';

            return [
                '<article class="xm-ledger-card ' + badgeClass + '">',
                '  <header class="xm-ledger-head">',
                '    <span class="xm-ledger-badge ' + badgeClass + '">' + label + '</span>',
                '    <b class="xm-ledger-amount ' + (isPayment ? 'is-paid' : isCancel ? 'is-muted' : (movement.paymentType === 'cash' ? 'is-cash' : 'is-debt')) + '">' +
                    (isPayment ? '−' : '') + escapeHtml(amountText) + '</b>',
                '  </header>',
                itemsText ? '  <p class="xm-ledger-items">' + itemsText + '</p>' : '',
                splitLine,
                '  <div class="xm-ledger-facts">',
                '    <span class="xm-ledger-when"><i class="fas fa-clock" aria-hidden="true"></i>' + formatDate(movement.timestamp) + '</span>',
                kindChip,
                methodChip,
                invoiceChip,
                '  </div>',
                movement.closesBalance && num(movement.settlementDifference) !== 0
                    ? '  <p class="xm-ledger-note">إقفال الدين بالكامل؛ فرق التقريب ' + escapeHtml(amountIn(movement.appliedCurrency || currency, Math.abs(num(movement.settlementDifference)))) + '</p>'
                    : '',
                movement.note ? '  <p class="xm-ledger-note">' + escapeHtml(movement.note) + '</p>' : '',
                '  <footer class="xm-ledger-foot"><span>الرصيد بعدها</span><strong>' + balanceText + '</strong></footer>',
                ledgerActionsHtml(movement),
                '</article>'
            ].join('');
    }

    // Every movement carries its own controls. A manual debt or a payment is
    // edited and deleted right here; a sale is edited and cancelled in the records
    // screen, where stock, invoice numbering and the drawer are handled together,
    // and a cancellation record has nothing to edit.
    function ledgerActionsHtml(movement) {
        var kind = movement.kind || 'sale';
        var buttons = [];
        if (kind === 'opening' || kind === 'payment') {
            if (kind === 'opening' || !movement.appliedCurrency) {
                buttons.push('<button type="button" class="xm-ledger-action" data-xm-move-edit="' + escapeHtml(movement.id) + '">' +
                    '<i class="fas fa-pen" aria-hidden="true"></i> تعديل</button>');
            }
            buttons.push('<button type="button" class="xm-ledger-action is-danger" data-xm-move-delete="' + escapeHtml(movement.id) + '">' +
                '<i class="fas fa-trash" aria-hidden="true"></i> حذف</button>');
        } else if (kind === 'sale') {
            buttons.push('<button type="button" class="xm-ledger-action" data-xm-move-records="' + escapeHtml(movement.id) + '">' +
                '<i class="fas fa-pen-to-square" aria-hidden="true"></i> تعديل أو إلغاء من السجلات</button>');
        }
        if (!buttons.length) return '';
        return '  <div class="xm-ledger-actions">' + buttons.join('') + '</div>';
    }

    // Movements are grouped into debt cycles: everything since the last full
    // settlement forms the open cycle, and each settled round becomes an
    // archive that can still be opened, viewed and exported.
    function ledgerCycles(movements) {
        var cycles = [];
        var current = null;
        movements.slice().reverse().forEach(function (movement) {
            if (isCashSaleMovement(movement)) return;
            if (!current) {
                current = { number: cycles.length + 1, movements: [], openedAt: num(movement.timestamp), closedAt: null };
            }
            current.movements.push(movement);
            var after = movement.balancesAfter || {};
            var remaining = num(after.primary) + num(after.secondary);
            if (Math.abs(remaining) < 0.004) {
                current.closedAt = num(movement.timestamp);
                cycles.push(current);
                current = null;
            }
        });
        if (current) cycles.push(current);
        return cycles;
    }

    function isCashSaleMovement(movement) {
        var kind = movement.kind || 'sale';
        if (kind !== 'sale' && kind !== 'cancel') return false;
        return movement.paymentType === 'cash';
    }

    function cycleHeaderHtml(cycle) {
        var open = !cycle.closedAt;
        return '<header class="xm-cycle-head">' +
            '<div><strong>دورة ' + numberText(cycle.number) + (open ? ' — جارية' : ' — مغلقة') + '</strong>' +
            '<span>' + formatDay(cycle.openedAt) + (cycle.closedAt ? ' ← ' + formatDay(cycle.closedAt) : '') +
            ' · ' + numberText(cycle.movements.length) + ' حركة</span></div>' +
            '<button type="button" class="xm-cycle-toggle" data-xm-cycle-toggle="' + numberText(cycle.number) + '">' +
            (open ? 'إخفاء' : 'عرض') + '</button>' +
            '<button type="button" class="xm-cycle-toggle" data-xm-cycle-export="' + numberText(cycle.number) + '">تصدير</button></header>';
    }

    function renderLedgerGroups() {
        var cycles = ledgerCycles(state.ledger);
        var cash = state.ledger.filter(isCashSaleMovement);
        var html = [];
        cycles.slice().reverse().forEach(function (cycle) {
            var open = !cycle.closedAt;
            html.push('<section class="xm-cycle' + (open ? ' is-open' : ' is-archived') + '" data-xm-cycle="' + numberText(cycle.number) + '">');
            html.push(cycleHeaderHtml(cycle));
            html.push('<div class="xm-cycle-body"' + (open ? '' : ' hidden') + '>');
            html.push(cycle.movements.slice().reverse().map(ledgerCardHtml).join(''));
            html.push('</div></section>');
        });
        if (cash.length) {
            html.push('<section class="xm-cycle is-cash"><header class="xm-cycle-head"><div><strong>حركات نقدية</strong>' +
                '<span>' + numberText(cash.length) + ' حركة — خارج دورات الدين</span></div></header>' +
                '<div class="xm-cycle-body">' + cash.map(ledgerCardHtml).join('') + '</div></section>');
        }
        return html.join('');
    }

    // One line per debt cycle inside the Debts section, so a single card can be
    // inspected and exported without opening the customer account.
    function cycleRemainingText(cycle) {
        var last = cycle.movements[cycle.movements.length - 1];
        var after = (last && last.balancesAfter) || {};
        var parts = CURRENCIES.filter(function (code) {
            return Math.abs(num(after[code])) > 0.004;
        }).map(function (code) { return amountIn(code, num(after[code])); });
        return parts.length ? parts.join(' · ') : 'مسدَّدة';
    }

    async function toggleDebtCycles(customerId) {
        var host = el('xmDebtCycles_' + customerId);
        if (!host) return;
        if (!host.hidden) { host.hidden = true; return; }
        host.hidden = false;
        if (host.dataset.loaded === '1') return;
        host.innerHTML = '<div class="xm-empty is-compact"><span>جارٍ تحميل الدورات…</span></div>';
        try {
            var movements = await fetchMovements(customerId);
            var cycles = ledgerCycles(movements);
            host.innerHTML = cycles.length
                ? cycles.slice().reverse().map(function (cycle) {
                    return '<div class="xm-cycle-row">' +
                        '<div><strong>دورة ' + numberText(cycle.number) + (cycle.closedAt ? ' — مغلقة' : ' — جارية') + '</strong>' +
                        '<span>' + formatDay(cycle.openedAt) + (cycle.closedAt ? ' ← ' + formatDay(cycle.closedAt) : '') +
                        ' · ' + numberText(cycle.movements.length) + ' حركة</span></div>' +
                        '<div class="xm-debt-actions"><span class="xm-cycle-amount">' + cycleRemainingText(cycle) + '</span>' +
                        '<button type="button" class="xm-debt-export" data-xm-cycle-export="' + numberText(cycle.number) + '" data-xm-cycle-customer="' + escapeHtml(customerId) + '">تصدير</button></div>' +
                        '</div>';
                }).join('')
                : '<div class="xm-empty is-compact"><span>لا دورات دين لهذا الزبون.</span></div>';
            host.dataset.loaded = '1';
        } catch (error) {
            host.innerHTML = '<div class="xm-empty is-compact"><span>تعذر تحميل الدورات.</span></div>';
        }
    }

    // ------------------------------------------------------------ debts

    function renderDebts() {
        var hero = el('xmDebtHero');
        if (hero) {
            hero.innerHTML = [
                '<div class="xm-debt-total"><span>إجمالي الديون</span><strong>' +
                    CURRENCIES.filter(function (code) { return state.totals.debt[code] > 0.004; })
                        .map(function (code) { return '<span class="xm-debt-line">' + escapeHtml(amountIn(code, state.totals.debt[code])) + '</span>'; }).join('') +
                    (state.totals.debt.primary > 0.004 || state.totals.debt.secondary > 0.004 ? '' : '<span class="xm-debt-line">0 $</span>') + '</strong></div>',
                '<div class="xm-debt-split">',
                '  <div><span>المسدَّد</span><strong class="is-paid">' +
                    CURRENCIES.filter(function (code) { return state.totals.paid[code] > 0.004; })
                        .map(function (code) { return '<span class="xm-debt-line">' + escapeHtml(amountIn(code, state.totals.paid[code])) + '</span>'; }).join('') +
                    (state.totals.paid.primary > 0.004 || state.totals.paid.secondary > 0.004 ? '' : '<span class="xm-debt-line">0 $</span>') + '</strong></div>',
                '  <div><span>المدينون</span><strong>' + state.totals.debtorsCount + '</strong></div>',
                '</div>'
            ].join('');
        }
        var list = el('xmDebtList');
        if (!list) return;
        var debtors = state.customers.filter(function (customer) {
            return hasAnyDebt(customer.summary);
        }).sort(function (a, b) {
            var first = normalizeSummary(a.summary).byCurrency;
            var second = normalizeSummary(b.summary).byCurrency;
            return (second.primary.balance + second.secondary.balance) - (first.primary.balance + first.secondary.balance);
        });
        if (!debtors.length) {
            list.innerHTML = '<div class="xm-empty"><i class="fas fa-circle-check" aria-hidden="true"></i>' +
                '<strong>لا ديون قائمة</strong><span>كل الحسابات مسددة.</span></div>';
            return;
        }
        list.innerHTML = debtors.map(function (customer) {
            var summary = normalizeSummary(customer.summary);
            return [
                '<article class="xm-debt-row">',
                '  <span class="xm-avatar is-debt">' + escapeHtml(initials(customer.name)) + '</span>',
                '  <div class="xm-debt-body">',
                '    <strong>' + escapeHtml(customer.name) + '</strong>',
                '    <span class="xm-debt-since">' + (summary.oldestDebtAt ? 'منذ ' + formatDay(summary.oldestDebtAt) : 'دين قائم') + '</span>',
                '  </div>',
                '  <div class="xm-debt-amount">' + currencyLinesHtml(summary, 'balance') + '</div>',
                '  <div class="xm-debt-actions">',
                '    <button class="xm-debt-pay" data-xm-pay="' + escapeHtml(customer.id) + '" type="button">سداد</button>',
                '    <button class="xm-debt-export" data-xm-export-debt="' + escapeHtml(customer.id) + '" type="button">كشف الديون</button>',
                '    <button class="xm-debt-export" data-xm-debt-cycles="' + escapeHtml(customer.id) + '" type="button">الدورات</button>',
                '  </div>',
                '</article>',
                '<div class="xm-debt-cycles" id="xmDebtCycles_' + escapeHtml(customer.id) + '" hidden></div>'
            ].join('');
        }).join('');
    }

    // ------------------------------------------------------------ forms

    function openCustomerForm(customer) {
        state.pendingDeleteId = '';
        var form = el('xmCustomerForm');
        if (!form) return;
        form.reset();
        el('xmCustomerError').textContent = '';
        form.dataset.customerId = customer ? customer.id : '';
        el('xmCustomerFormTitle').textContent = customer ? 'تعديل بيانات الزبون' : 'زبون جديد';
        if (customer) {
            el('xmCustomerName').value = customer.name || '';
            el('xmCustomerPhone').value = customer.phone || '';
            el('xmCustomerAddress').value = customer.address || '';
            el('xmCustomerNotes').value = customer.notes || '';
        }
        openModal('xmCustomerFormModal');
        window.setTimeout(function () { el('xmCustomerName').focus(); }, 60);
    }

    function paymentFormCurrency() {
        var settings = displayCurrency();
        return state.paymentCurrency === 'secondary' && settings.enabled ? 'secondary' : 'primary';
    }

    // Amounts shown inside the payment form are whole numbers in the secondary
    // currency and two decimals in the primary one, so the user never sees a
    // conversion artefact such as 4999.9999999.
    function paymentInputAmount(balance, currency) {
        // The stored balance is already in its own currency: never convert it
        // here, or a ل.س debt would be pre-filled as balance x rate.
        var value = num(balance);
        return currency === 'secondary' ? String(Math.round(value)) : String(Math.round(value * 100) / 100);
    }

    // The balance the payment form is working on: the debt of the currency the
    // form is set to, not the legacy single total.
    function paymentBalance(customer) {
        if (!customer) return 0;
        var summary = normalizeSummary(customer.summary);
        return summary.byCurrency[paymentFormCurrency()].balance;
    }

    function paymentAmountInPrimary() {
        var amount = round2(num(el('xmPaymentAmount').value));
        return amount;
    }

    function renderQuickAmounts(balance) {
        var quick = el('xmQuickAmounts');
        if (!quick) return;
        var currency = paymentFormCurrency();
        var factor = 1;
        var unit = currencyUnit(currency);
        if (!(balance > 0)) { quick.innerHTML = ''; return; }
        quick.innerHTML =
            '<button type="button" data-xm-amount="' + round2(balance * factor) + '">كامل الدين (' + numberText(round2(balance * factor)) + ' ' + escapeHtml(unit) + ')</button>' +
            '<button type="button" data-xm-amount="' + round2(balance * factor / 2) + '">النصف</button>' +
            '<button type="button" class="is-settle" data-xm-settle="1">سداد كامل المتبقي</button>';
        var hint = el('xmSettleHint');
        if (hint) {
            hint.hidden = !state.settleRemainder;
            hint.textContent = state.settleRemainder
                ? 'سيُقفل الدين بالكامل (' + numberText(balance) + ' ' + escapeHtml(currencyUnit(paymentFormCurrency())) + ') ويُسجَّل فرق التقريب.'
                : '';
        }
    }

    function renderPaymentForm() {
        var methodSelect = el('xmPaymentMethod');
        if (methodSelect) renderMethodOptions(methodSelect);
        var toggle = el('xmPaymentCurrencyToggle');
        var label = el('xmPaymentCurrencyLabel');
        var settings = displayCurrency();
        var current = paymentFormCurrency();
        if (toggle) toggle.hidden = !settings.enabled;
        if (label) label.textContent = current === 'secondary' ? settings.name : '$';
        var customerId = el('xmPaymentForm') ? el('xmPaymentForm').dataset.customerId : '';
        var customer = state.customers.find(function (entry) { return entry.id === customerId; });
        if (customer) renderQuickAmounts(paymentBalance(customer));
    }

    // A debt from the paper notebook: it belongs to the customer's balance from
    // before the app existed. It is a movement with no sale and no drawer behind it,
    // so it raises the balance and the debts total, and never shows up as revenue,
    // profit or treasury money.
    function openingFormCurrency() {
        var settings = displayCurrency();
        return state.openingCurrency === 'secondary' && settings.enabled ? 'secondary' : 'primary';
    }

    function renderOpeningForm() {
        var toggle = el('xmOpeningCurrencyToggle');
        var label = el('xmOpeningCurrencyLabel');
        var unit = el('xmOpeningAmountUnit');
        var settings = displayCurrency();
        var current = openingFormCurrency();
        if (toggle) toggle.hidden = !settings.enabled;
        if (label) label.textContent = current === 'secondary' ? settings.name : '$';
        if (unit) unit.textContent = currencyUnit(current);
    }

    function renderOpeningKindHint() {
        var hint = el('xmOpeningKindHint');
        if (!hint) return;
        hint.textContent = state.openingKind === 'purchases'
            ? 'بضاعة أخذها الزبون بالدين. أضف الأصناف وأسعارها.'
            : 'مبلغ أقرضته للزبون.';
    }

    function openingItemsTotal() {
        return round2(state.openingItems.reduce(function (sum, item) {
            return sum + Math.max(0, num(item.price) || 0);
        }, 0));
    }

    function renderOpeningItems() {
        var host = el('xmOpeningItems');
        var rows = el('xmOpeningItemRows');
        var total = el('xmOpeningItemsTotal');
        var purchases = state.openingKind === 'purchases';
        if (host) host.hidden = !purchases;
        if (!purchases) return;
        if (!state.openingItems.length) state.openingItems = [{ name: '', price: '' }];
        if (rows) {
            rows.innerHTML = state.openingItems.map(function (item, index) {
                return '<div class="xm-item-row">' +
                    '<input class="xm-item-name" data-item-name="' + index + '" type="text" maxlength="80" ' +
                        'placeholder="اسم الصنف" value="' + escapeHtml(item.name || '') + '" autocomplete="off">' +
                    '<input class="xm-item-price" data-item-price="' + index + '" type="number" min="0" step="0.01" ' +
                        'inputmode="decimal" dir="ltr" placeholder="0" value="' + escapeHtml(item.price === 0 || item.price ? String(item.price) : '') + '">' +
                    '<button type="button" class="xm-item-remove" data-xm-remove-item="' + index + '" aria-label="حذف الصنف">×</button>' +
                    '</div>';
            }).join('');
        }
        var sum = openingItemsTotal();
        if (total) total.textContent = sum > 0 ? amountIn(openingFormCurrency(), sum) : '';
        var amount = el('xmOpeningAmount');
        if (amount && sum > 0) amount.value = String(sum);
    }

    function renderOpeningKind() {
        var group = el('xmOpeningKinds');
        if (group) {
            Array.prototype.forEach.call(group.querySelectorAll('[data-xm-debt-kind]'), function (button) {
                var active = button.getAttribute('data-xm-debt-kind') === state.openingKind;
                button.classList.toggle('is-active', active);
                button.setAttribute('aria-pressed', active ? 'true' : 'false');
            });
        }
        renderOpeningKindHint();
        renderOpeningItems();
    }

    function readOpeningItems() {
        var rows = el('xmOpeningItemRows');
        if (!rows) return [];
        return state.openingItems.map(function (item) {
            return { name: String(item.name || '').trim(), price: round2(num(item.price)) };
        }).filter(function (item) {
            return item.name || item.price > 0;
        });
    }

    function openOpening(customerId) {
        var customer = state.customers.find(function (entry) { return entry.id === customerId; });
        if (!customer) return;
        var form = el('xmOpeningForm');
        form.reset();
        form.dataset.customerId = customerId;
        el('xmOpeningError').textContent = '';
        el('xmOpeningCustomer').textContent = customer.name;
        el('xmOpeningDate').value = new Date().toISOString().slice(0, 10);
        state.openingCurrency = displayCurrency().enabled ? 'secondary' : 'primary';
        state.openingKind = 'cash';
        state.openingItems = [];
        renderOpeningForm();
        renderOpeningKind();
        openModal('xmOpeningModal');
        window.setTimeout(function () { el('xmOpeningAmount').focus(); }, 60);
    }

    function openingTimestamp() {
        var value = el('xmOpeningDate').value;
        if (!value) return Date.now();
        var today = new Date().toISOString().slice(0, 10);
        if (value === today) return Date.now();
        var parsed = Date.parse(value + 'T12:00:00');
        return Number.isFinite(parsed) ? parsed : Date.now();
    }

    async function recordOpeningDebt(customerId, amount, note, timestamp, options) {
        var opts = options || {};
        var settings = displayCurrency();
        var currency = opts.currency === 'secondary' && settings.enabled ? 'secondary' : 'primary';
        var debtKind = opts.debtKind === 'purchases' ? 'purchases' : 'cash';
        var items = debtKind === 'purchases' ? (Array.isArray(opts.items) ? opts.items : []) : [];
        var itemsTotal = round2(items.reduce(function (sum, item) { return sum + Math.max(0, num(item.price) || 0); }, 0));
        var value = roundAmount(currency, round2(itemsTotal > 0 ? itemsTotal : amount));
        if (!customerId) throw new Error('اختر الزبون أولًا.');
        if (!(value > 0)) throw new Error('أدخل مبلغًا أكبر من صفر.');
        var customer = state.customers.find(function (entry) { return entry.id === customerId; });
        if (!customer) throw new Error('الزبون غير موجود.');
        var context = ctx();
        if (context && context.recordActivity) {
            try {
                await context.recordActivity('created', 'customerDebt', customerId,
                    'دين ' + (debtKind === 'purchases' ? 'مشتريات' : 'نقدي') + ' على «' + customer.name + '» — ' + amountIn(currency, value), null, {
                        customerId: customerId,
                        currency: currency,
                        amount: value
                    });
            } catch (logError) {
                console.error('Opening debt saved but the operations log entry failed:', logError);
            }
        }
        await applyMovement({
            id: newId('opn_'),
            customerId: customerId,
            kind: 'opening',
            type: 'openingDebt',
            debtKind: debtKind,
            items: items,
            // both debt types are reference-only by decision: they change the
            // customer's balance and the debts total, and never the treasury or the
            // sales analytics
            currency: currency,
            totalDelta: value,
            paidDelta: 0,
            balanceDelta: value,
            paymentType: 'debt',
            methodId: '',
            methodName: '',
            note: String(note || '').trim(),
            timestamp: num(timestamp) || Date.now(),
            createdAt: Date.now()
        });
    }

    // ------------------------------------------------------ movement editing

    function movementById(id) {
        return (state.ledger || []).filter(function (entry) { return entry.id === id; })[0] || null;
    }

    function moveEditTimestamp() {
        var value = el('xmMoveDate').value;
        if (!value) return Date.now();
        var today = new Date().toISOString().slice(0, 10);
        if (value === today) return Date.now();
        var parsed = Date.parse(value + 'T12:00:00');
        return Number.isFinite(parsed) ? parsed : Date.now();
    }

    function moveItemRowsHtml(items) {
        var rows = items && items.length ? items : [{ name: '', price: '' }];
        return rows.map(function (item, index) {
            return '<div class="xm-item-row">' +
                '<input type="text" class="xm-item-name" data-move-item-name="' + index + '" maxlength="80" placeholder="اسم الصنف" ' +
                    'value="' + escapeHtml(item.name || '') + '" autocomplete="off">' +
                '<input type="number" class="xm-item-price" data-move-item-price="' + index + '" min="0" step="0.01" ' +
                    'inputmode="decimal" dir="ltr" placeholder="0" value="' + escapeHtml(item.price === 0 || item.price ? String(item.price) : '') + '">' +
                '<button type="button" class="xm-item-remove" data-move-item-remove="' + index + '" aria-label="حذف الصنف">×</button>' +
                '</div>';
        }).join('');
    }

    function renderMoveEditItems() {
        var section = el('xmMoveItemsSection');
        if (section) section.hidden = state.moveEditKind !== 'purchases';
        var host = el('xmMoveItemRows');
        if (host && state.moveEditKind === 'purchases') host.innerHTML = moveItemRowsHtml(state.moveEditItems);
        var total = el('xmMoveItemsTotal');
        if (total) {
            var sum = round2(state.moveEditItems.reduce(function (acc, item) { return acc + Math.max(0, num(item.price) || 0); }, 0));
            total.textContent = sum > 0 ? amountIn(state.moveEditCurrency === 'secondary' ? 'secondary' : 'primary', sum) : '';
            if (sum > 0 && el('xmMoveAmount')) el('xmMoveAmount').value = String(sum);
        }
        var group = el('xmMoveKinds');
        if (group) {
            Array.prototype.forEach.call(group.querySelectorAll('[data-move-kind]'), function (button) {
                var active = button.getAttribute('data-move-kind') === state.moveEditKind;
                button.classList.toggle('is-active', active);
                button.setAttribute('aria-pressed', active ? 'true' : 'false');
            });
        }
    }

    function openMoveEdit(movementId) {
        var movement = movementById(movementId);
        if (!movement) return;
        var customer = state.customers.filter(function (entry) { return entry.id === state.openCustomerId; })[0];
        var kind = movement.kind || 'sale';
        var currency = movement.currency === 'secondary' ? 'secondary' : 'primary';
        var unit = currencyUnit(currency);
        state.moveEditId = movementId;
        state.moveEditCurrency = currency;
        state.moveEditKind = movement.debtKind === 'purchases' ? 'purchases' : 'cash';
        state.moveEditItems = Array.isArray(movement.items) && movement.items.length
            ? movement.items.map(function (item) { return { name: item.name || '', price: item.price || '' }; })
            : [{ name: '', price: '' }];
        var when = new Date(num(movement.timestamp) || Date.now());
        var dateValue = when.getFullYear() + '-' + String(when.getMonth() + 1).padStart(2, '0') + '-' + String(when.getDate()).padStart(2, '0');
        var isPayment = kind === 'payment';
        var title = el('xmMoveEditTitle');
        if (title) title.textContent = isPayment ? 'تعديل سداد' : 'تعديل دين';
        var who = el('xmMoveEditCustomer');
        if (who) who.textContent = customer ? customer.name : '';
        var body = el('xmMoveEditBody');
        if (!body) return;
        var html = [];
        html.push('<form id="xmMoveEditForm" class="xm-form" novalidate>');
        if (!isPayment) {
            html.push('  <section class="xm-form-section">');
            html.push('    <span class="xm-form-label">نوع الدين</span>');
            html.push('    <div class="xm-opening-kinds" id="xmMoveKinds" role="group" aria-label="نوع الدين">');
            html.push('      <button type="button" data-move-kind="cash">نقدي</button>');
            html.push('      <button type="button" data-move-kind="purchases">مشتريات</button>');
            html.push('    </div>');
            html.push('  </section>');
        }
        html.push('  <section class="xm-form-section">');
        html.push('    <label class="xm-form-label" for="xmMoveAmount">المبلغ <span class="xm-form-unit">' + escapeHtml(unit) + '</span></label>');
        html.push('    <input id="xmMoveAmount" type="number" min="0" step="0.01" inputmode="decimal" dir="ltr" ' +
            'value="' + escapeHtml(String(isPayment ? Math.abs(num(movement.paidDelta)) : Math.abs(num(movement.totalDelta)))) + '" required>');
        html.push('  </section>');
        if (!isPayment) {
            html.push('  <section class="xm-form-section" id="xmMoveItemsSection">');
            html.push('    <div class="xm-form-section-head"><span class="xm-form-label">الأصناف</span><span id="xmMoveItemsTotal" class="xm-form-unit"></span></div>');
            html.push('    <div id="xmMoveItemRows" class="xm-item-rows"></div>');
            html.push('    <button type="button" class="xm-item-add" id="xmMoveAddItem"><i class="fas fa-plus" aria-hidden="true"></i> إضافة صنف</button>');
            html.push('  </section>');
        }
        if (isPayment) {
            html.push('  <section class="xm-form-section">');
            html.push('    <label class="xm-form-label" for="xmMoveMethod">طريقة الدفع</label>');
            html.push('    <select id="xmMoveMethod"></select>');
            html.push('  </section>');
        }
        html.push('  <section class="xm-form-section">');
        html.push('    <label class="xm-form-label" for="xmMoveDate">التاريخ</label>');
        html.push('    <input id="xmMoveDate" type="date" value="' + dateValue + '">');
        html.push('    <label class="xm-form-label" for="xmMoveNote">ملاحظة <span class="xm-form-unit">اختياري</span></label>');
        html.push('    <input id="xmMoveNote" type="text" maxlength="200" value="' + escapeHtml(movement.note || '') + '" autocomplete="off">');
        html.push('  </section>');
        html.push('  <p class="xm-error" id="xmMoveError" role="alert"></p>');
        html.push('  <div class="xm-form-actions"><button class="primary-button" type="submit">حفظ التعديل</button></div>');
        html.push('</form>');
        body.innerHTML = html.join('');
        if (isPayment && el('xmMoveMethod')) {
            renderMethodOptions(el('xmMoveMethod'), movement.methodId || defaultPaymentMethodId(), currency);
        }
        renderMoveEditItems();
        openModal('xmMoveEditModal');
    }

    function readMoveItems() {
        return (state.moveEditItems || []).map(function (item) {
            return { name: String(item.name || '').trim(), price: round2(num(item.price)) };
        }).filter(function (item) { return item.name || item.price > 0; });
    }

    async function saveMoveEdit(event) {
        if (event) event.preventDefault();
        var movement = movementById(state.moveEditId);
        var error = el('xmMoveError');
        if (error) error.textContent = '';
        if (!movement) return;
        var form = el('xmMoveEditForm');
        var button = form ? form.querySelector('button[type="submit"]') : null;
        if (button) button.disabled = true;
        var currency = state.moveEditCurrency === 'secondary' ? 'secondary' : 'primary';
        try {
            if ((movement.kind || '') === 'opening') {
                var items = state.moveEditKind === 'purchases' ? readMoveItems() : [];
                var itemsTotal = round2(items.reduce(function (acc, item) { return acc + Math.max(0, num(item.price) || 0); }, 0));
                var amount = itemsTotal > 0 ? itemsTotal : num(el('xmMoveAmount').value);
                if (!(amount > 0)) throw new Error('أدخل مبلغًا أكبر من صفر.');
                var value = roundAmount(currency, round2(amount));
                await applyMovement(Object.assign({}, movement, {
                    debtKind: state.moveEditKind,
                    items: items,
                    totalDelta: value,
                    paidDelta: 0,
                    balanceDelta: value,
                    timestamp: moveEditTimestamp(),
                    note: String(el('xmMoveNote').value || '').trim(),
                    updatedAt: Date.now()
                }));
                await auditAction('updated', 'customerDebt', movement.customerId, 'تعديل دين — ' + amountIn(currency, value));
            } else {
                var after = movement.balancesAfter || {};
                var balanceAfter = after[currency] !== undefined ? num(after[currency]) : num(movement.balanceAfter);
                var balanceBefore = round2(balanceAfter - num(movement.balanceDelta));
                var paid = roundAmount(currency, round2(num(el('xmMoveAmount').value)));
                if (!(paid > 0)) throw new Error('أدخل مبلغًا أكبر من صفر.');
                if (paid > balanceBefore + 0.005) {
                    throw new Error('المبلغ أكبر من الدين المتبقي قبل هذا السداد (' + amountIn(currency, balanceBefore) + ').');
                }
                var methodId = el('xmMoveMethod') ? el('xmMoveMethod').value : movement.methodId;
                await applyMovement(Object.assign({}, movement, {
                    totalDelta: 0,
                    paidDelta: paid,
                    balanceDelta: -paid,
                    closesBalance: false,
                    settlementDifference: 0,
                    methodId: methodId,
                    methodName: paymentMethodName(methodId),
                    timestamp: moveEditTimestamp(),
                    note: String(el('xmMoveNote').value || '').trim(),
                    updatedAt: Date.now()
                }));
                await auditAction('updated', 'customerPayment', movement.customerId, 'تعديل سداد — ' + amountIn(currency, paid));
            }
            closeModal('xmMoveEditModal');
            notify('تم حفظ التعديل.');
            if (state.openCustomerId) loadLedger(state.openCustomerId);
        } catch (editError) {
            if (error) error.textContent = editError && editError.message ? editError.message : 'تعذر حفظ التعديل.';
        } finally {
            if (button) button.disabled = false;
        }
    }

    async function deleteMovement(movementId) {
        var movement = movementById(movementId);
        if (!movement) return;
        var isPayment = (movement.kind || '') === 'payment';
        var question = isPayment
            ? 'حذف هذا السداد نهائيًا؟ سيُعاد الدين إلى رصيد الزبون.'
            : 'حذف هذا الدين نهائيًا من حساب الزبون؟';
        if (!window.confirm(question)) return;
        try {
            await removeMovement(movementId);
            await auditAction('deleted', isPayment ? 'customerPayment' : 'customerDebt', movement.customerId,
                'حذف ' + (isPayment ? 'سداد' : 'دين'));
            notify('تم حذف الحركة.');
            if (state.openCustomerId) loadLedger(state.openCustomerId);
        } catch (error) {
            notify(error && error.message ? error.message : 'تعذر حذف الحركة.');
        }
    }

    function openRecordsForMovement() {
        closeModal('xmMoveEditModal');
        closeModal('customerDetailModal');
        closeModal('customersModal');
        var button = el('recordsButton');
        if (button) button.click();
    }

    function openPayment(customerId) {
        var customer = state.customers.find(function (entry) { return entry.id === customerId; });
        if (!customer) return;
        var summary = normalizeSummary(customer.summary);
        var form = el('xmPaymentForm');
        form.reset();
        form.dataset.customerId = customerId;
        el('xmPaymentError').textContent = '';
        var debtCodes = CURRENCIES.filter(function (code) { return summary.byCurrency[code].balance > 0.004; });
        el('xmPaymentCustomer').textContent = customer.name + (debtCodes.length
            ? ' · الدين الحالي ' + debtCodes.map(function (code) { return amountIn(code, summary.byCurrency[code].balance); }).join(' + ')
            : ' · لا دين');
        el('xmPaymentDate').value = new Date().toISOString().slice(0, 10);
        var settings = displayCurrency();
        // Open on the currency that actually carries the debt; fall back to the
        // secondary currency when it is enabled and both are empty.
        var owedSecondary = summary.byCurrency.secondary.balance > 0.004;
        var owedPrimary = summary.byCurrency.primary.balance > 0.004;
        if (owedSecondary) state.paymentCurrency = 'secondary';
        else if (owedPrimary) state.paymentCurrency = 'primary';
        else state.paymentCurrency = settings.enabled ? 'secondary' : 'primary';
        state.settleRemainder = false;
        renderPaymentForm();
        var openingBalance = summary.byCurrency[state.paymentCurrency].balance;
        el('xmPaymentAmount').value = openingBalance > 0
            ? paymentInputAmount(openingBalance, state.paymentCurrency) : '';
        openModal('xmPaymentModal');
        window.setTimeout(function () { el('xmPaymentAmount').focus(); }, 60);
    }

    function paymentTimestamp() {
        var value = el('xmPaymentDate').value;
        if (!value) return Date.now();
        var today = new Date().toISOString().slice(0, 10);
        if (value === today) return Date.now();
        var parsed = Date.parse(value + 'T12:00:00');
        return Number.isFinite(parsed) ? parsed : Date.now();
    }

    function statementText(customer) {
        var summary = normalizeSummary(customer.summary);
        var lines = [];
        lines.push('كشف حساب — ' + customer.name);
        if (customer.phone) lines.push('الهاتف: ' + customer.phone);
        activeCurrencies(summary).forEach(function (code) {
            var row = summary.byCurrency[code];
            lines.push('المشتريات (' + currencyUnit(code) + '): ' + amountIn(code, row.purchases));
            lines.push('السداد (' + currencyUnit(code) + '): ' + amountIn(code, row.paid));
            lines.push('الدين المتبقي (' + currencyUnit(code) + '): ' + amountIn(code, row.balance));
        });
        if (hasAnyDebt(summary) && summary.oldestDebtAt) lines.push('أقدم دين قائم: ' + formatDay(summary.oldestDebtAt));
        lines.push('');
        lines.push('الحركات:');
        state.ledger.slice().reverse().forEach(function (movement) {
            var isPayment = movement.kind === 'payment';
            var isCancel = movement.kind === 'cancel';
            var label = movement.kind === 'opening' ? 'دين'
                : isPayment ? 'سداد' : isCancel ? 'إلغاء بيع' : (movement.paymentType === 'partial' ? 'بيع جزئي' : (movement.paymentType === 'debt' ? 'بيع بالدين' : 'بيع نقدي'));
            var amount = isPayment ? num(movement.paidDelta) : num(movement.totalDelta);
            lines.push('• ' + formatDay(movement.timestamp) + ' — ' + label + ': ' + money(amount) +
                ' — الرصيد: ' + money(num(movement.balanceAfter)));
        });
        return lines.join('\n');
    }

    // ------------------------------------------------------- statement image

    // Statement numbers live beside the invoice counter, in the sales
    // collection's bookkeeping docs, so they share the same permission model.
    var COUNTERS = 'sales';
    var STATEMENT_COUNTER = '_meta_statement_counter';

    // Statement numbers come from their own counter: sequential, never reused,
    // and independent from invoice numbers.
    function reserveStatementNumber() {
        var db = database();
        var ref = collection(COUNTERS).doc(STATEMENT_COUNTER);
        return db.runTransaction(function (transaction) {
            return transaction.get(ref).then(function (snapshot) {
                var data = snapshot.exists ? snapshot.data() || {} : {};
                var current = Number(data.statementCounter);
                if (!Number.isSafeInteger(current) || current < 0) current = 0;
                var next = current + 1;
                if (!Number.isSafeInteger(next)) throw new Error('وصل عداد أرقام الكشوف إلى الحد الأقصى.');
                transaction.set(ref, { statementCounter: next, updatedAt: Date.now() }, { merge: true });
                return next;
            });
        });
    }

    function statementItemsText(movement) {
        var items = Array.isArray(movement.items) ? movement.items : [];
        return items.map(function (item) {
            var quantity = num(item.quantity);
            return String(item.name || 'صنف') + (quantity > 1 ? ' × ' + numberText(quantity) : '');
        }).join(' · ');
    }

    function statementMovementRow(movement) {
        var isPayment = movement.kind === 'payment';
        var isCancel = movement.kind === 'cancel';
        var currency = movement.currency === 'secondary' ? 'secondary' : 'primary';
        var label = movement.kind === 'opening'
            ? 'دين'
            : isPayment
                ? 'سداد'
                : isCancel
                    ? 'إلغاء بيع'
                    : (movement.paymentType === 'partial' ? 'بيع جزئي' : (movement.paymentType === 'debt' ? 'بيع بالدين' : 'بيع نقدي'));
        var items = statementItemsText(movement);
        var detail = items ? label + ' — ' + items : label;
        if (isPayment && movement.appliedCurrency && movement.appliedCurrency !== currency) {
            detail += ' (' + amountIn(movement.receivedCurrency || currency, num(movement.receivedAmount)) +
                ' = ' + amountIn(movement.appliedCurrency, Math.abs(num(movement.appliedDelta))) + ')';
        }
        var amount = isPayment
            ? '−' + amountIn(movement.receivedCurrency || currency, num(movement.receivedAmount) || num(movement.paidDelta))
            : (isCancel ? '−' : '') + amountIn(currency, Math.abs(num(movement.totalDelta)));
        var after = movement.balancesAfter || {};
        // The running balance is shown in the movement's own currency; the other
        // currency is added only when this movement actually touched it.
        var codes = [currency];
        var touched = movement.appliedCurrency || movement.receivedCurrency;
        if (touched && touched !== currency && CURRENCIES.indexOf(touched) !== -1) codes.push(touched);
        var balance = codes.map(function (code) {
            var value = after[code] !== undefined ? num(after[code]) : (code === currency ? num(movement.balanceAfter) : 0);
            return amountIn(code, value);
        }).join(' · ');
        return {
            date: formatDate(movement.timestamp),
            detail: detail,
            amount: amount,
            method: movement.methodName || '—',
            balance: balance || amountIn(currency, 0)
        };
    }

    // Summary for a partial document (one cycle, or debts only) must be
    // computed from the movements that document actually contains.
    function summaryRowsFromMovements(movements) {
        var purchases = { primary: 0, secondary: 0 };
        var paid = { primary: 0, secondary: 0 };
        var last = { primary: 0, secondary: 0 };
        movements.forEach(function (movement) {
            var currency = movement.currency === 'secondary' ? 'secondary' : 'primary';
            var kind = movement.kind || 'sale';
            if (kind === 'sale') {
                purchases[currency] += num(movement.totalDelta);
                if (movement.paymentType === 'partial') paid[currency] += num(movement.paidDelta);
            } else if (kind === 'cancel') {
                purchases[currency] -= Math.abs(num(movement.totalDelta));
                if (movement.paymentType === 'partial') paid[currency] -= Math.abs(num(movement.paidDelta));
            } else if (kind === 'payment') {
                var applied = movement.appliedCurrency === 'secondary' ? 'secondary' : (movement.appliedCurrency === 'primary' ? 'primary' : currency);
                paid[applied] += Math.abs(num(movement.appliedDelta) || num(movement.paidDelta));
            }
            var after = movement.balancesAfter || {};
            if (after.primary !== undefined) last.primary = num(after.primary);
            if (after.secondary !== undefined) last.secondary = num(after.secondary);
        });
        var rows = [];
        CURRENCIES.forEach(function (code) {
            var balance = last[code];
            if (Math.abs(purchases[code]) < 0.004 && Math.abs(paid[code]) < 0.004 && Math.abs(balance) < 0.004) return;
            rows.push({ label: 'المشتريات (' + currencyUnit(code) + ')', value: amountIn(code, purchases[code]) });
            rows.push({ label: 'السداد (' + currencyUnit(code) + ')', value: amountIn(code, paid[code]) });
            rows.push({ label: 'الدين المتبقي (' + currencyUnit(code) + ')', value: amountIn(code, balance), danger: balance > 0.004 });
        });
        return rows;
    }

    function statementPayload(customer, statementNumber, options) {
        var summary = normalizeSummary(customer.summary);
        var context = ctx() || {};
        var scope = options || {};
        var source = state.ledger.slice();
        var scopeLabel = 'كشف حساب كامل';
        if (scope.cycleNumber) {
            var cycle = ledgerCycles(state.ledger).filter(function (entry) { return entry.number === scope.cycleNumber; })[0];
            source = cycle ? cycle.movements.slice() : [];
            scopeLabel = 'كشف دورة رقم ' + numberText(scope.cycleNumber);
        } else if (scope.mode === 'debt') {
            source = source.filter(function (movement) { return !isCashSaleMovement(movement); });
            scopeLabel = 'كشف ديون';
        }
        var movements = source
            .sort(function (a, b) { return num(a.timestamp) - num(b.timestamp); })
            .map(statementMovementRow);
        var summaryRows;
        if (scope.cycleNumber || scope.mode === 'debt') {
            summaryRows = summaryRowsFromMovements(source);
        } else {
            summaryRows = [];
            activeCurrencies(summary).forEach(function (code) {
                var row = summary.byCurrency[code];
                summaryRows.push({ label: 'المشتريات (' + currencyUnit(code) + ')', value: amountIn(code, row.purchases) });
                summaryRows.push({ label: 'السداد (' + currencyUnit(code) + ')', value: amountIn(code, row.paid) });
                summaryRows.push({ label: 'الدين المتبقي (' + currencyUnit(code) + ')', value: amountIn(code, row.balance), danger: row.balance > 0.004 });
            });
        }
        return {
            statementNumber: statementNumber,
            timestamp: Date.now(),
            organizerName: context.userName ? context.userName() : '',
            customerName: customer.name || '',
            customerPhone: customer.phone || '',
            customerAddress: customer.address || '',
            companyProfileAtSale: context.companyProfile ? context.companyProfile() : {},
            scopeLabel: scopeLabel,
            movements: movements,
            summaryRows: summaryRows,
            note: ''
        };
    }

    async function exportStatement(customerId, options) {
        var customer = state.customers.find(function (entry) { return entry.id === customerId; });
        if (!customer) return;
        if (!window.XMetalStatementRenderer) {
            notify('تعذر تحميل محرك صورة الكشف.');
            return;
        }
        if (!state.ledger.length) {
            try {
                await loadLedger(customerId);
            } catch (error) {
                notify('تعذر تحميل سجل الحركات لإنشاء الكشف.');
                return;
            }
        }
        if (!state.ledger.length) {
            notify('لا توجد حركات بعد لهذا الزبون، فلا يمكن تصدير كشف.');
            return;
        }
        var number;
        try {
            number = await reserveStatementNumber();
        } catch (error) {
            notify('تعذر حجز رقم الكشف: ' + (error && error.message ? error.message : 'خطأ غير معروف'));
            return;
        }
        var payload = statementPayload(customer, number, options);
        var canvases;
        try {
            canvases = await window.XMetalStatementRenderer.render(payload, 3);
        } catch (error) {
            notify('تعذر إنشاء صورة الكشف: ' + (error && error.message ? error.message : 'خطأ غير معروف'));
            return;
        }
        state.statementPages = canvases;
        state.statementCustomerId = customerId;
        state.statementNumber = number;
        var host = el('xmStatementPreviewContent');
        if (host) {
            host.innerHTML = '';
            canvases.forEach(function (canvas, index) {
                canvas.className = 'invoice-preview-canvas';
                canvas.setAttribute('role', 'img');
                canvas.setAttribute('aria-label', 'معاينة صفحة الكشف ' + (index + 1));
                host.appendChild(canvas);
            });
        }
        var title = el('xmStatementPreviewTitle');
        if (title) title.textContent = 'معاينة كشف الحساب — رقم ' + String(number).padStart(6, '0');
        openModal('xmStatementPreviewModal');
    }

    function downloadStatementPages() {
        var pages = Array.isArray(state.statementPages) ? state.statementPages : [];
        if (!pages.length) return;
        var customer = state.customers.find(function (entry) { return entry.id === state.statementCustomerId; });
        var base = 'كشف-' + String((customer && customer.name) || 'زبون').replace(/\s+/g, '-') + '-' + String(state.statementNumber || 0).padStart(6, '0');
        pages.forEach(function (canvas, index) {
            canvas.toBlob(function (blob) {
                if (!blob) return;
                var url = URL.createObjectURL(blob);
                var link = document.createElement('a');
                link.href = url;
                link.download = base + (pages.length > 1 ? '-صفحة-' + (index + 1) : '') + '.png';
                document.body.appendChild(link);
                link.click();
                link.remove();
                window.setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
            }, 'image/png');
        });
    }

    async function shareStatement(customerId) {
        var customer = state.customers.find(function (entry) { return entry.id === customerId; });
        if (!customer) return;
        if (!state.ledger.length) await loadLedger(customerId);
        var text = statementText(customer);
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(text);
                notify('تم نسخ كشف الحساب؛ يمكنك لصقه في واتساب.');
                return;
            }
        } catch (error) {
            console.error('Clipboard write failed:', error);
        }
        var area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', 'readonly');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        try { document.execCommand('copy'); notify('تم نسخ كشف الحساب؛ يمكنك لصقه في واتساب.'); }
        catch (error) { notify('تعذر النسخ تلقائيًا. حدّد النص يدويًا.'); }
        document.body.removeChild(area);
    }

    // ------------------------------------------------------------ sale integration

    function saleBlockHtml(prefix, label) {
        return [
            '<div class="xm-sale-block" id="' + prefix + 'CustomerBlock">',
            '  <div class="xm-sale-head"><span class="xm-sale-label">' + label + '</span>',
            '    <div class="xm-seg" role="group" aria-label="طريقة الدفع">',
            '      <button type="button" data-xm-pay-type="cash" class="is-active" data-prefix="' + prefix + '">كاش</button>',
            '      <button type="button" data-xm-pay-type="debt" data-prefix="' + prefix + '">آجل</button>',
            '      <button type="button" data-xm-pay-type="partial" data-prefix="' + prefix + '">جزئي</button>',
            '    </div>',
            '  </div>',
            '  <div class="xm-sale-customer">',
            '    <select id="' + prefix + 'CustomerSelect" data-prefix="' + prefix + '"><option value="">بدون زبون</option></select>',
            '    <button type="button" class="xm-mini-add" data-xm-new-customer="' + prefix + '" aria-label="زبون جديد"><i class="fas fa-plus" aria-hidden="true"></i></button>',
            '  </div>',
            '  <div class="xm-partial" id="' + prefix + 'Partial" hidden>',
            '    <div class="xm-partial-row">',
            '      <label for="' + prefix + 'PartialAmount">المدفوع الآن</label>',
            '      <input id="' + prefix + 'PartialAmount" type="number" min="0" step="0.01" inputmode="decimal" dir="ltr" autocomplete="off">',
            '    </div>',
            '    <div class="xm-partial-row">',
            '      <label for="' + prefix + 'PartialMethod">طريقة الدفع</label>',
            '      <select id="' + prefix + 'PartialMethod"></select>',
            '    </div>',
            '  </div>',
            '  <div class="xm-partial-row" id="' + prefix + 'CashMethodRow" hidden>',
            '    <label for="' + prefix + 'CashMethod">طريقة الدفع</label>',
            '    <select id="' + prefix + 'CashMethod"></select>',
            '  </div>',
            '  <p class="xm-sale-hint" id="' + prefix + 'CustomerHint"></p>',
            '</div>'
        ].join('');
    }

    function saleModalCurrency(prefix) {
        var modal = el(prefix === 'sale' ? 'saleModal' : 'invoiceSaleModal');
        var mode = modal && modal.dataset ? modal.dataset.saleCurrency : '';
        return mode === 'secondary' ? 'secondary' : 'primary';
    }

    function renderSaleBlocks() {
        ['invoice', 'sale'].forEach(function (prefix) {
            var select = el(prefix + 'CustomerSelect');
            if (!select) return;
            var selectionState = state.selection[prefix];
            var panel = el(prefix + 'Partial');
            if (panel) panel.hidden = selectionState.type !== 'partial';
            // A part payment follows the sale's own currency; no separate picker.
            var saleCurrency = saleModalCurrency(prefix);
            if (selectionState.type === 'partial') {
                var methodSelect = el(prefix + 'PartialMethod');
                if (methodSelect) renderMethodOptions(methodSelect, selectionState.methodId || undefined, saleCurrency);
                var amountInput = el(prefix + 'PartialAmount');
                if (amountInput && document.activeElement !== amountInput) amountInput.value = selectionState.paidAmount || '';
            }
            var cashRow = el(prefix + 'CashMethodRow');
            var cashSelect = el(prefix + 'CashMethod');
            if (cashRow) cashRow.hidden = selectionState.type !== 'cash';
            if (cashSelect && selectionState.type === 'cash') {
                renderMethodOptions(cashSelect, selectionState.methodId || undefined, saleCurrency);
                selectionState.methodId = cashSelect.value;
            }
            var selection = state.selection[prefix];
            var current = selection.customerId;
            select.innerHTML = '<option value="">بدون زبون</option>' + state.customers.map(function (customer) {
                var summary = normalizeSummary(customer.summary);
                var suffix = summary.balance > 0 ? ' — عليه ' + money(summary.balance) : '';
                return '<option value="' + escapeHtml(customer.id) + '">' + escapeHtml(customer.name) + suffix + '</option>';
            }).join('');
            select.value = current || '';
            var hint = el(prefix + 'CustomerHint');
            var customer = state.customers.find(function (entry) { return entry.id === select.value; });
            if (hint) {
                if (selection.type === 'debt') {
                    hint.textContent = customer
                        ? 'الدين الحالي على ' + customer.name + ': ' + money(normalizeSummary(customer.summary).balance)
                        : 'اختر الزبون — البيع بالدين يتطلب زبونًا.';
                } else {
                    hint.textContent = customer ? 'سيُسجَّل البيع نقدًا في حساب ' + customer.name + '.' : 'البيع نقدًا دون ربط بزبون.';
                }
                hint.classList.toggle('is-warning', selection.type === 'debt' && !customer);
            }
        });
    }

    function bindSaleBlock(prefix) {
        var block = el(prefix + 'CustomerBlock');
        if (!block) return;
        block.addEventListener('click', function (event) {
            var typeButton = event.target.closest('[data-xm-pay-type]');
            if (typeButton) {
                var type = typeButton.getAttribute('data-xm-pay-type');
                state.selection[prefix].type = type;
                state.selection[prefix].dirty = true;
                block.querySelectorAll('[data-xm-pay-type]').forEach(function (button) {
                    button.classList.toggle('is-active', button.getAttribute('data-xm-pay-type') === type);
                });
                renderSaleBlocks();
                return;
            }
            var addButton = event.target.closest('[data-xm-new-customer]');
            if (addButton) {
                state.selection[prefix].dirty = true;
                openCustomerForm(null);
            }
        });
        var select = el(prefix + 'CustomerSelect');
        if (select) {
            select.addEventListener('change', function () {
                state.selection[prefix].customerId = select.value;
                state.selection[prefix].dirty = true;
                if (prefix === 'invoice') fillInvoiceCustomer(select.value);
                renderSaleBlocks();
            });
        }
        var amountInput = el(prefix + 'PartialAmount');
        if (amountInput) {
            amountInput.addEventListener('input', function () {
                state.selection[prefix].paidAmount = amountInput.value;
                state.selection[prefix].dirty = true;
            });
        }
        var methodSelect = el(prefix + 'PartialMethod');
        if (methodSelect) {
            methodSelect.addEventListener('change', function () {
                state.selection[prefix].methodId = methodSelect.value;
                state.selection[prefix].dirty = true;
            });
        }
        var cashSelect = el(prefix + 'CashMethod');
        if (cashSelect) {
            cashSelect.addEventListener('change', function () {
                state.selection[prefix].methodId = cashSelect.value;
                state.selection[prefix].dirty = true;
            });
        }
    }

    function fillInvoiceCustomer(customerId) {
        var customer = state.customers.find(function (entry) { return entry.id === customerId; });
        if (!customer) return;
        var nameInput = el('invoiceCustomerName');
        var phoneInput = el('invoiceCustomerPhone');
        var addressInput = el('invoiceCustomerAddress');
        if (nameInput && !nameInput.value.trim()) nameInput.value = customer.name || '';
        if (phoneInput && !phoneInput.value.trim()) phoneInput.value = customer.phone || '';
        if (addressInput && !addressInput.value.trim()) addressInput.value = customer.address || '';
    }

    function saleSelectionError(prefix) {
        var selection = state.selection[prefix];
        if ((selection.type === 'debt' || selection.type === 'partial') && !selection.customerId) {
            return 'اختر الزبون قبل حفظ بيع بالآجل أو الجزئي.';
        }
        if (selection.type === 'partial') {
            var paid = num(selection.paidAmount);
            if (paid === null || !(paid > 0)) return 'أدخل المبلغ المدفوع الآن في البيع الجزئي.';
        }
        return '';
    }

    function saleSelectionValid(prefix) {
        return !saleSelectionError(prefix);
    }

    // When an invoice or a sale is opened for editing, the block shows the link that is
    // already stored for it, so saving an edit cannot silently change the customer or
    // the payment type.
    function syncSelectionFromRecord(prefix) {
        var context = ctx();
        var editing = null;
        if (context) {
            if (prefix === 'invoice' && context.editingInvoice) editing = context.editingInvoice();
            if (prefix === 'sale' && context.editingSale) editing = context.editingSale();
        }
        var saleId = editing && editing.saleId;
        if (!saleId) {
            resetSelection(prefix);
            return;
        }
        getMovement('sale_' + movementKey(saleId)).then(function (movement) {
            state.selection[prefix] = {
                dirty: false,
                customerId: movement ? movement.customerId : '',
                type: movement ? (movement.paymentType || 'cash') : 'cash',
                paidAmount: movement && movement.paymentType === 'partial'
                    ? String(num(movement.paymentCurrency === 'secondary' ? movement.paymentAmount : movement.paidDelta))
                    : '',
                methodId: movement ? (movement.methodId || '') : '',
                currency: movement && movement.paymentCurrency === 'secondary' ? 'secondary' : 'primary'
            };
            var block = el(prefix + 'CustomerBlock');
            if (block) {
                block.querySelectorAll('[data-xm-pay-type]').forEach(function (button) {
                    button.classList.toggle('is-active', button.getAttribute('data-xm-pay-type') === state.selection[prefix].type);
                });
            }
            renderSaleBlocks();
        }).catch(function (error) {
            console.warn('Unable to restore the sale customer link:', error);
        });
    }

    function watchSaleScreens() {
        [['invoiceSaleModal', 'invoice'], ['saleModal', 'sale']].forEach(function (pair) {
            var modal = el(pair[0]);
            if (!modal) return;
            var wasOpen = !modal.hidden;
            new MutationObserver(function () {
                var isOpen = !modal.hidden;
                if (isOpen && !wasOpen) syncSelectionFromRecord(pair[1]);
                wasOpen = isOpen;
            }).observe(modal, { attributes: true, attributeFilter: ['hidden'] });
        });
    }

    function resetSelection(prefix) {
        state.selection[prefix] = { dirty: false, customerId: '', type: 'cash', paidAmount: '', methodId: '', currency: 'primary' };
        var block = el(prefix + 'CustomerBlock');
        if (block) {
            block.querySelectorAll('[data-xm-pay-type]').forEach(function (button) {
                button.classList.toggle('is-active', button.getAttribute('data-xm-pay-type') === 'cash');
            });
        }
        renderSaleBlocks();
    }

    // ------------------------------------------------------------ wiring

    function injectUi() {
        var holder = document.createElement('div');
        holder.innerHTML = MARKUP;
        while (holder.firstChild) document.body.appendChild(holder.firstChild);

        // menu entries
        var menu = el('toolbarMenu');
        if (menu && !el('xmMenuCustomers')) {
            var customersButton = document.createElement('button');
            customersButton.className = 'toolbar-menu-item';
            customersButton.id = 'xmMenuCustomers';
            customersButton.type = 'button';
            customersButton.innerHTML = '<i class="fas fa-users" aria-hidden="true"></i><span>الزبائن</span>';
            var debtsButton = document.createElement('button');
            debtsButton.className = 'toolbar-menu-item';
            debtsButton.id = 'xmMenuDebts';
            debtsButton.type = 'button';
            debtsButton.innerHTML = '<i class="fas fa-file-invoice-dollar" aria-hidden="true"></i><span>الديون</span>';
            var methodsButton = document.createElement('button');
            methodsButton.className = 'toolbar-menu-item';
            methodsButton.id = 'xmMenuPaymentMethods';
            methodsButton.type = 'button';
            methodsButton.innerHTML = '<i class="fas fa-wallet" aria-hidden="true"></i><span>طرق الدفع</span>';
            var anchor = el('accountMenuButton');
            if (anchor && anchor.parentNode === menu) {
                menu.insertBefore(customersButton, anchor);
                menu.insertBefore(debtsButton, anchor);
                menu.insertBefore(methodsButton, anchor);
            } else {
                menu.appendChild(customersButton);
                menu.appendChild(debtsButton);
                menu.appendChild(methodsButton);
            }
        }

        // payment block inside the two sale screens
        var invoiceForm = el('invoiceSaleForm');
        if (invoiceForm && !el('invoiceCustomerBlock')) {
            var invoiceHolder = document.createElement('div');
            invoiceHolder.innerHTML = saleBlockHtml('invoice', 'الدفع والزبون');
            // Keep the payment block inside the scrollable invoice body: in the
            // footer it doubled the footer height and pushed the action buttons
            // off the bottom of a phone screen.
            var linesHost = invoiceForm.querySelector('#invoiceSaleLines');
            var productsContent = invoiceForm.querySelector('.invoice-sale-products-content');
            if (linesHost && linesHost.parentNode) linesHost.parentNode.insertBefore(invoiceHolder.firstChild, linesHost.nextSibling);
            else if (productsContent) productsContent.appendChild(invoiceHolder.firstChild);
            else invoiceForm.appendChild(invoiceHolder.firstChild);
        }
        var saleForm = el('saleForm');
        if (saleForm && !el('saleCustomerBlock')) {
            var saleHolder = document.createElement('div');
            saleHolder.innerHTML = saleBlockHtml('sale', 'الدفع والزبون');
            var note = el('saleNote');
            var noteField = note && note.closest('.sale-note-field');
            if (noteField && noteField.parentNode) noteField.parentNode.insertBefore(saleHolder.firstChild, noteField.nextSibling);
            else saleForm.appendChild(saleHolder.firstChild);
        }

        bindSaleBlock('invoice');
        bindSaleBlock('sale');
        watchSaleScreens();

        // customers screen
        el('xmAddCustomer').addEventListener('click', function () { openCustomerForm(null); });
        el('xmCustomerSearch').addEventListener('input', function () {
            state.search = this.value;
            renderCustomers();
        });
        el('xmCustomerCards').addEventListener('click', function (event) {
            var card = event.target.closest('[data-customer]');
            if (card) openCustomer(card.getAttribute('data-customer'));
        });
        el('xmCustomerCards').addEventListener('keydown', function (event) {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            var card = event.target.closest('[data-customer]');
            if (!card) return;
            event.preventDefault();
            openCustomer(card.getAttribute('data-customer'));
        });

        // detail actions
        el('customerDetailModal').addEventListener('click', function (event) {
            var pay = event.target.closest('[data-xm-pay]');
            if (pay) { openPayment(pay.getAttribute('data-xm-pay')); return; }
            var edit = event.target.closest('[data-xm-edit]');
            if (edit) {
                var customer = state.customers.find(function (entry) { return entry.id === edit.getAttribute('data-xm-edit'); });
                openCustomerForm(customer || null);
                return;
            }
            var cycleExport = event.target.closest('[data-xm-cycle-export]');
            if (cycleExport) {
                exportStatement(state.openCustomerId, { cycleNumber: Number(cycleExport.getAttribute('data-xm-cycle-export')) });
                return;
            }
            var toggle = event.target.closest('[data-xm-cycle-toggle]');
            if (toggle) {
                var section = toggle.closest('.xm-cycle');
                var body = section ? section.querySelector('.xm-cycle-body') : null;
                if (body) {
                    body.hidden = !body.hidden;
                    toggle.textContent = body.hidden ? 'عرض' : 'إخفاء';
                }
                return;
            }
            var editMove = event.target.closest('[data-xm-move-edit]');
            if (editMove) {
                openMoveEdit(editMove.getAttribute('data-xm-move-edit'));
                return;
            }
            var deleteMove = event.target.closest('[data-xm-move-delete]');
            if (deleteMove) {
                deleteMovement(deleteMove.getAttribute('data-xm-move-delete'));
                return;
            }
            var recordsMove = event.target.closest('[data-xm-move-records]');
            if (recordsMove) {
                openRecordsForMovement(recordsMove.getAttribute('data-xm-move-records'));
                return;
            }
            var openingBtn = event.target.closest('[data-xm-opening]');
            if (openingBtn) {
                openOpening(openingBtn.getAttribute('data-xm-opening'));
                return;
            }
            var jump = event.target.closest('[data-xm-jump-settle]');
            if (jump) {
                var jumpId = jump.getAttribute('data-xm-jump-settle');
                closeModal('customerDetailModal');
                closeModal('customersModal');
                renderDebts();
                openModal('debtsModal');
                window.setTimeout(function () { openPayment(jumpId); }, 220);
                return;
            }
            var exporter = event.target.closest('[data-xm-export]');
            if (exporter) {
                exportStatement(exporter.getAttribute('data-xm-export'));
                return;
            }
            var share = event.target.closest('[data-xm-share]');
            if (share) { shareStatement(share.getAttribute('data-xm-share')); return; }
            var remove = event.target.closest('[data-xm-delete]');
            if (remove) { confirmDelete(remove.getAttribute('data-xm-delete')); }
        });

        el('debtsModal').addEventListener('click', function (event) {
            var cyclesBtn = event.target.closest('[data-xm-debt-cycles]');
            if (cyclesBtn) {
                toggleDebtCycles(cyclesBtn.getAttribute('data-xm-debt-cycles'));
                return;
            }
            var cycleExportBtn = event.target.closest('[data-xm-cycle-export]');
            if (cycleExportBtn) {
                var cycleCustomer = cycleExportBtn.getAttribute('data-xm-cycle-customer');
                var cycleNumber = Number(cycleExportBtn.getAttribute('data-xm-cycle-export'));
                loadLedger(cycleCustomer).then(function () {
                    return exportStatement(cycleCustomer, { cycleNumber: cycleNumber });
                });
                return;
            }
            var debtExport = event.target.closest('[data-xm-export-debt]');
            if (debtExport) {
                exportStatement(debtExport.getAttribute('data-xm-export-debt'), { mode: 'debt' });
                return;
            }
            var pay = event.target.closest('[data-xm-pay]');
            if (pay) openPayment(pay.getAttribute('data-xm-pay'));
        });

        if (el('xmPaymentAmount')) {
            el('xmPaymentAmount').addEventListener('input', function () {
                if (!state.settleRemainder) return;
                state.settleRemainder = false;
                var cid = el('xmPaymentForm').dataset.customerId;
                var row = state.customers.find(function (entry) { return entry.id === cid; });
                if (row) renderQuickAmounts(paymentBalance(row));
            });
        }

        if (el('xmPaymentCurrencyToggle')) {
            el('xmPaymentCurrencyToggle').addEventListener('click', function () {
                var settings = displayCurrency();
                if (!settings.enabled) return;
                state.paymentCurrency = paymentFormCurrency() === 'secondary' ? 'primary' : 'secondary';
                var customerId = el('xmPaymentForm').dataset.customerId;
                var customer = state.customers.find(function (entry) { return entry.id === customerId; });
                renderPaymentForm();
                if (customer) {
                    var balance = paymentBalance(customer);
                    el('xmPaymentAmount').value = balance > 0
                        ? paymentInputAmount(balance, paymentFormCurrency()) : '';
                }
            });
        }

        el('xmQuickAmounts').addEventListener('click', function (event) {
            var settle = event.target.closest('[data-xm-settle]');
            if (settle) {
                state.settleRemainder = true;
                var customerId = el('xmPaymentForm').dataset.customerId;
                var customer = state.customers.find(function (entry) { return entry.id === customerId; });
                var settings = displayCurrency();
                if (customer) {
                    var balance = paymentBalance(customer);
                    el('xmPaymentAmount').value = paymentInputAmount(balance, paymentFormCurrency());
                    renderQuickAmounts(balance);
                }
                return;
            }
            var button = event.target.closest('[data-xm-amount]');
            if (button) {
                state.settleRemainder = false;
                el('xmPaymentAmount').value = button.getAttribute('data-xm-amount');
                var cid = el('xmPaymentForm').dataset.customerId;
                var row = state.customers.find(function (entry) { return entry.id === cid; });
                if (row) renderQuickAmounts(paymentBalance(row));
            }
        });

        document.querySelectorAll('[data-xm-close]').forEach(function (button) {
            button.addEventListener('click', function () { closeModal(button.getAttribute('data-xm-close')); });
        });

        el('xmCustomerForm').addEventListener('submit', async function (event) {
            event.preventDefault();
            var error = el('xmCustomerError');
            error.textContent = '';
            var submit = this.querySelector('button[type="submit"]');
            submit.disabled = true;
            try {
                await saveCustomer({
                    id: this.dataset.customerId || '',
                    name: el('xmCustomerName').value,
                    phone: el('xmCustomerPhone').value,
                    address: el('xmCustomerAddress').value,
                    notes: el('xmCustomerNotes').value
                });
                closeModal('xmCustomerFormModal');
                notify('تم حفظ بيانات الزبون.');
                // a customer created from a sale screen is selected straight away
                ['invoice', 'sale'].forEach(function (prefix) {
                    if (!state.selection[prefix].dirty) return;
                    var select = el(prefix + 'CustomerSelect');
                    if (!select) return;
                    var newest = state.customers.slice().sort(function (a, b) { return num(b.createdAt) - num(a.createdAt); })[0];
                    if (newest) {
                        state.selection[prefix].customerId = newest.id;
                        select.value = newest.id;
                        if (prefix === 'invoice') fillInvoiceCustomer(newest.id);
                    }
                });
                renderSaleBlocks();
            } catch (saveError) {
                error.textContent = saveError && saveError.message ? saveError.message : 'تعذر الحفظ.';
            } finally {
                submit.disabled = false;
            }
        });

        el('xmPaymentForm').addEventListener('submit', async function (event) {
            event.preventDefault();
            var error = el('xmPaymentError');
            error.textContent = '';
            var submit = this.querySelector('button[type="submit"]');
            var customerId = this.dataset.customerId;
            submit.disabled = true;
            try {
                await recordPayment(customerId, num(el('xmPaymentAmount').value), el('xmPaymentNote').value, paymentTimestamp(), {
                    methodId: el('xmPaymentMethod') ? el('xmPaymentMethod').value : '',
                    currency: paymentFormCurrency(),
                    closeRemainder: state.settleRemainder
                });
                closeModal('xmPaymentModal');
                notify('تم تسجيل السداد وتحديث الدين.');
                if (state.openCustomerId === customerId) loadLedger(customerId);
            } catch (paymentError) {
                error.textContent = paymentError && paymentError.message ? paymentError.message : 'تعذر تسجيل السداد.';
            } finally {
                submit.disabled = false;
            }
        });

        el('xmOpeningForm').addEventListener('submit', async function (event) {
            event.preventDefault();
            var error = el('xmOpeningError');
            error.textContent = '';
            var submit = this.querySelector('button[type="submit"]');
            var customerId = this.dataset.customerId;
            submit.disabled = true;
            try {
                await recordOpeningDebt(customerId, num(el('xmOpeningAmount').value), el('xmOpeningNote').value, openingTimestamp(), {
                    currency: openingFormCurrency(),
                    debtKind: state.openingKind,
                    items: readOpeningItems()
                });
                closeModal('xmOpeningModal');
                notify('تمت إضافة الدين إلى رصيد الزبون.');
                if (state.openCustomerId === customerId) loadLedger(customerId);
            } catch (openingError) {
                error.textContent = openingError && openingError.message ? openingError.message : 'تعذر إضافة الدين.';
            } finally {
                submit.disabled = false;
            }
        });

        if (el('xmMoveEditBody')) {
            el('xmMoveEditBody').addEventListener('click', function (event) {
                var kindButton = event.target.closest('[data-move-kind]');
                if (kindButton) {
                    state.moveEditKind = kindButton.getAttribute('data-move-kind') === 'purchases' ? 'purchases' : 'cash';
                    renderMoveEditItems();
                    return;
                }
                var removeItem = event.target.closest('[data-move-item-remove]');
                if (removeItem) {
                    state.moveEditItems.splice(Number(removeItem.getAttribute('data-move-item-remove')), 1);
                    if (!state.moveEditItems.length) state.moveEditItems = [{ name: '', price: '' }];
                    renderMoveEditItems();
                    return;
                }
                if (event.target.closest('#xmMoveAddItem')) {
                    state.moveEditItems.push({ name: '', price: '' });
                    renderMoveEditItems();
                    var rows = el('xmMoveItemRows');
                    var last = rows ? rows.querySelector('.xm-item-row:last-child .xm-item-name') : null;
                    if (last) last.focus();
                }
            });
            el('xmMoveEditBody').addEventListener('input', function (event) {
                var nameField = event.target.closest('[data-move-item-name]');
                var priceField = event.target.closest('[data-move-item-price]');
                if (nameField) {
                    var nameIndex = Number(nameField.getAttribute('data-move-item-name'));
                    if (state.moveEditItems[nameIndex]) state.moveEditItems[nameIndex].name = nameField.value;
                } else if (priceField) {
                    var priceIndex = Number(priceField.getAttribute('data-move-item-price'));
                    if (state.moveEditItems[priceIndex]) state.moveEditItems[priceIndex].price = priceField.value;
                } else {
                    return;
                }
                var sum = round2(state.moveEditItems.reduce(function (acc, item) { return acc + Math.max(0, num(item.price) || 0); }, 0));
                var total = el('xmMoveItemsTotal');
                if (total) total.textContent = sum > 0 ? amountIn(state.moveEditCurrency === 'secondary' ? 'secondary' : 'primary', sum) : '';
                if (sum > 0 && el('xmMoveAmount')) el('xmMoveAmount').value = String(sum);
            });
            el('xmMoveEditBody').addEventListener('submit', function (event) { saveMoveEdit(event); });
        }

        if (el('xmOpeningKinds')) {
            el('xmOpeningKinds').addEventListener('click', function (event) {
                var button = event.target.closest('[data-xm-debt-kind]');
                if (!button) return;
                state.openingKind = button.getAttribute('data-xm-debt-kind') === 'purchases' ? 'purchases' : 'cash';
                renderOpeningKind();
            });
        }

        if (el('xmOpeningAddItem')) {
            el('xmOpeningAddItem').addEventListener('click', function () {
                state.openingItems.push({ name: '', price: '' });
                renderOpeningItems();
                var rows = el('xmOpeningItemRows');
                var last = rows ? rows.querySelector('.xm-item-row:last-child .xm-item-name') : null;
                if (last) last.focus();
            });
        }

        if (el('xmOpeningItemRows')) {
            el('xmOpeningItemRows').addEventListener('input', function (event) {
                var nameField = event.target.closest('[data-item-name]');
                var priceField = event.target.closest('[data-item-price]');
                if (nameField) {
                    var nameIndex = Number(nameField.getAttribute('data-item-name'));
                    if (state.openingItems[nameIndex]) state.openingItems[nameIndex].name = nameField.value;
                } else if (priceField) {
                    var priceIndex = Number(priceField.getAttribute('data-item-price'));
                    if (state.openingItems[priceIndex]) state.openingItems[priceIndex].price = priceField.value;
                } else {
                    return;
                }
                // keep the cursor where it is: only the total and the amount follow
                var sum = openingItemsTotal();
                var total = el('xmOpeningItemsTotal');
                if (total) total.textContent = sum > 0 ? amountIn(openingFormCurrency(), sum) : '';
                if (sum > 0) el('xmOpeningAmount').value = String(sum);
            });
            el('xmOpeningItemRows').addEventListener('click', function (event) {
                var remove = event.target.closest('[data-xm-remove-item]');
                if (!remove) return;
                state.openingItems.splice(Number(remove.getAttribute('data-xm-remove-item')), 1);
                renderOpeningItems();
            });
        }

        if (el('xmOpeningCurrencyToggle')) {
            el('xmOpeningCurrencyToggle').addEventListener('click', function () {
                if (!displayCurrency().enabled) return;
                state.openingCurrency = openingFormCurrency() === 'secondary' ? 'primary' : 'secondary';
                renderOpeningForm();
            });
        }

        if (el('xmStatementDownload')) {
            el('xmStatementDownload').addEventListener('click', function () { downloadStatementPages(); });
        }

        if (el('xmStatementCopyText')) {
            el('xmStatementCopyText').addEventListener('click', function () {
                if (state.statementCustomerId) shareStatement(state.statementCustomerId);
            });
        }

        el('xmMenuCustomers').addEventListener('click', openCustomers);
        el('xmMenuDebts').addEventListener('click', function () { renderDebts(); openModal('debtsModal'); });
        el('xmMenuPaymentMethods').addEventListener('click', function () {
            renderPaymentMethods();
            loadReceiptMovements();
            el('xmMethodError').textContent = '';
            openModal('xmPaymentMethodsModal');
        });

        function resetMethodForm() {
            state.editingMethodId = '';
            if (el('xmMethodName')) el('xmMethodName').value = '';
            if (el('xmMethodType')) el('xmMethodType').value = 'cash';
            if (el('xmMethodCurrency')) el('xmMethodCurrency').value = 'primary';
            var submit = el('xmMethodForm') ? el('xmMethodForm').querySelector('button[type="submit"]') : null;
            if (submit) submit.textContent = 'إضافة';
        }

        if (el('xmMethodList')) {
            el('xmMethodList').addEventListener('click', function (event) {
                var edit = event.target.closest('[data-xm-method-edit]');
                if (!edit) return;
                var method = state.paymentMethods.find(function (entry) { return entry.id === edit.getAttribute('data-xm-method-edit'); });
                if (!method) return;
                state.editingMethodId = method.id;
                if (el('xmMethodName')) el('xmMethodName').value = method.name || '';
                if (el('xmMethodType')) el('xmMethodType').value = methodTypeId(method);
                if (el('xmMethodCurrency')) el('xmMethodCurrency').value = methodCurrency(method) === 'secondary' ? 'secondary' : 'primary';
                var submit = el('xmMethodForm') ? el('xmMethodForm').querySelector('button[type="submit"]') : null;
                if (submit) submit.textContent = 'حفظ التعديل';
                if (el('xmMethodName')) el('xmMethodName').focus();
            });
        }

        el('xmMethodForm').addEventListener('submit', async function (event) {
            event.preventDefault();
            var error = el('xmMethodError');
            error.textContent = '';
            var button = this.querySelector('button[type="submit"]');
            button.disabled = true;
            try {
                var typeValue = el('xmMethodType') ? el('xmMethodType').value : 'cash';
                var currencyValue = el('xmMethodCurrency') ? el('xmMethodCurrency').value : 'primary';
                if (state.editingMethodId) {
                    await updatePaymentMethod(state.editingMethodId, el('xmMethodName').value, typeValue, currencyValue);
                    resetMethodForm();
                } else {
                    await addPaymentMethod(el('xmMethodName').value, typeValue, currencyValue);
                    el('xmMethodName').value = '';
                }
                notify('تمت إضافة طريقة الدفع.');
            } catch (addError) {
                error.textContent = addError && addError.message ? addError.message : 'تعذر الحفظ.';
            } finally {
                button.disabled = false;
            }
        });

        el('xmMethodList').addEventListener('click', async function (event) {
            var button = event.target.closest('[data-xm-method-delete]');
            if (!button) return;
            var id = button.getAttribute('data-xm-method-delete');
            button.disabled = true;
            try {
                await deletePaymentMethod(id);
                notify('تم حذف طريقة الدفع.');
            } catch (deleteError) {
                el('xmMethodError').textContent = deleteError && deleteError.message ? deleteError.message : 'تعذر الحذف.';
            } finally {
                button.disabled = false;
            }
        });

        document.addEventListener('keydown', function (event) {
            if (event.key !== 'Escape') return;
            ['customersModal', 'customerDetailModal', 'xmCustomerFormModal', 'xmPaymentModal', 'debtsModal', 'xmPaymentMethodsModal'].forEach(closeModal);
        });
    }

    function confirmDelete(customerId) {
        var customer = state.customers.find(function (entry) { return entry.id === customerId; });
        if (!customer) return;
        var summary = normalizeSummary(customer.summary);
        if (hasAnyDebt(summary)) {
            notify('لا يمكن حذف زبون عليه دين قائم. سدّد الدين أولًا.');
            return;
        }
        if (!window.confirm('حذف الزبون "' + customer.name + '" مع سجلاته؟')) return;
        deleteCustomer(customerId).then(function () {
            closeModal('customerDetailModal');
            notify('تم حذف الزبون.');
        }).catch(function (error) {
            notify(error && error.message ? error.message : 'تعذر حذف الزبون.');
        });
    }

    // ------------------------------------------------------------ boot

    function boot() {
        if (state.ready) return;
        if (!document.getElementById('toolbarMenu')) return;
        injectUi();
        state.ready = true;
        var context = ctx();
        if (context && context.uid && context.uid()) subscribe();
    }

    // The app rebuilds the sale screens when the account changes; re-apply the blocks.
    document.addEventListener('visibilitychange', function () {
        if (!document.hidden) {
            boot();
            renderSaleBlocks();
        }
    });

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        window.setTimeout(boot, 0);
    }

    global.XMetalCustomers = {
        boot: boot,
        refresh: function () { subscribe(); renderSaleBlocks(); },
        open: openCustomers,
        openDebts: function () { renderDebts(); openModal('debtsModal'); },
        recordInvoiceSale: recordInvoiceSale,
        reverseInvoiceSale: reverseInvoiceSale,
        recordQuickSale: recordQuickSale,
        reverseQuickSale: reverseQuickSale,
        recordPayment: recordPayment,
        saveCustomer: saveCustomer,
        deleteCustomer: deleteCustomer,
        selection: state.selection,
        receiptEntries: receiptEntries,
        customerNameById: customerName,
        saleSelectionValid: saleSelectionValid,
        resetSelection: resetSelection,
        customers: function () { return state.customers.slice(); },
        // read-only access for the treasury screen: it recomputes the same receipts
        methods: function () { return state.paymentMethods.slice(); },
        methodReceipts: methodReceipts,
        methodCurrencyOf: methodCurrency,
        refreshReceipts: loadReceiptMovements,
        totals: function () { return Object.assign({}, state.totals); }
    };
})(window);
