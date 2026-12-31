(function (global) {
    'use strict';

    function finiteNumber(value) {
        if (value === null || value === undefined || (typeof value === 'string' && !value.trim())) return null;
        var text = String(value).trim();
        if (text.indexOf(',') !== -1) {
            if (!/^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d*)?$/.test(text)) return null;
            text = text.replace(/,/g, '');
        }
        var parsed = Number(text);
        return Number.isFinite(parsed) ? parsed : null;
    }

    function normalizeRackNumber(value) {
        if (typeof value === 'number') {
            return Number.isSafeInteger(value) && value > 0 ? value : null;
        }
        if (value === null || value === undefined) return null;
        var text = String(value).trim()
            .replace(/[٠-٩]/g, function (digit) { return String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)); })
            .replace(/[۰-۹]/g, function (digit) { return String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)); });
        var match = text.match(/^(?:(?:ال)?رف\s*)?(\d+)$/);
        if (!match) return null;
        var rackNumber = Number(match[1]);
        return Number.isSafeInteger(rackNumber) && rackNumber > 0 ? rackNumber : null;
    }

    function formatRackLocation(value) {
        var rackNumber = normalizeRackNumber(value);
        return rackNumber === null ? '' : 'الرف ' + rackNumber;
    }

    function formatCurrencyInput(value) {
        var amount = finiteNumber(value);
        return amount === null ? null : new Intl.NumberFormat('en-US', { maximumFractionDigits: 20 }).format(amount);
    }

    function formatSecondaryCurrencyAmount(value) {
        var amount = finiteNumber(value);
        if (amount === null) return null;
        var wholeAmount = Math.trunc(amount);
        return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(wholeAmount === 0 ? 0 : wholeAmount);
    }

    function formatSecondaryCurrencyDisplayAmount(value) {
        var amount = finiteNumber(value);
        if (amount === null) return null;
        var wholeAmount = Math.round(amount);
        return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(wholeAmount === 0 ? 0 : wholeAmount);
    }

    function convertCurrencyToPrimary(value, mode, exchangeRate) {
        var amount = finiteNumber(value);
        if (amount === null) return null;
        if (mode !== 'secondary') return amount;
        var rate = finiteNumber(exchangeRate);
        if (rate === null || rate <= 0) return null;
        var primaryAmount = amount / rate;
        return Number.isFinite(primaryAmount) ? primaryAmount : null;
    }

    function shouldDisplayMissingRateNotice(secondaryEnabled, displayMode) {
        return secondaryEnabled === true && (displayMode === 'secondary' || displayMode === 'both');
    }

    function formatExportFilenameSuffix(timestamp, exportNumber) {
        if (!Number.isSafeInteger(timestamp) || timestamp < 0 ||
            !Number.isSafeInteger(exportNumber) || exportNumber < 1) {
            throw new Error('وقت أو رقم التصدير غير صالح.');
        }
        var date = new Date(timestamp);
        function pad(value, length) {
            return String(value).padStart(length, '0');
        }
        return pad(date.getFullYear(), 4) + pad(date.getMonth() + 1, 2) + pad(date.getDate(), 2) +
            '-' + pad(date.getHours(), 2) + pad(date.getMinutes(), 2) + pad(date.getSeconds(), 2) +
            '-' + pad(date.getMilliseconds(), 3) + '-export-' + pad(exportNumber, 4);
    }

    function calculateInvoiceTotals(lines, discountMode, discountValue) {
        var quantity = 0;
        var subtotal = 0;
        var cost = 0;
        var missingCost = false;
        (Array.isArray(lines) ? lines : []).forEach(function (line) {
            var lineQuantity = Number(line && line.quantity) || 0;
            var unitPrice = Number(line && line.unitPrice) || 0;
            var purchasePrice = finiteNumber(line && line.purchasePriceAtTime);
            quantity += lineQuantity;
            subtotal += lineQuantity * unitPrice;
            if (purchasePrice === null) missingCost = true;
            else cost += lineQuantity * purchasePrice;
        });
        subtotal = Number(subtotal.toFixed(10));
        cost = missingCost ? null : Number(cost.toFixed(10));
        var value = Math.max(0, Number(discountValue) || 0);
        var discountAmount = discountMode === 'percentage'
            ? Number((subtotal * Math.min(value, 100) / 100).toFixed(10))
            : discountMode === 'amount'
                ? Math.min(subtotal, Number(value.toFixed(10)))
                : 0;
        var totalAmount = Number(Math.max(0, subtotal - discountAmount).toFixed(10));
        return {
            quantity: Number(quantity.toFixed(2)),
            subtotal: subtotal,
            cost: cost,
            discountAmount: discountAmount,
            totalAmount: totalAmount,
            profit: cost === null ? null : Number((totalAmount - cost).toFixed(10))
        };
    }

    function profitForSale(sale) {
        if (!sale || typeof sale !== 'object') return null;
        var storedProfit = finiteNumber(sale.profit);
        if (storedProfit !== null) return storedProfit;

        if (sale.type === 'invoice') {
            var lines = Array.isArray(sale.invoiceItems) ? sale.invoiceItems : [];
            if (!lines.length || lines.some(function (line) {
                return finiteNumber(line && line.quantity) === null ||
                    finiteNumber(line && line.unitPrice) === null ||
                    finiteNumber(line && line.purchasePriceAtTime) === null;
            })) return null;

            var discount = sale.discount || {};
            var discountMode = sale.discountMode || discount.mode ||
                (finiteNumber(sale.discountAmount) > 0 ? 'amount' : null);
            var discountValue = discountMode === 'percentage'
                ? finiteNumber(sale.discountValue)
                : finiteNumber(sale.discountAmount);
            if (discountValue === null) {
                discountValue = discountMode === 'percentage'
                    ? finiteNumber(discount.value)
                    : finiteNumber(discount.amount);
            }
            if (discountValue === null) discountValue = 0;
            var calculated = calculateInvoiceTotals(lines, discountMode, discountValue);
            var storedTotal = finiteNumber(sale.totalAmount);
            return calculated.cost === null
                ? null
                : storedTotal === null ? calculated.profit : storedTotal - calculated.cost;
        }

        var quantity = finiteNumber(sale.quantity);
        var unitPrice = finiteNumber(sale.unitPrice);
        var purchasePrice = finiteNumber(sale.purchasePriceAtTime);
        return quantity === null || unitPrice === null || purchasePrice === null
            ? null
            : (unitPrice - purchasePrice) * quantity;
    }

    function emptyDailyProfitContribution() {
        return {
            salesPrimary: 0,
            salesSecondary: 0,
            profitPrimary: 0,
            profitSecondary: 0,
            saleCount: 0,
            missingProfitCount: 0,
            missingProfitRateCount: 0,
            missingSalesRateCount: 0
        };
    }

    function saleTotalPrimary(sale) {
        var total = finiteNumber(sale.totalAmount);
        if (total !== null) return total;
        if (sale.type === 'invoice') {
            var gross = finiteNumber(sale.grossAmount);
            if (gross === null) {
                var lines = Array.isArray(sale.invoiceItems) ? sale.invoiceItems : [];
                if (!lines.length || lines.some(function (line) {
                    return finiteNumber(line && line.quantity) === null || finiteNumber(line && line.unitPrice) === null;
                })) return 0;
                gross = lines.reduce(function (sum, line) {
                    return sum + finiteNumber(line.quantity) * finiteNumber(line.unitPrice);
                }, 0);
            }
            return Math.max(0, gross - (finiteNumber(sale.discountAmount) || 0));
        }
        var quantity = finiteNumber(sale.quantity);
        var unitPrice = finiteNumber(sale.unitPrice);
        return quantity === null || unitPrice === null ? 0 : quantity * unitPrice;
    }

    function dailyProfitContribution(sale) {
        var empty = emptyDailyProfitContribution();
        if (!sale || sale.status === 'cancelled') return empty;
        var total = saleTotalPrimary(sale);
        var profit = profitForSale(sale);
        var rate = finiteNumber(sale.exchangeRateAtSale);
        var validRate = sale.secondaryCurrencyEnabledAtSale !== false && rate !== null && rate > 0;
        return {
            salesPrimary: total,
            salesSecondary: validRate ? total * rate : 0,
            profitPrimary: profit === null ? 0 : profit,
            profitSecondary: profit === null || !validRate ? 0 : profit * rate,
            saleCount: 1,
            missingProfitCount: profit === null ? 1 : 0,
            missingProfitRateCount: profit !== null && !validRate ? 1 : 0,
            missingSalesRateCount: !validRate ? 1 : 0
        };
    }

    function isDailyProfitSaleRecord(sale) {
        return Boolean(sale && sale.type !== 'invoice-counter' && sale.type !== 'operation-counter');
    }

    function virtualListWindow(itemCount, scrollOffset, viewportSize, getItemSize, estimatedItemSize, overscan, gap) {
        var count = Math.max(0, Math.floor(Number(itemCount) || 0));
        var estimate = Number(estimatedItemSize);
        if (!Number.isFinite(estimate) || estimate <= 0) estimate = 1;
        var spacing = Number(gap);
        if (!Number.isFinite(spacing) || spacing < 0) spacing = 0;
        var extra = Math.max(0, Math.floor(Number(overscan) || 0));
        var scroll = Math.max(0, Number(scrollOffset) || 0);
        var viewport = Math.max(0, Number(viewportSize) || 0);
        var sizeAt = function (index) {
            var size = typeof getItemSize === 'function' ? Number(getItemSize(index)) : NaN;
            return Number.isFinite(size) && size > 0 ? size : estimate;
        };
        var first = 0;
        var offset = 0;
        while (first < count && offset + sizeAt(first) <= scroll) {
            offset += sizeAt(first) + spacing;
            first += 1;
        }
        var visibleEnd = scroll + viewport;
        var last = first;
        while (last < count && offset < visibleEnd) {
            offset += sizeAt(last) + spacing;
            last += 1;
        }
        var start = Math.max(0, first - extra);
        var end = Math.min(count, last + extra);
        var top = 0;
        var bottom = 0;
        for (var index = 0; index < start; index += 1) top += sizeAt(index);
        if (start > 1) top += spacing * (start - 1);
        for (var tailIndex = end; tailIndex < count; tailIndex += 1) bottom += sizeAt(tailIndex);
        var trailingCount = count - end;
        if (trailingCount > 1) bottom += spacing * (trailingCount - 1);
        return { start: start, end: end, top: top, bottom: bottom };
    }

    function roundedSummaryNumber(value) {
        var number = finiteNumber(value);
        return Number(((number === null ? 0 : number)).toFixed(10));
    }

    function addDailyProfitContribution(target, contribution) {
        var fields = Object.keys(emptyDailyProfitContribution());
        fields.forEach(function (field) {
            target[field] = roundedSummaryNumber(
                (finiteNumber(target[field]) || 0) + (finiteNumber(contribution && contribution[field]) || 0)
            );
        });
        return target;
    }

    function dailyProfitContributionsMatch(actual, expected) {
        if (!actual || typeof actual !== 'object') return false;
        return Object.keys(emptyDailyProfitContribution()).every(function (field) {
            var actualValue = finiteNumber(actual[field]);
            var expectedValue = finiteNumber(expected && expected[field]);
            return actualValue !== null && expectedValue !== null &&
                Math.abs(actualValue - expectedValue) <= 0.0000001;
        });
    }

    function hasBlockingDailyProfitIssue(periods) {
        return (Array.isArray(periods) ? periods : []).some(function (period) {
            return Boolean(period && period.needsReconciliation) ||
                (finiteNumber(period && period.missingProfitCount) || 0) > 0;
        });
    }

    function needsDailyProfitReconciliation(existing, summaryExists, previousSale, hasAppliedContribution) {
        return Boolean(existing && existing.needsReconciliation) ||
            Boolean(previousSale && (!summaryExists || !hasAppliedContribution));
    }

    function invoiceStockDeltas(previousLines, nextLines) {
        var deltas = Object.create(null);
        (Array.isArray(previousLines) ? previousLines : []).forEach(function (line) {
            if (!line || line.itemId === undefined || line.itemId === null) return;
            var itemId = String(line.itemId);
            deltas[itemId] = (deltas[itemId] || 0) + (Number(line.quantity) || 0);
        });
        (Array.isArray(nextLines) ? nextLines : []).forEach(function (line) {
            if (!line || line.itemId === undefined || line.itemId === null) return;
            var itemId = String(line.itemId);
            deltas[itemId] = (deltas[itemId] || 0) - (Number(line.quantity) || 0);
        });
        Object.keys(deltas).forEach(function (itemId) {
            deltas[itemId] = Number(deltas[itemId].toFixed(2));
            if (!deltas[itemId]) delete deltas[itemId];
        });
        return deltas;
    }

    var helpers = {
        finiteNumber: finiteNumber,
        normalizeRackNumber: normalizeRackNumber,
        formatRackLocation: formatRackLocation,
        formatCurrencyInput: formatCurrencyInput,
        formatSecondaryCurrencyAmount: formatSecondaryCurrencyAmount,
        formatSecondaryCurrencyDisplayAmount: formatSecondaryCurrencyDisplayAmount,
        convertCurrencyToPrimary: convertCurrencyToPrimary,
        shouldDisplayMissingRateNotice: shouldDisplayMissingRateNotice,
        formatExportFilenameSuffix: formatExportFilenameSuffix,
        calculateInvoiceTotals: calculateInvoiceTotals,
        invoiceStockDeltas: invoiceStockDeltas,
        profitForSale: profitForSale,
        emptyDailyProfitContribution: emptyDailyProfitContribution,
        dailyProfitContribution: dailyProfitContribution,
        isDailyProfitSaleRecord: isDailyProfitSaleRecord,
        virtualListWindow: virtualListWindow,
        roundedSummaryNumber: roundedSummaryNumber,
        addDailyProfitContribution: addDailyProfitContribution,
        dailyProfitContributionsMatch: dailyProfitContributionsMatch,
        hasBlockingDailyProfitIssue: hasBlockingDailyProfitIssue,
        needsDailyProfitReconciliation: needsDailyProfitReconciliation
    };

    global.XMetalMobileSalesHelpers = helpers;
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = helpers;
    }
})(typeof window !== 'undefined' ? window : globalThis);
