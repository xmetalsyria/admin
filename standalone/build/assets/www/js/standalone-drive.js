/* Folder sync for the standalone build.
 *
 * The user links a Drive folder once (Drive shows up in Android's folder
 * picker). Every backup the app exports is also written there, so Google keeps
 * the copy in the cloud, and the newest file in that folder can be restored on
 * another device with one tap. No Google account is used inside the app.
 */
(function (global) {
    'use strict';

    var bridge = global.XMetalAndroid;

    function linked() {
        try { return Boolean(bridge && bridge.syncFolder && bridge.syncFolder()); } catch (error) { return false; }
    }

    function row() {
        var existing = document.getElementById('xmDriveRow');
        if (existing) return existing;
        var panel = document.getElementById('backupSettingsPanel');
        if (!panel) return null;

        var box = document.createElement('section');
        box.id = 'xmDriveRow';
        box.className = 'xm-drive-row';

        var title = document.createElement('strong');
        title.textContent = 'مجلد Drive المتزامن';

        var state = document.createElement('span');
        state.id = 'xmDriveState';
        state.className = 'xm-drive-state';
        state.textContent = linked() ? 'مجلد مربوط: كل نسخة تُحفظ فيه تلقائيًا' : 'لم يُربط مجلد بعد';

        var actions = document.createElement('div');
        actions.className = 'xm-drive-actions';

        var linkBtn = document.createElement('button');
        linkBtn.type = 'button';
        linkBtn.className = 'primary-button';
        linkBtn.textContent = linked() ? 'تغيير المجلد' : 'ربط مجلد Drive';
        linkBtn.addEventListener('click', function () { bridge && bridge.pickSyncFolder && bridge.pickSyncFolder(); });

        var restoreBtn = document.createElement('button');
        restoreBtn.type = 'button';
        restoreBtn.className = 'secondary-button';
        restoreBtn.textContent = 'استرجاع آخر نسخة من المجلد';
        restoreBtn.addEventListener('click', restore);

        actions.appendChild(linkBtn);
        actions.appendChild(restoreBtn);
        box.appendChild(title);
        box.appendChild(state);
        box.appendChild(actions);
        panel.appendChild(box);
        return box;
    }

    function refresh() {
        var state = document.getElementById('xmDriveState');
        if (!state) return;
        state.textContent = linked() ? 'مجلد مربوط: كل نسخة تُحفظ فيه تلقائيًا' : 'لم يُربط مجلد بعد';
    }

    function restore() {
        if (!bridge || !bridge.readLatestFromSyncFolder) return;
        var text = bridge.readLatestFromSyncFolder();
        if (!text) {
            bridge.notifyUser('لا توجد نسخة في المجلد المربوط.');
            return;
        }
        var input = document.getElementById('backupImportFile');
        if (!input) return;
        try {
            var file = new File([text], 'drive-backup.json', { type: 'application/json' });
            var transfer = new DataTransfer();
            transfer.items.add(file);
            input.files = transfer.files;
            input.dispatchEvent(new Event('change', { bubbles: true }));
            bridge.notifyUser('تم اختيار آخر نسخة من المجلد، أكمل الاستيراد.');
        } catch (error) {
            bridge.notifyUser('تعذر تجهيز النسخة: ' + error.message);
        }
    }

    global.XMetalSyncFolderPicked = function (uri) {
        refresh();
        if (bridge) bridge.notifyUser(uri ? 'تم ربط المجلد. كل نسخة احتياطية ستُحفظ فيه.' : 'لم يتم اختيار مجلد.');
    };

    // Called by the boot patch after a backup file was saved on the device.
    global.XMetalAfterBackupSaved = function (name, text) {
        if (!linked() || !bridge.saveToSyncFolder) return;
        bridge.saveToSyncFolder(name, text);
    };

    function install() {
        row();
        var panel = document.getElementById('backupSettingsPanel');
        if (panel && !panel.dataset.driveWatched) {
            panel.dataset.driveWatched = '1';
        }
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install);
    else install();
    global.setTimeout(install, 3000);
})(window);
