// Folia 0.8.2. Use its active provider and song converter so native playback,
// lyrics, the direct route and the desktop fallback all see the same track.
const RECENT = 30;
const LOW_WATER = 6;
import { installPreview } from './preview.mjs?v=1.2.1';
const sourceId = song => song?.source === 'qishui' ? String(song.id) : '';

export function nextBatch(queue, songs, allowOlder = false) {
    const current = queue.currentIndex;
    const kept = queue.items.slice(Math.max(0, current - RECENT + 1)).map(item => item.song);
    const seen = new Set(kept.map(sourceId));
    const fresh = [];
    for (const song of songs) {
        const key = sourceId(song);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        fresh.push(song);
    }
    if (fresh.length) return [...kept, ...fresh];
    // A small catalog may produce the same batch repeatedly. Free old entries
    // before repeating them, as Folia identifies the current song by ID.
    if (allowOlder && current >= 2) {
        const keep = Math.min(10, Math.ceil(current / 2));
        const tail = { currentIndex: keep - 1, items: queue.items.slice(current - keep + 1) };
        return nextBatch(tail, songs);
    }
    return null;
}

export function recommendationPlayer(folium, omni, toSong, refresh) {
    const player = folium.playback;
    const notify = text => folium.ui.toast(text, { type: 'info', durationMs: 3400 });
    let session;
    let loading = false;
    let retry;
    let generation = 0;
    let stopped = false;
    const account = () => {
        const current = omni.getActiveProviderSummary();
        return current?.providerId === 'qishui' ? current.user?.id ?? 'guest' : null;
    };
    function stop() {
        clearTimeout(retry);
        generation++;
        session = null;
        loading = false;
        refresh();
    }

    function check() {
        if (stopped || !session) return;
        const queue = player.getQueue();
        if (account() !== session.account || queue.kind !== 'queue' || queue.version !== session.version) {
            stop();
            return;
        }
        if (loading || queue.currentIndex < 0 || queue.length - queue.currentIndex > LOW_WATER + 1) return;
        void request();
    }

    async function request(preview) {
        const start = Array.isArray(preview);
        if (stopped || loading) return;
        const who = account();
        if (who === null) return;
        const queue = player.getQueue();
        if (queue.kind === 'stage') {
            notify('请先退出舞台模式，再播放推荐');
            return;
        }
        const attempt = ++generation;
        clearTimeout(retry);
        loading = true;
        refresh();
        let delay = 0;
        try {
            let next;
            if (start) next = nextBatch({ currentIndex: -1, items: [] }, preview.map(toSong));
            for (let i = 0; !start && i < 3 && !next; i++) {
                const batch = await omni.getPersonalFm({ mode: i === 1 ? 'EXPLORE' : 'DEFAULT' });
                if (attempt !== generation || who !== account()) return;
                next = nextBatch(queue, batch.map(toSong), i === 2);
            }
            if (!next) throw Error('没有收到可用的推荐歌曲');
            const live = player.getQueue();
            if (live.version !== queue.version || (start && live.currentIndex !== queue.currentIndex)) return;
            if (!start && live.currentIndex !== queue.currentIndex) {
                delay = 200;
                return;
            }
            const result = await player.replaceQueue(next, { expectedVersion: live.version });
            if (generation !== attempt || who !== account()) return;
            if (result.status !== 'replaced') {
                if (result.reason === 'stale-version') return;
                if (result.reason === 'transition' || result.reason === 'rate-limited') {
                    if (start) notify('正在切歌，请稍后再点播放推荐');
                    else delay = 1500;
                    return;
                }
                throw Error(result.reason);
            }
            session = { version: result.version, account: who };
            if (start) {
                if (!await player.playQueueItem(0, next[0].ref)) throw Error('首曲启动失败');
                if (attempt === generation && player.getLoopMode() === 'one') player.setLoopMode('off');
            }
            delay = 1400;
        } catch (error) {
            if (generation !== attempt) return;
            folium.log.warn('[汽水推荐] ' + error.message);
            if (start) notify('暂时无法播放推荐，请检查汽水登录和网络');
            else {
                if (!session.warned) notify('汽水推荐暂时不可用，稍后自动重试');
                session.warned = true;
                delay = 12000;
            }
        } finally {
            if (generation === attempt) {
                loading = false;
                refresh();
                if (session) retry = setTimeout(check, delay || 1400);
            }
        }
    }
    // replaceQueue publishes its queueChanged event before its promise settles.
    // Wait until the returned version has been assigned.
    let pending;
    function schedule() {
        clearTimeout(pending);
        pending = setTimeout(check, 100);
    }
    const off = folium.events.on('playback.queueChanged', schedule);
    return {
        start: songs => { if (songs?.length) return request(songs); },
        busy: () => loading,
        checkAccount: () => { if (session && account() !== session.account) stop(); },
        dispose() {
            stopped = true;
            off();
            clearTimeout(pending);
            stop();
        },
    };
}

export function installRecommendations(folium) {
    let cleanup;
    let stopped = false;
    const asset = name => import(new URL('./assets/' + name, document.baseURI).href);
    Promise.all([
        asset('omni-D4J3aTd5.js'),
        asset('FoliumMountHost-BXlwKiJD.js'),
        asset('usePlaybackStore-DJtC5D2M.js'),
        asset('bravaisStageStore-Oz91z0rh.js'),
    ])
        .then(([omni, host, playback, stage]) => {
            if (stopped) return;
            let view;
            const player = recommendationPlayer(folium, omni.t, host.d, () => view?.refresh());
            view = installPreview(omni.t, omni.F, playback.W, player, stage, text => folium.ui.toast(text, {type:'info'}));
            cleanup = () => {
                view.dispose();
                view = null;
                player.dispose();
            };
        })
        .catch(error => {
            folium.log.warn('[汽水推荐] ' + error.message);
            folium.ui.toast('推荐入口加载失败，请核对 Folia 版本', {type:'error'});
        });
    return () => {
        stopped = true;
        cleanup?.();
    };
}

