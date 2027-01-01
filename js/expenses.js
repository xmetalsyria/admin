/* Expenses (المصاريف).
 *
 * An expense is money that left a real account: rent, electricity, a workshop
 * purchase that is not stock. It is stored in the same movement ledger the treasury
 * already reads and syncs (customerMovements, marked recordType 'accountMovement'),
 * so the treasury balance drops by it, it appears in حركات الخزينة as a «مصروف»
 * line, and deleting it puts the money back — the balance stays derived from
 * records, never stored.
 */
(function (global) {
    'use strict';

    var MOVEMENTS = 'customerMovements';
    var CURRENCIES = ['primary', 'secondary'];

    var state = {
        ready: false,
        expenses: [],
        loading: false,
        loadedAt: 0,
        formOpen: false,
        period: 'all'
    };

    var PERIODS = [
        { key: 'today', label: 'اليوم' },
        { key: 'week', label: '7 أيام' },
        { key: 'month', label: 'الشهر' },
        { key: 'year', label: 'السنة' },
        { key: 'all', label: 'الكل' }
    ];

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
            name: settings.secondaryCurrencyName || 'ل.س'
        };
    }

    function unit(currency) {
        return currency === 'secondary' ? currencySettings().name : '$';
    }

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
                day: '2-digit', month: '2-digit', year: 'numeric',
                timeZone: 'Asia/Damascus'
            }).format(new Date(value));
        } catch (error) {
            return new Date(value).toLocaleDateString();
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

    function accountBalance(methodId, currency) {
        var treasury = global.XMetalTreasury;
        if (!treasury || typeof treasury.balances !== 'function') return 0;
        var bucket = treasury.balances()[methodId];
        return bucket ? round2(bucket[currency]) : 0;
    }

    function periodRange(period) {
        var end = new Date();
        end.setHours(23, 59, 59, 999);
        var start = new Date(end);
        if (period === 'today') start = new Date(end.getFullYear(), end.getMonth(), end.getDate());
        else if (period === 'week') start = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 6);
        else if (period === 'month') start = new Date(end.getFullYear(), end.getMonth(), 1);
        else if (period === 'year') start = new Date(end.getFullYear(), 0, 1);
        else start = new Date(0);
        return { start: start.getTime(), end: end.getTime() };
    }

    function filteredExpenses() {
        var range = periodRange(state.period);
        return state.expenses.filter(function (expense) {
            var stamp = num(expense.timestamp);
            return stamp >= range.start && stamp <= range.end;
        });
    }

    function todayValue() {
        var now = new Date();
        var month = String(now.getMonth() + 1);
        var day = String(now.getDate());
        return now.getFullYear() + '-' + (month.length < 2 ? '0' + month : month) + '-' + (day.length < 2 ? '0' + day : day);
    }

    function dateToTimestamp(value) {
        var text = String(value || '').trim();
        if (!text) return Date.now();
        var parts = text.split('-');
        if (parts.length !== 3) return Date.now();
        // Noon local time keeps the expense on the day the shop recorded it.
        var date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 12, 0, 0, 0);
        var millis = date.getTime();
        return Number.isFinite(millis) ? millis : Date.now();
    }

    async function loadExpenses(force) {
        if (!force && state.loadedAt && Date.now() - state.loadedAt < 60000) return;
        state.loading = true;
        try {
            var snapshot = await collection(MOVEMENTS).limit(1000).get();
            state.expenses = snapshot.docs.map(function (doc) {
                return Object.assign({ id: doc.id }, doc.data());
            }).filter(function (movement) {
                return movement.recordType === 'accountMovement' && movement.type === 'expense';
            });
            state.loadedAt = Date.now();
        } catch (error) {
            console.error('Unable to load the expenses:', error);
            state.expenses = state.expenses || [];
        }
        state.loading = false;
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

    async function ensureTreasuryData(force) {
        if (global.XMetalTreasury && typeof global.XMetalTreasury.refresh === 'function') {
            try {
                await global.XMetalTreasury.refresh(Boolean(force));
            } catch (error) {
                console.error('Unable to refresh the treasury numbers:', error);
            }
        }
    }

    function treasuryRefresh() {
        if (global.XMetalTreasury && typeof global.XMetalTreasury.refresh === 'function') {
            global.XMetalTreasury.refresh(true).catch(function () { /* the treasury keeps its last numbers */ });
        }
    }

    // ------------------------------------------------------------ render

    function expenseRows() {
        return filteredExpenses().sort(function (left, right) {
            return num(right.timestamp) - num(left.timestamp);
        });
    }

    function renderPeriodPicker() {
        var host = el('xmExpensePeriod');
        if (!host) return;
        host.innerHTML = PERIODS.map(function (period) {
            return '<button type="button" data-xm-expense-period="' + period.key + '"' +
                (state.period === period.key ? ' class="is-active" aria-pressed="true"' : ' aria-pressed="false"') +
                '>' + period.label + '</button>';
        }).join('');
    }

    function renderList() {
        var host = el('xmExpenseList');
        if (!host) return;
        var rows = expenseRows();
        if (!rows.length) {
            host.innerHTML = '<div class="xm-empty is-compact"><i class="fas fa-receipt" aria-hidden="true"></i>' +
                '<span>لا مصاريف مسجلة بعد.</span></div>';
            renderFoot(rows);
            return;
        }
        host.innerHTML = rows.slice(0, 80).map(function (expense) {
            var currency = expense.currency === 'secondary' ? 'secondary' : 'primary';
            var method = methodById(expense.fromMethodId);
            var meta = [method ? method.name : '', expense.note || ''].filter(Boolean).join(' · ');
            return '<article class="xm-movement-row">' +
                '<div class="xm-movement-info">' +
                '<strong>' + escapeHtml(expense.name || 'مصروف') + '</strong>' +
                (meta ? '<span>' + escapeHtml(meta) + '</span>' : '') +
                '<span class="xm-movement-time">' + escapeHtml(stamp(expense.timestamp)) + '</span>' +
                '</div>' +
                '<div class="xm-movement-side">' +
                '<strong class="xm-movement-effect is-out">− ' + escapeHtml(amountText(currency, expense.amount)) + '</strong>' +
                '<button type="button" class="xm-method-delete xm-movement-delete" data-xm-expense-delete="' + escapeHtml(expense.id) + '" aria-label="حذف المصروف">' +
                '<i class="fas fa-trash" aria-hidden="true"></i></button>' +
                '</div>' +
                '</article>';
        }).join('');
        renderFoot(rows);
    }

    function renderFoot(rows) {
        var host = el('xmExpenseFoot');
        if (!host) return;
        var totals = { primary: 0, secondary: 0 };
        rows.forEach(function (expense) {
            var currency = expense.currency === 'secondary' ? 'secondary' : 'primary';
            totals[currency] = round2(totals[currency] + Math.abs(num(expense.amount)));
        });
        var parts = CURRENCIES.filter(function (currency) {
            return currency === 'primary' || currencySettings().enabled || Math.abs(totals[currency]) > 0.004;
        }).map(function (currency) { return amountText(currency, totals[currency]); });
        host.innerHTML = '<span>مجموع المصاريف</span><strong>' + escapeHtml(parts.join(' · ')) + '</strong>';
    }

    function renderForm() {
        var host = el('xmExpenseFormHost');
        if (!host) return;
        var list = methods();
        if (!state.formOpen || !list.length) {
            host.innerHTML = '';
            return;
        }
        var options = list.map(function (method) {
            return '<option value="' + escapeHtml(method.id) + '">' + escapeHtml(method.name) +
                ' · ' + escapeHtml(amountText(methodCurrencyOf(method), accountBalance(method.id, methodCurrencyOf(method)))) +
                '</option>';
        }).join('');
        host.innerHTML = '<section class="xm-method-card">' +
            '<div class="xm-method-card-head"><strong>مصروف جديد</strong>' +
            '<span>يُدفع من حساب ويُنقص رصيده مباشرة.</span></div>' +
            '<form id="xmExpenseForm" class="xm-expense-form" novalidate>' +
            '<div class="xm-expense-fields">' +
            '<label class="xm-expense-field"><span>الاسم</span>' +
            '<input id="xmExpenseName" type="text" maxlength="80" autocomplete="off" placeholder="إيجار محل، فاتورة كهرباء..."></label>' +
            '<label class="xm-expense-field"><span id="xmExpenseAmountLabel">القيمة</span>' +
            '<input id="xmExpenseAmount" type="number" inputmode="decimal" min="0" step="any" placeholder="0" autocomplete="off">' +
            '<small class="xm-expense-available" id="xmExpenseAvailable"></small></label>' +
            '<label class="xm-expense-field"><span>التاريخ</span>' +
            '<input id="xmExpenseDate" type="date" value="' + escapeHtml(todayValue()) + '"></label>' +
            '<label class="xm-expense-field"><span>يُدفع من</span>' +
            '<select id="xmExpenseMethod">' + options + '</select></label>' +
            '<label class="xm-expense-field"><span>ملاحظة (اختياري)</span>' +
            '<input id="xmExpenseNote" type="text" maxlength="80" autocomplete="off"></label>' +
            '</div>' +
            '<button class="xm-primary-pill xm-expense-submit" type="submit">' +
            '<i class="fas fa-receipt" aria-hidden="true"></i> تسجيل المصروف</button>' +
            '</form>' +
            '<p class="xm-error" id="xmExpenseError" role="alert"></p>' +
            '</section>';
        bindForm();
        updateAmountHint();
        var name = el('xmExpenseName');
        if (name) window.setTimeout(function () { name.focus(); }, 80);
    }

    function selectedMethod() {
        var select = el('xmExpenseMethod');
        return select ? methodById(select.value) : null;
    }

    // The amount is in the account's currency, and the account's available balance is
    // spelled out so the guard never comes as a surprise on a phone.
    function updateAmountHint() {
        var method = selectedMethod();
        var label = el('xmExpenseAmountLabel');
        var hint = el('xmExpenseAvailable');
        if (!method) {
            if (label) label.textContent = 'القيمة';
            if (hint) hint.textContent = '';
            return;
        }
        var currency = methodCurrencyOf(method);
        var available = accountBalance(method.id, currency);
        if (label) label.textContent = 'القيمة (' + unit(currency) + ')';
        if (hint) hint.textContent = 'المتاح في ' + method.name + ': ' + amountText(currency, available);
    }

    function render() {
        renderPeriodPicker();
        renderForm();
        renderList();
    }

    // ------------------------------------------------------------ actions

    async function submitExpense() {
        var errorHost = el('xmExpenseError');
        if (errorHost) errorHost.textContent = '';
        var name = String((el('xmExpenseName') ? el('xmExpenseName').value : '') || '').trim();
        if (!name) throw new Error('اكتب اسم المصروف.');
        var methodId = el('xmExpenseMethod') ? el('xmExpenseMethod').value : '';
        var method = methodById(methodId);
        if (!method) throw new Error('اختر الحساب المدفوع منه.');
        var currency = methodCurrencyOf(method);
        var amount = round2(num(el('xmExpenseAmount') ? el('xmExpenseAmount').value : 0));
        if (!(amount > 0)) throw new Error('أدخل مبلغًا أكبر من صفر.');
        // Money matters here, so the guard reads the records fresh rather than trusting
        // numbers that may never have been loaded on this screen.
        await ensureTreasuryData(true);
        var available = accountBalance(methodId, currency);
        if (amount > available + 0.005) {
            throw new Error('المبلغ أكبر من الرصيد المتاح في هذا الحساب (' + amountText(currency, available) + ').');
        }
        var timestamp = dateToTimestamp(el('xmExpenseDate') ? el('xmExpenseDate').value : '');
        var note = String((el('xmExpenseNote') ? el('xmExpenseNote').value : '') || '').trim();
        var id = newId('ex_');
        var doc = {
            recordType: 'accountMovement',
            kind: 'expense',
            type: 'expense',
            name: name,
            fromMethodId: methodId,
            amount: amount,
            currency: currency,
            note: note,
            timestamp: timestamp,
            createdAt: Date.now()
        };
        await collection(MOVEMENTS).doc(id).set(doc);
        state.expenses.push(Object.assign({ id: id }, doc));
        state.loadedAt = Date.now();
        await recordActivity('created', 'expense', id,
            'مصروف: ' + name + ' — ' + amountText(currency, amount) + ' من ' + method.name +
            (note ? ' — ' + note : ''));
        state.formOpen = false;
        render();
        treasuryRefresh();
        var list = el('xmExpenseList');
        if (list) {
            try { list.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (scrollError) { /* ignore */ }
        }
        notify('تم تسجيل المصروف.');
    }

    async function deleteExpense(id) {
        var expense = state.expenses.filter(function (entry) { return entry.id === id; })[0];
        if (!expense) return;
        if (!window.confirm('حذف هذا المصروف؟ سيُعاد الرصيد كما كان.')) return;
        await collection(MOVEMENTS).doc(id).delete();
        state.expenses = state.expenses.filter(function (entry) { return entry.id !== id; });
        var currency = expense.currency === 'secondary' ? 'secondary' : 'primary';
        var method = methodById(expense.fromMethodId);
        await recordActivity('deleted', 'expense', id,
            'حذف مصروف: ' + (expense.name || 'مصروف') + ' — ' + amountText(currency, expense.amount) +
            (method ? ' من ' + method.name : ''));
        render();
        treasuryRefresh();
        notify('تم حذف المصروف.');
    }

    // ------------------------------------------------------------ wiring

    var MARKUP = [
        '<div class="modal-backdrop xm-backdrop" id="xmExpensesModal" hidden>',
        '  <section class="modal xm-modal xm-modal--tall" role="dialog" aria-modal="true" aria-labelledby="xmExpensesTitle">',
        '    <button class="close-button" data-xm-close="xmExpensesModal" type="button" aria-label="إغلاق">×</button>',
        '    <div class="xm-body">',
        '    <header class="xm-head"><div><p class="eyebrow">المدفوعات</p><h2 id="xmExpensesTitle">المصاريف</h2></div></header>',
        '    <p class="xm-methods-hint">كل مصروف يُدفع من حساب وينقص رصيده، ويظهر في حركات الخزينة.</p>',
        '    <button class="xm-primary-pill xm-expense-add" id="xmAddExpense" type="button"><i class="fas fa-plus" aria-hidden="true"></i> إضافة مصروف</button>',
        '    <div id="xmExpenseFormHost"></div>',
        '    <div class="xm-treasury-log-head"><strong>سجل المصاريف</strong><span>الأحدث أولًا</span></div>',
        '    <div class="xm-expense-period" id="xmExpensePeriod" role="group" aria-label="الفترة الزمنية"></div>',
        '    <div class="xm-treasury-log xm-expense-list" id="xmExpenseList"></div>',
        '    <div class="xm-treasury-log-foot" id="xmExpenseFoot"></div>',
        '    </div>',
        '  </section>',
        '</div>'
    ].join('\n');

    function open() {
        var modal = el('xmExpensesModal');
        if (modal) {
            modal.hidden = false;
            modal.scrollTop = 0;
            var body = modal.querySelector('.xm-body');
            if (body) body.scrollTop = 0;
        }
        return loadExpenses(true)
            .then(function () { return ensureTreasuryData(false); })
            .then(render);
    }

    function bindForm() {
        var form = el('xmExpenseForm');
        if (!form) return;
        var methodSelect = el('xmExpenseMethod');
        if (methodSelect) methodSelect.addEventListener('change', updateAmountHint);
        form.addEventListener('submit', function (event) {
            event.preventDefault();
            var button = form.querySelector('button[type="submit"]');
            if (button) button.disabled = true;
            submitExpense().catch(function (error) {
                var host = el('xmExpenseError');
                if (host) {
                    host.textContent = error && error.message ? error.message : 'تعذر تسجيل المصروف.';
                    // On a phone the message sits below the button, often under the fold.
                    try { host.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (scrollError) { /* ignore */ }
                }
            }).then(function () {
                if (button) button.disabled = false;
            });
        });
    }

    function bind() {
        var openButton = el('xmMenuExpenses');
        if (openButton) {
            openButton.addEventListener('click', function () {
                open().catch(function (error) {
                    notify(error && error.message ? error.message : 'تعذر تحميل المصاريف.');
                });
            });
        }
        var addButton = el('xmAddExpense');
        if (addButton) {
            addButton.addEventListener('click', function () {
                state.formOpen = !state.formOpen;
                render();
            });
        }
        var modal = el('xmExpensesModal');
        if (!modal) return;
        modal.addEventListener('click', function (event) {
            var periodButton = event.target.closest('[data-xm-expense-period]');
            if (periodButton) {
                state.period = periodButton.getAttribute('data-xm-expense-period');
                render();
                return;
            }
            var closer = event.target.closest('[data-xm-close]');
            if (closer) {
                modal.hidden = true;
                return;
            }
            var remove = event.target.closest('[data-xm-expense-delete]');
            if (remove) {
                deleteExpense(remove.getAttribute('data-xm-expense-delete')).catch(function (error) {
                    notify(error && error.message ? error.message : 'تعذر حذف المصروف.');
                });
            }
        });
    }

    function boot() {
        if (state.ready) return;
        var menu = el('toolbarMenu');
        if (!menu) return;
        var holder = document.createElement('div');
        holder.innerHTML = MARKUP;
        while (holder.firstChild) document.body.appendChild(holder.firstChild);
        if (!el('xmMenuExpenses')) {
            var button = document.createElement('button');
            button.className = 'toolbar-menu-item';
            button.id = 'xmMenuExpenses';
            button.type = 'button';
            button.innerHTML = '<i class="fas fa-receipt" aria-hidden="true"></i><span>المصاريف</span>';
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
    document.addEventListener('visibilitychange', function () {
        if (!document.hidden) boot();
    });

    global.XMetalExpenses = {
        boot: boot,
        open: open,
        refresh: function () { return loadExpenses(true).then(render); },
        expenses: function () { return state.expenses.slice(); }
    };
})(window);
