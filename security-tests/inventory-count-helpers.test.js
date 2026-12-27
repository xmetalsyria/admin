import assert from 'node:assert/strict';
import test from 'node:test';
import helpers from '../js/inventory-count-helpers.js';

test('inventory count quantities accept zero and decimals but reject invalid or negative values', () => {
    assert.equal(helpers.normalizeQuantity('0'), 0);
    assert.equal(helpers.normalizeQuantity('1.25'), 1.25);
    assert.equal(helpers.normalizeQuantity('1,200'), 1200);
    assert.equal(helpers.normalizeQuantity(''), 0);
    assert.equal(helpers.normalizeQuantity('-1'), null);
    assert.equal(helpers.normalizeQuantity('invalid'), null);
});

test('inventory summary uses counted quantities and reports missing costs and differences', () => {
    const summary = helpers.summarizeEntries([
        { status: 'counted', expectedQuantity: 4, countedQuantity: 3, purchasePrice: 10 },
        { status: 'counted', expectedQuantity: 0, countedQuantity: 0, purchasePrice: null },
        { status: 'pending', expectedQuantity: 5, purchasePrice: 20 },
        { status: 'excluded', expectedQuantity: 2, purchasePrice: 3 }
    ]);

    assert.deepEqual(summary, {
        totalProducts: 4,
        countedProducts: 2,
        countedPieces: 3,
        capitalPrimary: 30,
        missingCostProducts: 1,
        differences: 1,
        appliedProducts: 0,
        excludedProducts: 1
    });
    assert.equal(helpers.hasPendingEntries([
        { status: 'counted' },
        { status: 'conflict' }
    ]), true);
    assert.equal(helpers.hasPendingEntries([{ status: 'applied' }]), false);
});

test('inventory scope excludes zero stock by default and supports zero-only and all products', () => {
    const products = [
        { name: 'متوفر', expectedQuantity: 4 },
        { name: 'منتهي', expectedQuantity: 0 }
    ];

    assert.deepEqual(helpers.filterProductsByStockScope(products, 'available').map(product => product.name), ['متوفر']);
    assert.deepEqual(helpers.filterProductsByStockScope(products, 'zero').map(product => product.name), ['منتهي']);
    assert.deepEqual(helpers.filterProductsByStockScope(products, 'all'), products);
    assert.throws(() => helpers.filterProductsByStockScope([{ expectedQuantity: 'غير صالح' }], 'all'), /غير صالحة/);
});

test('rack sorting is numeric, alphabetical within each shelf, and puts missing shelves last', () => {
    const products = [
        { name: 'منتج ب', location: 10 },
        { name: 'منتج ج', location: null },
        { name: 'منتج أ', location: 2 },
        { name: 'منتج أ', location: 10 }
    ];

    assert.deepEqual(
        helpers.sortProducts(products, 'rack').map(product => [product.location, product.name]),
        [[2, 'منتج أ'], [10, 'منتج أ'], [10, 'منتج ب'], [null, 'منتج ج']]
    );
    assert.deepEqual(
        helpers.groupEntriesByRack(helpers.sortProducts(products, 'rack')).map(group => [group.key, group.entries.length]),
        [['rack:2', 1], ['rack:10', 2], ['unassigned', 1]]
    );
});
