/* Standalone boot: local-only, no accounts, real file saving through the app shell. */
(function (global) {
    'use strict';

    // The app keeps its data per local uid; pin the same one every launch.
    try {
        var project = String(global.firebaseProjectId || 'idara');
        global.localStorage.setItem('idaraOfflineGuestUid:' + project, 'local-device-' + project + '-standalone');
    } catch (error) { /* storage may be blocked; the app falls back to a device uid */ }

    // Every download the web layer makes is a blob; hand it to the Android shell
    // so a real file lands in the phone's Pictures/إدارة folder.
    var nativeBridge = global.XMetalAndroid;
    if (nativeBridge && global.HTMLAnchorElement) {
        var originalClick = global.HTMLAnchorElement.prototype.click;
        global.HTMLAnchorElement.prototype.click = function () {
            try {
                if (this.download && this.href && this.href.indexOf('blob:') === 0) {
                    var name = this.download;
                    fetch(this.href).then(function (response) { return response.blob(); }).then(function (blob) {
                        var type = blob.type || '';
                        var reader = new global.FileReader();
                        if (type.indexOf('image/') === 0 || /\.(png|jpe?g|webp)$/i.test(name)) {
                            reader.onload = function () {
                                nativeBridge.saveImage(String(reader.result), name, type || 'image/png');
                            };
                            reader.readAsDataURL(blob);
                            return;
                        }
                        reader.onload = function () {
                            var text = String(reader.result);
                            nativeBridge.saveText(text, name);
                            if (global.XMetalAfterBackupSaved) global.XMetalAfterBackupSaved(name, text);
                        };
                        reader.readAsText(blob);
                    }).catch(function (error) {
                        nativeBridge.notifyUser('تعذر حفظ الملف: ' + error.message);
                    });
                    return;
                }
            } catch (error) { /* fall through to the normal behaviour */ }
            return originalClick.apply(this, arguments);
        };
    }

    // No account UI in this variant.
    global.addEventListener('load', function () {
        ['accountLogoutButton', 'loginScreen', 'guestSignInButton', 'guestTrialNotice'].forEach(function (id) {
            var node = document.getElementById(id);
            if (node) node.hidden = true;
        });
        var logout = document.getElementById('accountLogoutButton');
        if (logout) logout.style.display = 'none';
    });
})(window);
