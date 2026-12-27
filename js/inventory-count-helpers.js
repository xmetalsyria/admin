(function (global) {
    'use strict';

    function finiteNumber(value) {
        if (value === null || value === undefined || (typeof value === 'string' && !value.trim())) return null;
        var text = String(value).trim();
        if (text.indexOf(',') !== -1) {
            if (!/^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d*)?$/.test(text)) return null;
            text = text.replace(/,/g, '');
        }
        var number = Number(text);
        return Number.isFinite(number) ? number : null;
    }

    function normalizeQuantity(value) {
        if (value === null || value === undefined || value === '') return 0;
        var quantity = finiteNumber(value);
        return quantity !== null && quantity >= 0 ? quantity : null;
    }

    function normalizePurchasePrice(value) {
        var price = finiteNumber(value);
        return price !== null && price >= 0 ? price : null;
    }

    function filterProductsByStockScope(products, scope) {
        if (scope !== 'all' && scope !== 'available' && scope !== 'zero') {
            throw new Error('نطاق جرد المخزون غير صالح.');
        }
        return (Array.isArray(products) ? products : []).filter(function (product) {
            var quantity = normalizeQuantity(product.expectedQuantity);
            if (quantity === null) throw new Error('توجد كمية منتج غير صالحة.');
            return scope === 'all' || (scope === 'available' ? quantity > 0 : quantity === 0);
        });
    }

    function sortProducts(products, sortMode) {
        return (Array.isArray(products) ? products : []).slice().sort(function (first, second) {
            var firstName = String(first.name || '');
            var secondName = String(second.name || '');
            var nameOrder = firstName.localeCompare(secondName, 'ar', { sensitivity: 'base' });
            if (sortMode !== 'rack') return nameOrder;

            var firstRack = Number.isSafeInteger(Number(first.location)) && Number(first.location) > 0
                ? Number(first.location)
                : null;
            var secondRack = Number.isSafeInteger(Number(second.location)) && Number(second.location) > 0
                ? Number(second.location)
                : null;
            if (firstRack === null && secondRack !== null) return 1;
            if (firstRack !== null && secondRack === null) return -1;
            if (firstRack !== null && secondRack !== null && firstRack !== secondRack) return firstRack - secondRack;
            return nameOrder;
        });
    }

    function groupEntriesByRack(entries) {
        var groups = [];
        (Array.isArray(entries) ? entries : []).forEach(function (entry) {
            var rackNumber = Number.isSafeInteger(Number(entry.location)) && Number(entry.location) > 0
                ? Number(entry.location)
                : null;
            var key = rackNumber === null ? 'unassigned' : 'rack:' + rackNumber;
            var group = groups[groups.length - 1];
            if (!group || group.key !== key) {
                group = {
                    key: key,
                    rackNumber: rackNumber,
                    entries: []
                };
                groups.push(group);
            }
            group.entries.push(entry);
        });
        return groups;
    }

    function summarizeEntries(entries) {
        var summary = {
            totalProducts: Array.isArray(entries) ? entries.length : 0,
            countedProducts: 0,
            countedPieces: 0,
            capitalPrimary: 0,
            missingCostProducts: 0,
            differences: 0,
            appliedProducts: 0,
            excludedProducts: 0
        };
        (Array.isArray(entries) ? entries : []).forEach(function (entry) {
            if (entry.status === 'excluded') {
                summary.excludedProducts += 1;
                return;
            }
            if (entry.status === 'applied') summary.appliedProducts += 1;
            if (entry.status !== 'counted' && entry.status !== 'applied') return;

            var quantity = normalizeQuantity(entry.countedQuantity);
            if (quantity === null) return;
            summary.countedProducts += 1;
            summary.countedPieces += quantity;

            var purchasePrice = normalizePurchasePrice(entry.purchasePrice);
            if (purchasePrice === null) summary.missingCostProducts += 1;
            else summary.capitalPrimary += purchasePrice * quantity;

            var expectedQuantity = normalizeQuantity(entry.expectedQuantity);
            if (expectedQuantity !== null && quantity !== expectedQuantity) summary.differences += 1;
        });
        return summary;
    }

    function hasPendingEntries(entries) {
        return (Array.isArray(entries) ? entries : []).some(function (entry) {
            return entry.status === 'pending' || entry.status === 'conflict';
        });
    }

    var helpers = {
        finiteNumber: finiteNumber,
        normalizeQuantity: normalizeQuantity,
        normalizePurchasePrice: normalizePurchasePrice,
        filterProductsByStockScope: filterProductsByStockScope,
        sortProducts: sortProducts,
        groupEntriesByRack: groupEntriesByRack,
        summarizeEntries: summarizeEntries,
        hasPendingEntries: hasPendingEntries
    };

    global.XMetalInventoryCountHelpers = helpers;
    if (typeof module !== 'undefined' && module.exports) module.exports = helpers;
}(typeof window !== 'undefined' ? window : globalThis));
