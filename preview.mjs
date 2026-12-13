const radio = 'button[data-bravais-section="radio"]';
const styles = `
.soda-choice { position:relative; display:flex; align-items:center; justify-content:center }
.soda-choice [hidden] { display:none !important }
.bravais-seam .soda-choice .soda-start {
    border:0; border-radius:20px; padding:8px 5px; font-size:12px; line-height:1.2; font-weight:650;
    background:var(--text-accent,#c6edb9); color:var(--bg-color,#111);
    cursor:pointer; white-space:nowrap; transition:filter .15s;
}
.bravais-seam-home .soda-start {
    position:absolute; left:calc(100% + 2px); writing-mode:vertical-rl; letter-spacing:.14em;
}
.bravais-seam-home-row .soda-start { margin-left:4px; padding:5px 10px !important }
.soda-start:disabled { opacity:.42; cursor:default !important }
.soda-start:enabled:hover { filter:brightness(1.18) }
.bravais-root[data-bravais-layer="home:soda-recommendations"] .bravais-tile-face.is-heading {
    --lattice-poster-ink: #fff;
    --lattice-shade-rgb: 0 0 0;
    color: white;
    text-shadow: 0 1px 6px #0008;
    background-color: #263043;
    background-image: linear-gradient(90deg, #0006, transparent 78%),
        linear-gradient(0deg, #000a, transparent 62%),
        var(--soda-banner, linear-gradient(120deg,#153d52,#a26b66 56%,#e2b16c));
    background-size: cover, cover, var(--soda-sizes, cover);
    background-position: center, center, left center, center, right center;
    background-repeat: no-repeat;
}
`;

// Folia paints a section heading separately from song artwork. Apply one
// background to all instances, including tiles mounted later while dragging.
export function bannerArt(urls) {
    const covers = [...new Set(urls.filter(Boolean))].slice(0, 3);
    if (!covers.length) return null;
    const images = covers.map(url => 'url(' + JSON.stringify(url) + ')');
    if (images.length === 2) images.push(images[0]);
    return {
        image: images.join(', '),
        sizes: images.length === 1 ? 'cover' : '33.45% 100%, 33.45% 100%, 33.45% 100%',
    };
}

function headingArtwork() {
    const root = document.documentElement.style;
    let batch;
    function update(items) {
        if (items === batch) return;
        batch = items;
        root.removeProperty('--soda-banner');
        root.removeProperty('--soda-sizes');
        if (!items) return;
        const loaded = [];
        const urls = new Set(items.map(item => item.coverUrl).filter(Boolean)).values();
        function loadNext() {
            const {value: url, done} = urls.next();
            if (done || items !== batch) return;
            const image = new Image();
            image.onload = () => {
                if (items !== batch) return;
                loaded.push(image.src);
                const art = bannerArt(loaded);
                root.setProperty('--soda-banner', art.image);
                root.setProperty('--soda-sizes', art.sizes);
            };
            image.onerror = loadNext;
            image.src = url;
        }
        for (let i = 0; i < 3; i++) loadNext();
    }
    return update;
}

// Use the host's Explore layout and camera. The section stores indices into
// items, so repeating blocks in the viewport never duplicates playback entries.
export function recommendationWall(songs, coverUrl) {
    const items = songs.map(song => ({
        key: 'soda:' + song.id,
        kind: 'feed',
        direct: true,
        title: song.name || song.title,
        subtitle: song.artists?.map(artist => artist.name).join('、') || '',
        coverUrl: coverUrl(song, 'qishui') || song.album?.coverUrl,
        badge: '歌曲',
    }));
    return {
        items,
        shape: {
            kind: 'explore',
            sections: [{
                key: 'soda-recommendations',
                entries: items.map((_, index) => ({kind:'song', index})),
            }],
            headings: [{
                key: 'soda-heading', kind: 'feed', title: '播放推荐',
                subtitle: items.length + ' · 歌曲', badge: '汽水',
            }],
        },
    };
}

export function createPreview(omni, coverUrl, stage, refresh, notify) {
    const store = stage.s;
    let session;

    function publish() {
        const {base, wall} = session;
        const {layer, token} = base;
        const {seam} = layer;
        const controls = seam.home;
        const sections = controls.sections.map(section => ({...section, active:false}));
        const home = {
            ...controls,
            sections,
            shortcuts: [],
            entries: [],
            menu: [],
            manage: undefined,
            tools: controls.tools.filter(tool => tool.id !== 'refresh-explore' && !tool.id.startsWith('home-')),
        };
        // Keep the home owner's token. When Folia removes that home, its own
        // cleanup will release this view too, even during a pending feed read.
        session.layer = {
            key: 'home:soda-recommendations',
            sessionKey: 'home',
            surface: 'home',
            mode: 'infinite',
            ...wall,
            isInteractive: layer.isInteractive,
            seam: {...seam, home, filter:undefined, status:undefined},
            wall: {filterKey:'soda-recommendations'},
            home: {cycleTab:layer.home?.cycleTab},
            queuedKeys: new Set(),
            focusedEntryKey: null,
            nowPlayingKey: null,
        };
        stage.t('home', token, session.layer);
    }

    function close() {
        if (!session) return;
        const previous = session;
        session = null;
        if (store.getState().home?.layer === previous.layer) {
            stage.t('home', previous.base.token, previous.base.layer);
        }
        refresh();
    }

    // Folia also republishes a home layer on metadata and playback changes.
    // Keep the newest base for restoration, but yield to actual navigation.
    const unsubscribe = store.subscribe(({home, top}) => {
        if (!session) return;
        if (top) return close();
        if (home?.layer === session.layer) return;
        if (!home || home.token !== session.base.token || home.layer.key !== session.base.layer.key ||
            home.layer.seam.meta !== session.base.layer.seam.meta) {
            close();
            return;
        }
        session.base = home;
        if (session.wall) publish();
    });

    async function open() {
        if (session) return;
        const base = store.getState().home;
        if (!base?.layer.seam.home?.sections?.some(section => section.key === 'radio')) return;
        const pending = {base, songs:[]};
        session = pending;
        refresh();
        try {
            const batch = await omni.getPersonalFm({mode:'DEFAULT'});
            if (session !== pending) return;
            const unique = new Map();
            for (const song of batch) {
                if (song?.id && !unique.has(song.id)) unique.set(song.id, song);
            }
            if (!unique.size) throw Error('empty');
            pending.songs = [...unique.values()];
            pending.wall = recommendationWall(pending.songs, coverUrl);
            publish();
            refresh();
        } catch (error) {
            if (session !== pending) return;
            close();
            notify('暂时无法获取推荐歌曲，请稍后重试');
        }
    }

    return {
        open, close,
        active: () => !!session,
        songs: () => session?.songs,
        items: () => session?.wall?.items,
        dispose() {
            unsubscribe();
            close();
        },
    };
}

export function installPreview(omni, accounts, coverUrl, player, stage, notify) {
    const style = document.createElement('style');
    style.textContent = styles;
    document.head.append(style);
    const entries = new Map();
    const updateArtwork = headingArtwork();
    const preview = createPreview(omni, coverUrl, stage, refresh, notify);

    function refresh() {
        updateArtwork(preview.items());
        const active = preview.active();
        for (const {tab,label,play} of entries.values()) {
            tab.classList.toggle('is-active', active);
            tab.setAttribute('aria-selected', String(active));
            label.hidden = !active;
            play.hidden = !active;
            play.disabled = !preview.songs()?.length || player.busy();
        }
    }

    function attach(mode) {
        const choice = document.createElement('div');
        choice.className = 'soda-choice';
        choice.setAttribute('role','presentation');
        const tab = document.createElement('button');
        tab.className = 'bravais-seam-section';
        tab.type = 'button';
        tab.title = '播放推荐';
        tab.setAttribute('role','tab');
        tab.setAttribute('aria-label',tab.title);
        tab.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><circle cx="12" cy="12" r="9.4"/><path d="M10 8.5 15.5 12 10 15.5Z" fill="currentColor"/></svg>';
        const label = document.createElement('span');
        label.className = 'is-label';
        label.textContent = tab.title;
        label.setAttribute('aria-hidden','true');
        tab.append(label);
        const play = document.createElement('button');
        play.className = 'soda-start';
        play.textContent = '播放';
        play.type = 'button';
        choice.append(tab,play);
        const entry = {choice,tab,label,play,name:mode.getAttribute('aria-label'),title:mode.title};
        tab.addEventListener('click', preview.open);
        play.addEventListener('click', () => {
            const songs = preview.songs();
            if (songs?.length) void player.start(songs);
        });
        entries.set(mode,entry);
        refresh();
        return entry;
    }

    function detach(mode, entry) {
        entry.choice.remove();
        if (mode.getAttribute('aria-label') === '模式') mode.setAttribute('aria-label',entry.name);
        if (mode.title === '模式') mode.title = entry.title;
        const label = mode.querySelector('.is-label');
        if (label?.textContent === '模式') label.textContent = entry.name;
        entries.delete(mode);
    }

    function sync() {
        const qishui = omni.getActiveProviderSummary()?.providerId === 'qishui';
        for (const [mode, entry] of entries) {
            if (!qishui || !mode.isConnected || mode.parentElement.getAttribute('aria-label') !== '汽水') {
                detach(mode,entry);
            }
        }
        if (!qishui) return;
        for (const mode of document.querySelectorAll('.bravais-seam-sections[aria-label="汽水"] ' + radio)) {
            const entry = entries.get(mode) || attach(mode);
            if (mode.nextElementSibling !== entry.choice) mode.after(entry.choice);
            if (mode.title !== '模式') mode.title = '模式';
            if (mode.getAttribute('aria-label') !== '模式') mode.setAttribute('aria-label','模式');
            const label = mode.querySelector('.is-label');
            if (label && label.textContent !== '模式') label.textContent = '模式';
        }
    }
    const observer = new MutationObserver(changes => {
        if (changes.some(change => change.target.closest?.('.bravais-seam-sections') ||
            [...change.addedNodes, ...change.removedNodes].some(node =>
                node.matches?.(radio) || node.querySelector?.(radio)))) sync();
    });
    function switchTab(event) {
        if (event.target.closest('button:not(:disabled):is([data-bravais-section],[data-bravais-tab])')) preview.close();
    }
    document.addEventListener('click',switchTab,true);
    observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['aria-label']});
    const off = accounts.subscribe((state,before) => {
        if (state.activeProviderId === before.activeProviderId &&
            state.accounts.qishui?.user?.id === before.accounts.qishui?.user?.id) return;
        preview.close();
        player.checkAccount();
        sync();
    });
    sync();
    return {
        refresh,
        dispose() {
            observer.disconnect();
            off();
            document.removeEventListener('click',switchTab,true);
            preview.dispose();
            for (const [mode, entry] of entries) detach(mode, entry);
            style.remove();
        },
    };
}
