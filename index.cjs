'use strict';

// index.cjs
// Main entry of the SMTC Bridge mod: reads the Windows system media session and
// drives Folia's Stage API with the current track and its clock.

const { Bridge } = require('./lib/bridge.cjs');

/** @param {import('../folia').FoliumMainApi} api */
module.exports = function activate(api) {
    api.log.info(`soda-stage ${api.manifest.version} loaded (folia ${api.host.folia ?? '?'}).`);

    const bridge = new Bridge({ api, dir: __dirname });
    bridge.start();

    if (typeof api.onDispose === 'function') {
        api.onDispose(() => bridge.stop());
    }

    api.rpc.handle('status', () => bridge.status());
    api.rpc.handle('soda-media', () => {
        const snapshot = bridge.snapshot;
        const fresh = snapshot && Date.now() - bridge.lastSnapshotAt < 3000;
        return {
            open: fresh ? snapshot.clientOpen : null,
            media: fresh && snapshot.hasSession ? bridge.status().media : null,
        };
    });
    api.rpc.handle('soda-play', async id => {
        if (!/^\d{1,22}$/.test(String(id))) throw Error('歌曲 ID 无效');
        if (!bridge.snapshot?.clientOpen || Date.now() - bridge.lastSnapshotAt > 3000) return false;
        const { shell } = require('electron');
        await shell.openExternal('luna://luna.com/playing?track_id=' + id + '&media_type=track');
        return true;
    });
    api.rpc.handle('soda-seek', async ms => {
        if (!Number.isSafeInteger(ms) || ms < 0 || ms > 86400000) throw Error('进度无效');
        return bridge.media.control('seek', '汽水音乐', ms);
    });
    api.rpc.handle('resync', async () => {
        try {
            return await bridge.resync();
        } catch (error) {
            api.log.error('[Bridge] resync failed', error);
            return { ok: false, error: error?.message || String(error) };
        }
    });
    api.rpc.handle('control', async (action) => {
        try {
            return await bridge.control(String(action || 'toggle'));
        } catch (error) {
            api.log.error('[Bridge] control failed', error);
            return { ok: false, error: error?.message || String(error) };
        }
    });
    api.rpc.handle('set-enabled', (enabled) => bridge.setEnabled(enabled));
    api.rpc.handle('set-spectrum-options', (options) => bridge.setSpectrumOptions(options || {}));
    api.rpc.handle('qishui-search', async (query) => {
        try {
            return await bridge.qishui.search(String(query || ''));
        } catch (error) {
            api.log.warn('[Qishui] search RPC failed', error);
            return { ok: false, error: { code: 'failed', message: error?.message || String(error) } };
        }
    });
    api.rpc.handle('qishui-lyrics', async (id) => {
        try {
            return await bridge.qishui.lyrics(String(id || ''));
        } catch (error) {
            api.log.warn('[Qishui] lyrics RPC failed', error);
            return { ok: false, reason: 'failed', error: { code: 'failed', message: error?.message || String(error) } };
        }
    });
};
