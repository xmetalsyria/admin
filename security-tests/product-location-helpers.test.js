import assert from 'node:assert/strict';
import test from 'node:test';
import helpers from '../js/mob-admin-helpers.js';

test('rack numbers accept positive integers and clear legacy rack labels only', () => {
    assert.equal(helpers.normalizeRackNumber(6), 6);
    assert.equal(helpers.normalizeRackNumber('6'), 6);
    assert.equal(helpers.normalizeRackNumber('رف 12'), 12);
    assert.equal(helpers.normalizeRackNumber('الرف ٣'), 3);
    assert.equal(helpers.normalizeRackNumber('رف ۰۷'), 7);
    assert.equal(helpers.normalizeRackNumber('مستودع خلفي'), null);
    assert.equal(helpers.normalizeRackNumber('6 رف'), null);
    assert.equal(helpers.normalizeRackNumber('0'), null);
    assert.equal(helpers.normalizeRackNumber('2.5'), null);
    assert.equal(helpers.formatRackLocation('رف 6'), 'الرف 6');
});
