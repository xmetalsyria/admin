/* Inventory and sales analytics open inside the app in this variant.
 *
 * The web app navigates to two separate pages and hands them the session through
 * sessionStorage. Here the same handoff is written, but the page opens in a
 * full-screen in-app window instead of replacing the app.
 */
(function (global) {
    'use strict';

    var PROJECT = String(global.firebaseProjectId || 'idara');
    var INVENTORY_KEY = 'xmetalInventoryCountSession:' + PROJECT;
    var REPORTS_KEY = 'xmetalSalesReportsSession:' + PROJECT;

    function currentHandoff() {
        var auth = global.firebase && global.firebase.auth ? global.firebase.auth() : null;
        var user = auth && auth.currentUser ? auth.currentUser : null;
        if (!user || !user.uid) return null;
        return {
            uid: String(user.uid),
            accountType: 'guest',
            offlineGuest: true,
            creationTime: user.metadata && user.metadata.creationTime ? user.metadata.creationTime : null,
            requiresGuestCreationTime: false
        };
    }

    function buildOverlay(title, url) {
        var existing = document.getElementById('xmStandalonePopup');
        if (existing) existing.remove();

        var overlay = document.createElement('div');
        overlay.id = 'xmStandalonePopup';
        overlay.className = 'xm-standalone-popup';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');

        var bar = document.createElement('header');
        bar.className = 'xm-standalone-popup-bar';

        var heading = document.createElement('strong');
        heading.textContent = title;

        var close = document.createElement('button');
        close.type = 'button';
        close.className = 'xm-standalone-popup-close';
        close.setAttribute('aria-label', 'إغلاق');
        close.textContent = '×';
        close.addEventListener('click', function () { overlay.remove(); });

        var frame = document.createElement('iframe');
        frame.className = 'xm-standalone-popup-frame';
        frame.src = url;
        frame.setAttribute('title', title);

        bar.appendChild(heading);
        bar.appendChild(close);
        overlay.appendChild(bar);
        overlay.appendChild(frame);
        document.body.appendChild(overlay);
    }

    function openWithHandoff(key, title, url) {
        var handoff = currentHandoff();
        if (!handoff) return false;
        try {
            global.sessionStorage.setItem(key, JSON.stringify(handoff));
        } catch (error) {
            return false;
        }
        buildOverlay(title, url);
        return true;
    }

    function intercept(id, key, title, url) {
        var button = document.getElementById(id);
        if (!button) return;
        button.addEventListener('click', function (event) {
            if (openWithHandoff(key, title, url)) {
                event.preventDefault();
                event.stopImmediatePropagation();
            }
        }, true);
    }

    function install() {
        intercept('inventoryCountButton', INVENTORY_KEY, 'جرد المخزون', 'inventory-count.html');
        intercept('inventoryDashboardButton', REPORTS_KEY, 'تحليلات المبيعات', 'reports.html');
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', install);
    } else {
        install();
    }
})(window);
