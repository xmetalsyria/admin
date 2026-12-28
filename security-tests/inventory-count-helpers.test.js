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

test('category inventory includes only products assigned to the selected category', () => {
    const products = [
        { id: 'one', categoryId: 'category-a' },
        { id: 'two', categoryId: 'category-b' },
        { id: 'three', categoryId: null }
    ];

    assert.deepEqual(helpers.filterProductsByCategory(products, 'category-a'), [products[0]]);
    assert.throws(() => helpers.filterProductsByCategory(products, ''), /اختيار فئة/);
});

test('alphabetical inventory can be limited to a product initial, grouping alef variants together', () => {
    const products = [
        { name: 'أحمر' },
        { name: 'إطار' },
        { name: 'بيت' },
        { name: 'Blue' }
    ];

    const letters = helpers.getProductInitialLetters(products);
    assert.deepEqual(letters.slice(0, 28), Array.from('ابتثجحخدذرزسشصضطظعغفقكلمنهوي'));
    assert.ok(letters.includes('b'));
    assert.deepEqual(
        helpers.filterProductsByInitialLetter(products, 'ا').map(product => product.name),
        ['أحمر', 'إطار']
    );
    assert.deepEqual(helpers.filterProductsByInitialLetter(products, '').map(product => product.name),
        products.map(product => product.name));
});

test('location inventory can be limited to a registered place', () => {
    const products = [
        { name: 'A', inventoryLocationKey: 'rack:1' },
        { name: 'B', inventoryLocationKey: 'rack:2' },
        { name: 'C', inventoryLocationKey: 'legacy:warehouse' }
    ];

    assert.deepEqual(
        helpers.filterProductsByLocation(products, 'rack:2').map(product => product.name),
        ['B']
    );
    assert.deepEqual(helpers.filterProductsByLocation(products, '').map(product => product.name),
        products.map(product => product.name));
});

test('stock version detects quantity, revision, and update-time changes before applying a count', () => {
    const expected = { quantity: 8, stockRevision: 3, updatedAt: 100 };

    assert.equal(helpers.stockVersionChanged(expected, expected), false);
    assert.equal(helpers.stockVersionChanged(expected, { ...expected, quantity: 7 }), true);
    assert.equal(helpers.stockVersionChanged(expected, { ...expected, stockRevision: 4 }), true);
    assert.equal(helpers.stockVersionChanged(expected, { ...expected, updatedAt: 101 }), true);
    assert.equal(helpers.stockVersionChanged({ quantity: 8 }, { quantity: 8 }), false);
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
