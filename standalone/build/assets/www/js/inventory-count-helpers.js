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

    function filterProductsByCategory(products, categoryId) {
        if (typeof categoryId !== 'string' || !categoryId.trim()) {
            throw new Error('يجب اختيار فئة صالحة للجرد.');
        }
        return (Array.isArray(products) ? products : []).filter(function (product) {
            return String(product.categoryId || '') === categoryId;
        });
    }

    function initialLetter(name) {
        var initial = Array.from(String(name || '').trim())[0] || '';
        if ('أإآٱ'.indexOf(initial) !== -1) return 'ا';
        return initial.toLocaleLowerCase('ar');
    }

    function getProductInitialLetters(products) {
        var arabicLetters = Array.from('ابتثجحخدذرزسشصضطظعغفقكلمنهوي');
        var otherLetters = new Set();
        (Array.isArray(products) ? products : []).forEach(function (product) {
            var letter = initialLetter(product.name);
            if (letter && arabicLetters.indexOf(letter) === -1) otherLetters.add(letter);
        });
        return arabicLetters.concat(Array.from(otherLetters).sort(function (first, second) {
            return first.localeCompare(second, 'ar', { sensitivity: 'base' });
        }));
    }

    function filterProductsByInitialLetter(products, letter) {
        var source = Array.isArray(products) ? products : [];
        if (letter === '') return source.slice();
        if (typeof letter !== 'string' || Array.from(letter.trim()).length !== 1) {
            throw new Error('حرف الجرد المحدد غير صالح.');
        }
        var normalizedLetter = initialLetter(letter);
        return source.filter(function (product) {
            return initialLetter(product.name) === normalizedLetter;
        });
    }

    function filterProductsByLocation(products, locationKey) {
        var source = Array.isArray(products) ? products : [];
        if (locationKey === '') return source.slice();
        if (typeof locationKey !== 'string' || !locationKey.trim()) {
            throw new Error('مكان الجرد المحدد غير صالح.');
        }
        return source.filter(function (product) {
            return String(product.inventoryLocationKey || '') === locationKey;
        });
    }

    function normalizeStockRevision(value) {
        if (value === null || value === undefined || value === '') return 0;
        var revision = finiteNumber(value);
        return revision !== null && Number.isSafeInteger(revision) && revision >= 0 ? revision : null;
    }

    function normalizeUpdatedAt(value) {
        if (value === null || value === undefined || value === '') return null;
        if (value instanceof Date) return value.getTime();
        if (value && typeof value.toMillis === 'function') return value.toMillis();
        return finiteNumber(value);
    }

    function stockVersionChanged(expected, current) {
        var expectedQuantity = normalizeQuantity(expected && expected.quantity);
        var currentQuantity = normalizeQuantity(current && current.quantity);
        var expectedRevision = normalizeStockRevision(expected && expected.stockRevision);
        var currentRevision = normalizeStockRevision(current && current.stockRevision);
        return expectedQuantity === null || currentQuantity === null ||
            expectedRevision === null || currentRevision === null ||
            expectedQuantity !== currentQuantity ||
            expectedRevision !== currentRevision ||
            normalizeUpdatedAt(expected && expected.updatedAt) !== normalizeUpdatedAt(current && current.updatedAt);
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
        filterProductsByCategory: filterProductsByCategory,
        getProductInitialLetters: getProductInitialLetters,
        filterProductsByInitialLetter: filterProductsByInitialLetter,
        filterProductsByLocation: filterProductsByLocation,
        normalizeStockRevision: normalizeStockRevision,
        stockVersionChanged: stockVersionChanged,
        sortProducts: sortProducts,
        groupEntriesByRack: groupEntriesByRack,
        summarizeEntries: summarizeEntries,
        hasPendingEntries: hasPendingEntries
    };

    global.XMetalInventoryCountHelpers = helpers;
    if (typeof module !== 'undefined' && module.exports) module.exports = helpers;
}(typeof window !== 'undefined' ? window : globalThis));
