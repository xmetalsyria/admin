(function () {
    'use strict';

    var $ = function (id) { return document.getElementById(id); };
    var helpers = window.XMetalReportsHelpers;
    var auth = window.firebaseAuth || null;
    var reportsSessionKey = 'xmetalSalesReportsSession:' + String(window.firebaseProjectId || 'idara');
    var activeUser = null;
    var database = null;
    var stockMetrics = null;
    var missingInvoiceDetails = 0;
    var authGeneration = 0;
    var allLines = [];
    var itemMap = Object.create(null);
    var categoryMap = Object.create(null);
    var activePeriod = 'week';
    var allExpenses = [];
    var activeSort = 'quantity';
    var activeReportTab = 'overview';
    var searchText = '';
    var activeDateRows = [];
    var activeProductRows = [];

    function escapeHtml(value) {
        return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, function (character) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&#39;', "'": '&#39;' }[character];
        });
    }

    function formatNumber(value) {
        return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(Number(value) || 0);
    }

    // The reports follow the same price display choice as the app: secondary only,
    // primary only, or both. Without a saved rate nothing is converted.
    var currencyDisplay = { enabled: false, rate: 0, mode: 'primary', name: 'ل.س' };

    function primaryText(value) {
        return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(Number(value) || 0) + ' $';
    }

    function secondaryText(value) {
        return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(Math.round(Number(value) || 0)) + ' ' + currencyDisplay.name;
    }

    function formatMoney(value) {
        var amount = Number(value) || 0;
        if (!currencyDisplay.enabled || !(currencyDisplay.rate > 0)) return primaryText(amount);
        if (currencyDisplay.mode === 'secondary') return secondaryText(amount * currencyDisplay.rate);
        if (currencyDisplay.mode === 'both') return primaryText(amount) + ' / ' + secondaryText(amount * currencyDisplay.rate);
        return primaryText(amount);
    }

    async function loadCurrencyDisplay() {
        try {
            var doc = await currentCollection('currencySettings').doc('settings').get();
            var saved = doc && doc.exists ? doc.data() || {} : {};
            var rate = Number(saved.exchangeRate);
            currencyDisplay = {
                enabled: Boolean(saved.secondaryCurrencyEnabled) && rate > 0,
                rate: rate > 0 ? rate : 0,
                mode: ['primary', 'secondary', 'both'].indexOf(saved.defaultPriceDisplayCurrency) !== -1
                    ? saved.defaultPriceDisplayCurrency : 'primary',
                name: saved.secondaryCurrencyName || 'ل.س'
            };
        } catch (error) {
            currencyDisplay = { enabled: false, rate: 0, mode: 'primary', name: 'ل.س' };
        }
    }

    function formatDate(timestamp) {
        return new Intl.DateTimeFormat('ar-SY-u-nu-latn', { dateStyle: 'medium' }).format(new Date(timestamp));
    }

    function showError(message) {
        var element = $('reportsError');
        element.textContent = message || '';
        element.hidden = !message;
    }

    function clearHandoff() {
        try { window.sessionStorage.removeItem(reportsSessionKey); } catch (error) {}
    }

    function readLaunchSession() {
        try {
            var handoff = JSON.parse(window.sessionStorage.getItem(reportsSessionKey));
            if (!handoff || !handoff.uid || !['guest', 'registered'].includes(handoff.accountType)) return null;
            return handoff;
        } catch (error) {
            return null;
        }
    }

    function returnToApplication() {
        clearHandoff();
        window.location.replace('index.html');
    }

    function offlineGuestFromHandoff(handoff) {
        return {
            uid: handoff.uid,
            isAnonymous: true,
            metadata: handoff.creationTime ? { creationTime: handoff.creationTime } : {},
            requiresGuestCreationTime: Boolean(handoff.requiresGuestCreationTime)
        };
    }

    function currentCollection(name) {
        if (!activeUser || !database) throw new Error('انتهت جلسة الحساب.');
        return database.collection('users').doc(activeUser.uid).collection(name);
    }

    function dataSnapshotData(snapshot) {
        return snapshot && typeof snapshot.data === 'function' ? snapshot.data() || {} : {};
    }

    var REVISIONS_KEY = 'xm-reports-revisions-v1';

    function storedRevisions() {
        try { return JSON.parse(localStorage.getItem(REVISIONS_KEY) || '{}') || {}; } catch (error) { return {}; }
    }

    function saveRevisions(revisions) {
        try { localStorage.setItem(REVISIONS_KEY, JSON.stringify(revisions || {})); } catch (error) { /* ignore */ }
    }

    async function readAccountRevisions() {
        try {
            var snapshot = await currentCollection('stats').doc('_sync').get();
            return snapshot.exists ? (snapshot.data() || {}) : {};
        } catch (error) {
            return null;
        }
    }

    function collectionRevision(revisions, name) {
        if (!revisions) return null;
        var value = Number(revisions['revision_' + name]);
        return Number.isFinite(value) ? value : 0;
    }

    // One small revision document tells the report page whether its data moved since the
    // last visit; unchanged collections come from the local Firestore cache instead of a
    // full server read.
    function boundedCollection(name, limit) {
        var collection = currentCollection(name);
        return limit ? collection.limit(limit) : collection;
    }

    async function getCollection(name, revisions, stored, limit) {
        var unchanged = revisions && stored &&
            collectionRevision(revisions, name) === collectionRevision(stored, name);
        if (unchanged) {
            try {
                var cached = await boundedCollection(name, limit).get({ source: 'cache' });
                if (cached && cached.docs.length) {
                    return cached.docs.map(function (doc) {
                        var data = dataSnapshotData(doc);
                        data.id = doc.id;
                        return data;
                    });
                }
            } catch (error) {
                console.warn('Unable to read the cached ' + name + ' for the report:', error);
            }
        }
        var snapshot;
        try {
            snapshot = await boundedCollection(name, limit).get({ source: 'server' });
        } catch (error) {
            snapshot = await boundedCollection(name, limit).get();
        }
        return snapshot.docs.map(function (doc) {
            var data = dataSnapshotData(doc);
            data.id = doc.id;
            return data;
        });
    }

    async function loadData(generation) {
        showError('');
        $('reportsLoading').hidden = false;
        $('reportsApp').hidden = true;
        try {
            var revisions = await readAccountRevisions();
            var stored = storedRevisions();
            var salesPromise = getCollection('sales', revisions, stored);
            var itemsPromise = getCollection('items', revisions, stored);
            var categoriesPromise = getCollection('categories', revisions, stored);
            var expensesPromise = getCollection('customerMovements', revisions, stored, 3000);
            await loadCurrencyDisplay();
            var results = await Promise.all([salesPromise, itemsPromise, categoriesPromise, expensesPromise]);
            if (generation !== authGeneration || !activeUser) return;

            var sales = results[0];
            var items = results[1];
            var categories = results[2];
            allExpenses = (results[3] || []).filter(function (movement) {
                return movement && movement.recordType === 'accountMovement' && movement.type === 'expense';
            });
            stockMetrics = helpers.inventoryMetrics(items);
            itemMap = Object.create(null);
            categoryMap = Object.create(null);
            items.forEach(function (item) {
                itemMap[String(item.id)] = item;
            });
            categories.forEach(function (category) {
                categoryMap[String(category.id)] = category;
            });

            var invoiceSummaries = sales.filter(function (sale) {
                return sale.type === 'invoice';
            });
            if (revisions) saveRevisions(revisions);
            var detailResults = await Promise.all(invoiceSummaries.map(function (sale) {
                var reference = currentCollection('sales').doc('_detail_' + (sale.saleId || sale.id));
                return reference.get({ source: 'server' }).catch(function () {
                    return reference.get();
                });
            }));
            if (generation !== authGeneration || !activeUser) return;

            var detailMap = Object.create(null);
            detailResults.forEach(function (snapshot, index) {
                if (!snapshot.exists) return;
                var sale = invoiceSummaries[index];
                var saleId = String(sale.saleId || sale.id || '');
                detailMap[saleId] = dataSnapshotData(snapshot).invoiceItems || [];
            });

            missingInvoiceDetails = invoiceSummaries.filter(function (sale) {
                var saleId = String(sale.saleId || sale.id || '');
                var detailLines = detailMap[saleId] || sale.invoiceItems;
                return !Array.isArray(detailLines) || !detailLines.length;
            }).length;
            allLines = [];
            sales.forEach(function (sale) {
                var saleId = String(sale.saleId || sale.id || '');
                if (sale.type === 'invoice') {
                    var lines = detailMap[saleId] || sale.invoiceItems || [];
                    if (!Array.isArray(lines)) lines = [];
                    allLines = allLines.concat(helpers.expandSale(sale, lines));
                } else {
                    allLines = allLines.concat(helpers.expandSale(sale, null));
                }
            });

            allLines.forEach(function (line) {
                var item = itemMap[line.itemId];
                if (item && item.name) line.itemName = item.name;
                if (item && item.categoryId) line.categoryId = item.categoryId;
            });

            $('reportsLoading').hidden = true;
            $('reportsApp').hidden = false;
            renderReports();
        } catch (error) {
            if (generation !== authGeneration) return;
            console.error('Unable to load reports:', error);
            $('reportsLoading').hidden = true;
            $('reportsApp').hidden = false;
            showError(error && error.message ? error.message : 'تعذر تحميل بيانات التحليلات.');
        }
    }

    function previousRange(range) {
        var duration = range.end - range.start + 1;
        return { start: range.start - duration, end: range.start - 1 };
    }

    // Expenses are money that left an account in the period, in the currency it was
    // paid in. Reports work in the primary currency, so a secondary expense is
    // converted with the saved rate; without a rate it is reported, not converted.
    function expenseTotalsInRange(range) {
        var result = { primary: 0, secondary: 0, count: 0, complete: true };
        allExpenses.forEach(function (expense) {
            var stamp = Number(expense.timestamp) || 0;
            if (stamp < range.start || stamp > range.end) return;
            var amount = Math.abs(Number(expense.amount) || 0);
            if (!amount) return;
            result.count += 1;
            if (expense.currency === 'secondary') {
                if (currencyDisplay.enabled && currencyDisplay.rate > 0) result.primary += amount / currencyDisplay.rate;
                else { result.secondary += amount; result.complete = false; }
            } else {
                result.primary += amount;
            }
        });
        return result;
    }

    function expensesValueText(expenses) {
        var text = formatMoney(expenses.primary);
        if (!expenses.complete) {
            text += ' + ' + secondaryText(expenses.secondary) + ' (بلا سعر صرف)';
        }
        return text;
    }

    function linesInRange(range) {
        return allLines.filter(function (line) {
            return line.timestamp >= range.start && line.timestamp <= range.end;
        });
    }

    function changeMarkup(change) {
        var isUp = change >= 0;
        var icon = isUp ? 'fa-arrow-trend-up' : 'fa-arrow-trend-down';
        return '<span class="reports-change ' + (isUp ? 'is-up' : 'is-down') + '"><i class="fas ' + icon + '"></i> ' +
            formatNumber(Math.abs(change)) + '%</span>';
    }

    function renderKpis(current, previous, comparison, expenses) {
        var net = current.profitKnown && expenses.complete ? current.profit - expenses.primary : null;
        var cards = [
            { label: 'إجمالي المبيعات', value: formatMoney(current.revenue), icon: 'fa-sack-dollar', color: '#2563eb', glow: 'rgba(59, 130, 246, .10)', change: comparison.revenue, detail: 'نسبة التغير عن الفترة السابقة' },
            { label: 'ربح المبيعات', value: current.profitKnown ? formatMoney(current.profit) : 'غير مكتمل', icon: 'fa-chart-line', color: '#0f766e', glow: 'rgba(20, 184, 166, .11)', change: comparison.profit, detail: 'الربح قبل المصاريف' },
            { label: 'مجموع المصاريف', value: expensesValueText(expenses), icon: 'fa-receipt', color: '#b45309', glow: 'rgba(180, 83, 9, .10)', change: null, detail: formatNumber(expenses.count) + ' مصروف في الفترة' },
            { label: 'صافي الربح بعد المصاريف', value: net === null ? 'غير مكتمل' : formatMoney(net), icon: 'fa-wallet', color: '#0e7490', glow: 'rgba(14, 116, 144, .10)', change: null, detail: 'ربح المبيعات ناقص المصاريف' },
            { label: 'هامش الربح', value: current.margin === null ? 'غير متاح' : formatNumber(current.margin) + '%', icon: 'fa-percent', color: '#7c3aed', glow: 'rgba(124, 58, 237, .10)', change: null, detail: 'الربح من إجمالي المبيعات' },
            { label: 'عدد الوحدات', value: formatNumber(current.quantity), icon: 'fa-boxes-stacked', color: '#d97706', glow: 'rgba(217, 119, 6, .10)', change: comparison.quantity, detail: 'الكمية المباعة' },
            { label: 'عدد العمليات', value: formatNumber(current.transactions), icon: 'fa-receipt', color: '#e11d48', glow: 'rgba(225, 29, 72, .09)', change: comparison.transactions, detail: 'فواتير ومبيعات منفصلة' },
            { label: 'متوسط العملية', value: formatMoney(current.transactions ? current.revenue / current.transactions : 0), icon: 'fa-calculator', color: '#0891b2', glow: 'rgba(8, 145, 178, .10)', change: null, detail: 'متوسط قيمة كل عملية' }
        ];
        renderProfitReconcile(current, expenses);
        $('reportsKpis').innerHTML = cards.map(function (card) {
            return '<article class="reports-kpi" style="--kpi-color:' + card.color + ';--kpi-glow:' + card.glow + '">' +
                '<div class="reports-kpi-head"><span>' + card.label + '</span><span class="reports-kpi-icon"><i class="fas ' + card.icon + '" aria-hidden="true"></i></span></div>' +
                '<strong>' + card.value + '</strong>' +
                '<div class="reports-kpi-footer">' + (card.change === null ? '' : changeMarkup(card.change)) + '<span>' + card.detail + '</span></div>' +
                '</article>';
        }).join('');
    }

    function renderProfitReconcile(current, expenses) {
        var host = $('reportsProfitReconcile');
        if (!host) return;
        var net = current.profitKnown && expenses.complete ? current.profit - expenses.primary : null;
        host.innerHTML = '<span>ربح المبيعات</span><strong>' + (current.profitKnown ? formatMoney(current.profit) : 'غير مكتمل') + '</strong>' +
            '<span class="reports-reconcile-sign">−</span>' +
            '<span>مجموع المصاريف</span><strong>' + expensesValueText(expenses) + '</strong>' +
            '<span class="reports-reconcile-sign">=</span>' +
            '<span>صافي الربح بعد المصاريف</span><strong class="' + (net !== null && net < 0 ? 'reports-profit-negative' : 'reports-profit-positive') + '">' +
            (net === null ? 'غير مكتمل' : formatMoney(net)) + '</strong>';
    }

    function renderInventoryMetrics(metrics) {
        if (!metrics) return;
        var cards = [
            { label: 'رأس المال بالتكلفة', value: formatMoney(metrics.capital), note: metrics.capitalComplete ? 'تكلفة الكميات المتوفرة' : 'المجموع المعروف؛ ' + formatNumber(metrics.productsMissingCost) + ' بلا تكلفة' + (metrics.productsMissingQuantity ? '، ' + formatNumber(metrics.productsMissingQuantity) + ' بكميات غير صالحة' : ''), icon: 'fa-vault', tone: 'capital' },
            { label: 'قيمة المخزون بسعر البيع', value: formatMoney(metrics.retailValue), note: metrics.retailValueComplete ? 'قيمة نظرية بحسب الأسعار الحالية' : 'المجموع المعروف؛ ' + formatNumber(metrics.productsMissingSalePrice) + ' بلا سعر بيع' + (metrics.productsMissingQuantity ? '، ' + formatNumber(metrics.productsMissingQuantity) + ' بكميات غير صالحة' : ''), icon: 'fa-tags', tone: 'retail' },
            { label: 'الربح الإجمالي المتوقع', value: metrics.potentialProfitComplete ? formatMoney(metrics.potentialProfit) : 'غير مكتمل', note: 'تقدير قبل المصاريف والخصومات', icon: 'fa-chart-pie', tone: 'profit' },
            { label: 'قيمة الأصناف', value: formatNumber(metrics.productCount), note: 'إجمالي المنتجات المسجلة', icon: 'fa-boxes-stacked', tone: 'items' },
            { label: 'أصناف متوفرة', value: formatNumber(metrics.availableProductCount), note: 'لديها كمية أكبر من صفر', icon: 'fa-box-open', tone: 'available' },
            { label: 'إجمالي القطع', value: formatNumber(metrics.unitCount), note: formatNumber(metrics.outOfStockProductCount) + ' صنف نافد', icon: 'fa-cubes', tone: 'units' }
        ];
        $('reportsStockKpis').innerHTML = cards.map(function (card) {
            return '<article class="reports-stock-kpi reports-stock-' + card.tone + '">' +
                '<div class="reports-stock-kpi-top"><span class="reports-stock-icon"><i class="fas ' + card.icon + '" aria-hidden="true"></i></span><small>' + card.label + '</small></div>' +
                '<strong>' + card.value + '</strong><span class="reports-stock-note">' + card.note + '</span></article>';
        }).join('');
        $('reportsStockAsOf').textContent = 'حسب الرصيد الحالي';
    }

    function renderDataQuality(current) {
        var status = $('reportsDataQuality');
        var notices = [];
        if (current.missingProfitCount) {
            notices.push('تعذر احتساب ربح ' + formatNumber(current.missingProfitCount) +
                ' من بنود البيع لعدم توفر تكلفة الشراء التاريخية.');
        }
        if (missingInvoiceDetails) {
            notices.push('تعذر تحليل تفاصيل ' + formatNumber(missingInvoiceDetails) + ' فاتورة لعدم توفر بنودها.');
        }
        if (stockMetrics && stockMetrics.productsMissingQuantity) {
            notices.push('هناك ' + formatNumber(stockMetrics.productsMissingQuantity) + ' منتجات بكمية غير صالحة؛ استُبعدت من تقييم المخزون.');
        }
        if (!notices.length) {
            status.hidden = true;
            status.textContent = '';
            return;
        }
        status.hidden = false;
        status.textContent = 'تنبيه دقة: ' + notices.join(' ') +
            ' لا تُعرض الأرباح أو تقييمات المخزون الناقصة على أنها أرقام مكتملة.';
    }

    function drawTrend(rows) {
        var canvas = $('reportsTrendChart');
        var context = canvas.getContext('2d');
        var rect = canvas.getBoundingClientRect();
        var ratio = window.devicePixelRatio || 1;
        canvas.width = Math.max(1, Math.round(rect.width * ratio));
        canvas.height = Math.max(1, Math.round(rect.height * ratio));
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        var width = rect.width;
        var height = rect.height;
        context.clearRect(0, 0, width, height);
        if (!rows.length) {
            context.fillStyle = '#94a3b8';
            context.font = '600 13px Arial';
            context.textAlign = 'center';
            context.fillText('لا توجد بيانات ضمن هذه الفترة', width / 2, height / 2);
            return;
        }
        var padding = { left: 64, right: 12, top: 12, bottom: 32 };
        var chartWidth = width - padding.left - padding.right;
        var chartHeight = height - padding.top - padding.bottom;
        var plottedValues = rows.reduce(function (values, row) {
            values.push(row.revenue);
            if (row.hasProfit) values.push(row.profit);
            return values;
        }, [0]);
        var maxValue = Math.max.apply(null, plottedValues);
        var minValue = Math.min.apply(null, plottedValues);
        var valueRange = Math.max(1, maxValue - minValue);
        var step = rows.length > 1 ? chartWidth / (rows.length - 1) : chartWidth;

        var rootStyle = getComputedStyle(document.documentElement);
        context.strokeStyle = rootStyle.getPropertyValue('--line').trim() || '#e2e8f0';
        context.lineWidth = 1;
        for (var grid = 0; grid < 5; grid++) {
            var y = padding.top + chartHeight * grid / 4;
            context.beginPath();
            context.moveTo(padding.left, y);
            context.lineTo(width - padding.right, y);
            context.stroke();
            context.fillStyle = rootStyle.getPropertyValue('--muted').trim() || '#94a3b8';
            context.font = '10px CairoLocal, Arial, sans-serif';
            context.textAlign = 'right';
            context.fillText(formatMoney(maxValue - valueRange * grid / 4), padding.left - 7, y + 3);
        }

        function drawSeries(field, color) {
            context.beginPath();
            var isDrawing = false;
            rows.forEach(function (row, index) {
                if (field === 'profit' && !row.hasProfit) {
                    isDrawing = false;
                    return;
                }
                var x = padding.left + index * step;
                var y = padding.top + chartHeight - ((row[field] - minValue) / valueRange) * chartHeight;
                if (!isDrawing) context.moveTo(x, y); else context.lineTo(x, y);
                isDrawing = true;
            });
            context.strokeStyle = color;
            context.lineWidth = 2.5;
            context.lineJoin = 'round';
            context.stroke();
            rows.forEach(function (row, index) {
                if (field === 'profit' && !row.hasProfit) return;
                var x = padding.left + index * step;
                var y = padding.top + chartHeight - ((row[field] - minValue) / valueRange) * chartHeight;
                context.beginPath();
                context.arc(x, y, 3, 0, Math.PI * 2);
                context.fillStyle = color;
                context.fill();
            });
        }
        drawSeries('revenue', rootStyle.getPropertyValue('--blue').trim() || '#3b82f6');
        drawSeries('profit', rootStyle.getPropertyValue('--green').trim() || '#14b8a6');

        context.fillStyle = rootStyle.getPropertyValue('--muted').trim() || '#94a3b8';
        context.font = '11px CairoLocal, Arial, sans-serif';
        context.textAlign = 'center';
        var labelCount = Math.min(rows.length, 8);
        for (var labelIndex = 0; labelIndex < labelCount; labelIndex++) {
            var rowIndex = Math.round(labelIndex * (rows.length - 1) / Math.max(1, labelCount - 1));
            var row = rows[rowIndex];
            var x = padding.left + rowIndex * step;
            context.fillText(formatDate(row.timestamp).replace(/ \d{4}.*/, '').replace('،', ''), x, height - 8);
        }
    }

    function renderHighlights(current, dailyRows, products) {
        var bestSales = dailyRows.slice().sort(function (a, b) { return b.revenue - a.revenue; })[0];
        var worstSales = dailyRows.slice().sort(function (a, b) { return a.revenue - b.revenue; })[0];
        var completeProfitDays = dailyRows.filter(function (row) { return row.hasProfit; });
        var bestProfit = completeProfitDays.slice().sort(function (a, b) { return b.profit - a.profit; })[0];
        var worstProfit = completeProfitDays.slice().sort(function (a, b) { return a.profit - b.profit; })[0];
        var topProduct = products.slice().sort(function (a, b) { return b.quantity - a.quantity; })[0];
        var highlights = [
            { icon: 'fa-crown', label: 'أكثر منتج مبيعًا', name: topProduct ? topProduct.itemName : 'لا توجد بيانات', value: topProduct ? formatNumber(topProduct.quantity) + ' قطعة' : '—' },
            { icon: 'fa-calendar-check', label: 'أفضل يوم مبيعات', name: bestSales ? formatDate(bestSales.timestamp) : 'لا توجد بيانات', value: bestSales ? formatMoney(bestSales.revenue) : '—' },
            { icon: 'fa-calendar-xmark', label: 'أسوأ يوم مبيعات', name: worstSales ? formatDate(worstSales.timestamp) : 'لا توجد بيانات', value: worstSales ? formatMoney(worstSales.revenue) : '—' },
            { icon: 'fa-coins', label: 'أكثر يوم أرباحًا', name: bestProfit ? formatDate(bestProfit.timestamp) : 'بيانات الربح غير مكتملة', value: bestProfit ? formatMoney(bestProfit.profit) : '—' },
            { icon: 'fa-circle-exclamation', label: 'أقل يوم أرباحًا', name: worstProfit ? formatDate(worstProfit.timestamp) : 'بيانات الربح غير مكتملة', value: worstProfit ? formatMoney(worstProfit.profit) : '—' }
        ];
        $('reportsHighlights').innerHTML = highlights.map(function (item) {
            return '<div class="reports-highlight"><span class="reports-highlight-icon"><i class="fas ' + item.icon + '" aria-hidden="true"></i></span>' +
                '<div><small>' + item.label + '</small><strong>' + escapeHtml(item.name) + '</strong><strong>' + item.value + '</strong></div></div>';
        }).join('');
    }

    function renderProductChart(products) {
        var sorted = products.slice().sort(function (a, b) {
            if (activeSort === 'revenue') return b.revenue - a.revenue;
            if (activeSort === 'profit') return Number(b.hasProfit) - Number(a.hasProfit) || b.profit - a.profit;
            if (activeSort === 'margin') return Number(b.hasProfit) - Number(a.hasProfit) || (b.margin || 0) - (a.margin || 0);
            return b.quantity - a.quantity;
        }).slice(0, 8);
        var max = Math.max.apply(null, sorted.map(function (row) {
            return activeSort === 'revenue' ? row.revenue : activeSort === 'profit' ? row.profit : activeSort === 'margin' ? row.margin : row.quantity;
        }).concat([1]));
        $('reportsProductChart').innerHTML = sorted.length ? sorted.map(function (row) {
            var value = activeSort === 'revenue' ? row.revenue : activeSort === 'profit' ? row.profit : activeSort === 'margin' ? row.margin : row.quantity;
            var metricKnown = (activeSort !== 'profit' && activeSort !== 'margin') || row.hasProfit;
            var display = activeSort === 'revenue' || activeSort === 'profit' ? formatMoney(value) :
                activeSort === 'margin' ? formatNumber(value) + '%' : formatNumber(value);
            if (!metricKnown || value === null) display = '—';
            return '<div class="reports-bar-row"><span class="reports-bar-name">' + escapeHtml(row.itemName) +
                '</span><div class="reports-bar-track"><span style="width:' + Math.max(2, value / max * 100).toFixed(2) + '%"></span></div>' +
                '<span class="reports-bar-value">' + display + '</span></div>';
        }).join('') : '<p class="reports-empty">لا توجد بيانات منتجات لهذه الفترة.</p>';
    }

    function renderDayCards(dailyRows) {
        var salesSorted = dailyRows.slice().sort(function (a, b) { return b.revenue - a.revenue; });
        var completeProfitDays = dailyRows.filter(function (row) { return row.hasProfit; });
        var profitSorted = completeProfitDays.slice().sort(function (a, b) { return b.profit - a.profit; });
        var salesSortedLow = dailyRows.slice().sort(function (a, b) { return a.revenue - b.revenue; });
        var profitSortedLow = completeProfitDays.slice().sort(function (a, b) { return a.profit - b.profit; });
        var cards = [
            { title: 'أفضل مبيعات', row: salesSorted[0], icon: 'fa-arrow-trend-up', worst: false, field: 'revenue' },
            { title: 'أسوأ مبيعات', row: salesSortedLow[0], icon: 'fa-arrow-trend-down', worst: true, field: 'revenue' },
            { title: 'أفضل أرباح', row: profitSorted[0], icon: 'fa-coins', worst: false, field: 'profit' },
            { title: 'أسوأ أرباح', row: profitSortedLow[0], icon: 'fa-arrow-down-wide-short', worst: true, field: 'profit' }
        ];
        $('reportsDayCards').innerHTML = cards.map(function (card) {
            return '<div class="reports-day-card' + (card.worst ? ' is-worst' : '') + '"><i class="fas ' + card.icon + '" aria-hidden="true"></i>' +
                '<div><small>' + card.title + '</small><strong>' + (card.row ? escapeHtml(formatDate(card.row.timestamp)) : 'لا توجد بيانات مكتملة') + '</strong>' +
                '<strong>' + (card.row ? formatMoney(card.row[card.field]) : '—') + '</strong></div></div>';
        }).join('');
    }

    function renderProductTable(products) {
        var filtered = products.filter(function (row) {
            return !searchText || row.itemName.toLowerCase().includes(searchText);
        });
        filtered.sort(function (a, b) { return b[activeSort] - a[activeSort]; });
        $('reportsProductTable').innerHTML = filtered.length ? filtered.map(function (row, index) {
            var profitClass = row.profit >= 0 ? 'reports-profit-positive' : 'reports-profit-negative';
            return '<tr><td data-label="المنتج"><div class="reports-product-name"><span class="reports-product-rank">' + (index + 1) + '</span><strong>' +
                escapeHtml(row.itemName) + '</strong></div></td>' +
                '<td data-label="الكمية">' + formatNumber(row.quantity) + '</td>' +
                '<td data-label="المبيعات">' + formatMoney(row.revenue) + '</td>' +
                '<td data-label="الربح" class="' + profitClass + '">' + (row.hasProfit ? formatMoney(row.profit) : '—') + '</td>' +
                '<td data-label="الهامش">' + (row.margin === null ? '—' : formatNumber(row.margin)) + '%</td>' +
                '<td data-label="العمليات">' + formatNumber(row.transactions) + '</td>' +
                '<td data-label="متوسط السعر">' + formatMoney(row.averagePrice) + '</td></tr>';
        }).join('') : '<tr><td colspan="7" style="text-align:center;color:#94a3b8">لا توجد منتجات مطابقة للبحث أو الفترة.</td></tr>';
    }

    function renderComparison(current, previous) {
        var comparison = helpers.compareTotals(current, previous);
        var cards = [
            ['المبيعات', comparison.revenue],
            ['الربح', comparison.profit],
            ['الكمية', comparison.quantity],
            ['العمليات', comparison.transactions]
        ];
        $('reportsComparison').innerHTML = cards.map(function (card) {
            var known = card[1] !== null;
            return '<div class="reports-comparison-card"><small>' + card[0] + '</small><strong class="' +
                (known ? (card[1] >= 0 ? 'reports-profit-positive' : 'reports-profit-negative') : '') + '">' +
                (known ? (card[1] >= 0 ? '+' : '') + formatNumber(card[1]) + '%' : 'غير مكتمل') + '</strong></div>';
        }).join('');

        var profitGrowth = previous.profit ? (current.profit - previous.profit) / Math.abs(previous.profit) * 100 : (current.profit ? 100 : 0);
        var revenueGrowth = previous.revenue ? (current.revenue - previous.revenue) / Math.abs(previous.revenue) * 100 : (current.revenue ? 100 : 0);
        var salesVelocity = previous.transactions ? (current.transactions - previous.transactions) / previous.transactions * 100 : 0;
        $('reportsGrowth').innerHTML =
            '<div class="reports-growth-card"><small>نمو المبيعات</small><strong class="' + (revenueGrowth >= 0 ? 'reports-profit-positive' : 'reports-profit-negative') + '">' + (revenueGrowth >= 0 ? '+' : '') + formatNumber(revenueGrowth) + '%</strong></div>' +
            '<div class="reports-growth-card"><small>نمو الأرباح</small><strong class="' + (current.profitKnown && previous.profitKnown ? (profitGrowth >= 0 ? 'reports-profit-positive' : 'reports-profit-negative') : '') + '">' + (current.profitKnown && previous.profitKnown ? (profitGrowth >= 0 ? '+' : '') + formatNumber(profitGrowth) + '%' : 'غير مكتمل') + '</strong></div>' +
            '<div class="reports-growth-card"><small>سرعة العمليات</small><strong>' + (salesVelocity >= 0 ? '+' : '') + formatNumber(salesVelocity) + '%</strong></div>' +
            '<div class="reports-growth-card"><small>هامش الربح الحالي</small><strong>' + formatNumber(current.margin) + '%</strong></div>';
    }

    function renderReports() {
        var range = helpers.rangeForPeriod(activePeriod, new Date());
        var priorRange = previousRange(range);
        var currentLines = linesInRange(range);
        var previousLines = linesInRange(priorRange);
        var current = helpers.totals(currentLines);
        var previous = helpers.totals(previousLines);
        var comparison = helpers.compareTotals(current, previous);
        var products = helpers.productRows(currentLines);
        var daily = helpers.dailyRows(currentLines);

        activeDateRows = daily;
        activeProductRows = products;
        renderKpis(current, previous, comparison, expenseTotalsInRange(range));
        renderInventoryMetrics(stockMetrics);
        renderDataQuality(current);
        drawTrend(daily);
        renderHighlights(current, daily, products);
        renderProductChart(products);
        renderDayCards(daily);
        renderProductTable(products);
        renderComparison(current, previous);

        $('reportsRecordCount').textContent = formatNumber(current.transactions) + ' عملية · ' + formatNumber(current.quantity) + ' وحدة';
        $('reportsUpdatedAt').textContent = 'آخر تحديث: ' + new Intl.DateTimeFormat('ar-SY-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date());
        window.requestAnimationFrame(function () { drawTrend(daily); });
    }

    function exportCsv() {
        var rows = [['المنتج', 'الكمية', 'المبيعات', 'الربح', 'الهامش%', 'عدد العمليات', 'متوسط السعر']];
        activeProductRows.forEach(function (row) {
            rows.push([row.itemName, row.quantity, row.revenue, row.profit, row.margin, row.transactions, row.averagePrice]);
        });
        var csv = '\ufeff' + rows.map(function (row) {
            return row.map(function (value) {
                var text = String(value === null || value === undefined ? '' : value);
                return '"' + text.replace(/"/g, '""') + '"';
            }).join(',');
        }).join('\r\n');
        var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
        var link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = 'sales-report-' + new Date().toISOString().slice(0, 10) + '.csv';
        document.body.appendChild(link);
        link.click();
        setTimeout(function () {
            URL.revokeObjectURL(link.href);
            link.remove();
        }, 1000);
    }

    async function initializeRegisteredUser(user, generation) {
        if (!user || user.uid !== activeUser.uid || user.isAnonymous) return;
        var persistence = await window.firebaseDbPersistenceReady;
        if (generation !== authGeneration || !activeUser) return;
        if (persistence && persistence.error) throw persistence.error;
        database = window.getFirebaseDb();
        await loadData(generation);
    }

    async function initializeGuestUser(user, generation) {
        if (!window.XMetalGuestLocalStore) throw new Error('طبقة الحساب التجريبي غير متاحة.');
        var creationTime = user.metadata && user.metadata.creationTime ? Date.parse(user.metadata.creationTime) : NaN;
        var guestAccount = await window.XMetalGuestLocalStore.ensureGuestAccount(
            user.uid,
            Number.isFinite(creationTime) ? creationTime : undefined,
            Boolean(user.requiresGuestCreationTime)
        );
        if (generation !== authGeneration || !activeUser) return;
        if (guestAccount.status !== 'approved') throw new Error('الحساب التجريبي غير متاح للتحليلات.');
        database = window.XMetalGuestLocalStore.forUser(user.uid);
        await database.ready;
        await loadData(generation);
    }

    function bindAuthentication() {
        var handoff = readLaunchSession();
        if (!handoff) {
            returnToApplication();
            return;
        }
        [$('reportsBackLink'), $('reportsBackAction')].forEach(function (link) {
            link.addEventListener('click', clearHandoff);
        });

        function initializeForHandoffUser(user, generation) {
            if (!user || user.uid !== handoff.uid ||
                Boolean(user.isAnonymous) !== (handoff.accountType === 'guest')) {
                returnToApplication();
                return;
            }
            activeUser = user;
            var promise = user.isAnonymous
                ? initializeGuestUser(user, generation)
                : initializeRegisteredUser(user, generation);
            promise.catch(function (error) {
                if (generation !== authGeneration) return;
                console.error('Unable to initialize reports:', error);
                $('reportsLoading').hidden = true;
                $('reportsApp').hidden = false;
                showError(error && error.message ? error.message : 'تعذر تهيئة صفحة التحليلات.');
            });
        }

        if (!auth || typeof auth.onAuthStateChanged !== 'function') {
            if (handoff.accountType === 'guest') {
                activeUser = offlineGuestFromHandoff(handoff);
                authGeneration++;
                initializeGuestUser(activeUser, authGeneration).catch(function (error) {
                    $('reportsLoading').hidden = true;
                    $('reportsApp').hidden = false;
                    showError(error.message || 'تعذر تهيئة صفحة التحليلات.');
                });
            } else {
                returnToApplication();
            }
            return;
        }
        auth.onAuthStateChanged(function (user) {
            authGeneration++;
            var generation = authGeneration;
            if (!user && handoff.accountType === 'guest') {
                activeUser = offlineGuestFromHandoff(handoff);
                initializeGuestUser(activeUser, generation).catch(function (error) {
                    if (generation !== authGeneration) return;
                    showError(error.message || 'تعذر تهيئة صفحة التحليلات.');
                });
                return;
            }
            initializeForHandoffUser(user, generation);
        }, function () {
            if (handoff.accountType === 'guest') {
                activeUser = offlineGuestFromHandoff(handoff);
                authGeneration++;
                initializeGuestUser(activeUser, authGeneration).catch(function (error) {
                    showError(error.message || 'تعذر تهيئة صفحة التحليلات.');
                });
            } else {
                returnToApplication();
            }
        });
    }

    function bindActions() {
        document.querySelectorAll('[data-report-tab]').forEach(function (button) {
            button.addEventListener('click', function () {
                activeReportTab = button.dataset.reportTab;
                document.querySelectorAll('[data-report-tab]').forEach(function (tab) {
                    var selected = tab === button;
                    tab.classList.toggle('is-active', selected);
                    tab.setAttribute('aria-selected', selected ? 'true' : 'false');
                });
                document.querySelectorAll('[data-report-panel]').forEach(function (panel) {
                    panel.hidden = panel.dataset.reportPanel !== activeReportTab;
                });
                if (activeReportTab === 'trends') {
                    window.requestAnimationFrame(function () { drawTrend(activeDateRows); });
                }
            });
        });
        document.querySelectorAll('[data-period]').forEach(function (button) {
            button.addEventListener('click', function () {
                activePeriod = button.dataset.period;
                document.querySelectorAll('[data-period]').forEach(function (entry) {
                    entry.classList.toggle('is-active', entry === button);
                });
                renderReports();
            });
        });
        $('reportsRefreshButton').addEventListener('click', function () {
            if (!activeUser) return;
            loadData(authGeneration);
        });
        $('reportsExportButton').addEventListener('click', exportCsv);
        $('reportsProductSort').addEventListener('change', function () {
            activeSort = $('reportsProductSort').value;
            renderProductChart(activeProductRows);
            renderProductTable(activeProductRows);
        });
        $('reportsProductSearch').addEventListener('input', function () {
            searchText = String($('reportsProductSearch').value || '').trim().toLowerCase();
            renderProductTable(activeProductRows);
        });
        document.querySelectorAll('th[data-sort]').forEach(function (header) {
            header.addEventListener('click', function () {
                activeSort = header.dataset.sort;
                $('reportsProductSort').value = ['quantity', 'revenue', 'profit', 'margin'].includes(activeSort) ? activeSort : 'quantity';
                renderProductTable(activeProductRows);
            });
        });
        window.addEventListener('resize', function () {
            clearTimeout(window.__reportsResizeTimer);
            window.__reportsResizeTimer = setTimeout(renderReports, 120);
        });
    }

    document.addEventListener('DOMContentLoaded', function () {
        bindActions();
        bindAuthentication();
    });
})();
