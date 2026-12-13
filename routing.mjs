// Folia 0.8.2 Windows. The public audio hook omits the preview flag and
// also fires for prefetch. Resolve only actual play requests via getPlayedSong.
const WAIT_MS = 30000;
const RESTRICTED = new Set([
    'preview-only', 'subscription-required', 'purchase-required', 'entitlement-required',
    'region-restricted', 'not-public', 'not-playable', 'account-refused', 'no-audio',
]);

const trackId = song => String(song?.sourceRef?.mediaId ?? song?.id ?? '');
const textKey = text => String(text || '').toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '');

export function matches(song, media) {
    if (!media?.title) return false;
    const expected = textKey(song.name);
    const title = textKey(media.title);
    if (!expected || !title) return false;
    if (expected !== title && !(expected.startsWith(title + 'feat') || title.startsWith(expected + 'feat'))) return false;
    const artist = textKey(media.artist);
    const names = (song.artists || []).map(item => textKey(item.name)).filter(Boolean);
    if (names.length && artist && !names.some(name => artist.includes(name) || name.includes(artist))) return false;
    return !media.durationMs || !song.durationMs || Math.abs(media.durationMs - song.durationMs) < 5500;
}

export function connectProvider(provider, folium, enabled, now = Date.now) {
    const playback = provider.playback;
    const saved = {
        externalPlayback: provider.externalPlayback,
        routeOf: provider.routeOf,
        capabilities: provider.capabilities,
        playback,
    };
    const call = (...args) => folium.rpc.call(...args);
    const toast = (text, durationMs = 3300) => folium.ui.toast(text, { type: 'info', durationMs });
    const planned = new WeakSet();
    const direct = new WeakMap();
    let current = null;
    let revision = 0;
    let disposed = false;

    let lastDecision = '等待点歌';
    async function resolve(song) {
        const attempt = ++revision;
        if (current?.waiting) cancel(current);
        planned.delete(song);
        if (playback.getPlayedSong) {
            const replacement = await playback.getPlayedSong(song);
            if (replacement) return replacement;
        }
        if (!enabled() || !/^\d{1,22}$/.test(trackId(song))) return null;

        let audio;
        try {
            audio = await playback.getAudioSource(song, 'standard');
        } catch (error) {
            const kind = provider.describeFailure?.('audio', error)?.case ?? error.code;
            if (!RESTRICTED.has(kind)) {
                lastDecision = '由 Folia 处理 · ' + (kind || '音源异常');
                return null;
            }
        }
        if (disposed || revision !== attempt) return null;
        if (trackId(current?.song) === trackId(song)) current.replaced = true;
        if (audio?.url && !audio.preview) {
            lastDecision = '1.0.2 直放';
            // The host requests the address again after deciding the playback route.
            direct.set(song, { audio, at: now() });
        } else {
            lastDecision = audio?.preview ? '试听，转汽水客户端' : '受限，转汽水客户端';
            planned.add(song);
        }
        return null;
    }

    function cancel(session) {
        if (!session || session !== current) return;
        clearInterval(session.timer);
        current = null;
    }

    async function skip(session, message) {
        if (session !== current) return;
        const active = folium.playback.getState().song;
        cancel(session);
        if (active?.source !== 'qishui' || String(active.id) !== String(session.song.id)) return;
        const queue = folium.playback.getQueue();
        if (queue.kind === 'fm') {
            folium.playback.next();
            return;
        }
        let index = queue.currentIndex + 1;
        if (index === queue.length && folium.playback.getLoopMode() === 'all') index = 0;
        if (queue.currentIndex < 0 || queue.length < 2 || index >= queue.length) {
            toast(message + '，队列中没有下一首');
            return;
        }
        // Folia's generic next command may stop while an external player is starting.
        try {
            const started = await folium.playback.playQueueItem(index);
            if (!started) toast('队列已变化，请重新选择歌曲');
        } catch (error) {
            folium.log.warn('[汽水舞台] ' + error.message);
            toast('下一首播放失败');
        }
    }

    async function tick(session) {
        if (session.busy || session !== current || session.ended) return;
        session.busy = true;
        try {
            const { open, media } = await call('soda-media');
            if (current !== session) return;
            const time = now();
            if (open === false) {
                if (session.paused) return;
                if (session.missingSince == null) {
                    session.missingSince = time;
                    session.waiting = true;
                    session.sentAt = null;
                    session.connected = false;
                    toast('汽水音乐客户端未打开', 4800);
                }
                if (time - session.missingSince >= WAIT_MS) await skip(session, '汽水音乐客户端未打开');
                return;
            }
            if (open !== true) {
                if (time - session.lastCheck > 8000) {
                    toast('无法读取汽水客户端状态');
                    cancel(session);
                }
                return;
            }
            session.lastCheck = time;
            session.missingSince = null;
            if (session.sentAt == null) {
                if (await call('soda-play', trackId(session.song))) {
                    session.sentAt = now();
                    if (current === session) toast('已切换到汽水音乐客户端');
                }
                return;
            }
            if (matches(session.song, media)) {
                if (!session.connected && media.status !== 'Playing' && time - session.sentAt < 12000) return;
                session.connected = true;
                session.waiting = false;
                session.media = media;
                if (media.durationMs && media.positionMs >= media.durationMs - 150 && media.status !== 'Paused') {
                    session.ended = true;
                    await call('control', 'pause');
                }
                return;
            }
            if (session.connected && media?.status === 'Playing') {
                session.ended = true;
                // The desktop player advanced independently. Keep only one queue audible.
                if (session.media.durationMs - session.media.positionMs < 4000) await call('control', 'pause');
            } else if (time - session.sentAt >= 15000) {
                cancel(session);
                toast('汽水客户端未能播放该曲，请检查登录状态和播放权限');
            }
        } catch (error) {
            if (!session.warned && current === session) {
                session.warned = true;
                toast('汽水连接失败，请检查客户端和模组状态');
                folium.log.warn('[汽水舞台] ' + error.message);
            }
        } finally {
            session.busy = false;
        }
    }

    const external = {
        async play(song) {
            cancel(current);
            const session = { song, waiting: true, lastCheck: now() };
            current = session;
            session.timer = setInterval(() => void tick(session), 500);
            await tick(session);
        },
        async pause(song) {
            if (!current || trackId(current.song) !== trackId(song)) return;
            if (current.waiting) cancel(current);
            else if (!current.ended) {
                current.paused = true;
                await call('control', 'pause');
            }
        },
        async resume(song) {
            if (!current || current.ended) await external.play(song);
            else {
                current.paused = false;
                await call('control', 'play');
            }
        },
        async seek(seconds) {
            if (current?.connected) await call('soda-seek', Math.round(seconds * 1000));
        },
        async getStatus(song) {
            const session = current;
            if (!session || trackId(session.song) !== trackId(song)) {
                return { mediaId: null, positionMs: 0, isPlaying: false };
            }
            const media = session.media;
            return {
                mediaId: trackId(song),
                durationMs: media?.durationMs || song.durationMs || 0,
                positionMs: media?.positionMs || 0,
                isPlaying: !session.waiting && !session.ended && media?.status === 'Playing',
                starting: session.waiting,
                ended: !!session.ended,
            };
        },
        isStatusForSong: (song, status) => trackId(song) === status.mediaId,
    };

    const routed = Object.create(playback);
    routed.getPlayedSong = resolve;
    routed.getAudioSource = async (song, quality) => {
        const prepared = direct.get(song);
        direct.delete(song);
        if (prepared && now() - prepared.at < 15000) return prepared.audio;
        return playback.getAudioSource(song, quality);
    };
    Object.assign(provider, {
        playback: routed,
        capabilities: { ...saved.capabilities, externalPlayback: true },
        routeOf: song => planned.has(song) || (current && !current.replaced && trackId(current.song) === trackId(song))
            ? 'external' : 'audio',
        externalPlayback: external,
    });

    const unsubscribe = folium.events.on('playback.beforePlay', () => {
        revision++;
        if (current?.waiting) cancel(current);
    });
    const offSong = folium.events.on('playback.songChanged', ({song}) => {
        if (!current) return;
        if (current.replaced || song?.source !== 'qishui' || String(song.id) !== String(current.song.id)) {
            cancel(current);
        }
    });
    const dispose = () => {
        disposed = true;
        cancel(current);
        unsubscribe();
        offSong();
        if (provider.playback === routed) Object.assign(provider, saved);
    };
    dispose.status = () => lastDecision;
    return dispose;
}

export function installRouting(folium, enabled) {
    let detach, unsubscribe, provider;
    let stopped = false;
    const path = new URL('./assets/providerRegistry-C2PueBVL.js', document.baseURI);
    import(path.href).then(registry => {
        if (stopped) return;
        const refresh = () => {
            const next = registry.n('qishui');
            if (provider === next) return;
            detach?.();
            detach = null;
            provider = next;
            if (next && !next.externalPlayback) {
                detach = connectProvider(next, folium, enabled);
                folium.ui.toast('汽水自动切换已就绪', {type:'info', durationMs:2500});
            }
        };
        unsubscribe = registry.m(refresh);
        refresh();
    }).catch(error => {
        folium.log.warn('[汽水舞台] ' + error.message);
        folium.ui.toast('汽水自动切换加载失败，请检查 Folia 版本', {type:'error'});
    });
    const dispose = () => {
        stopped = true;
        unsubscribe?.();
        detach?.();
    };
    dispose.status = () => detach?.status() || '自动切换未连接，请检查汽水音源和 Folia 版本';
    return dispose;
}

