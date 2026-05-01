const fs = require('fs');
const { STATE_FILE } = require('./config');

let state = {
    media: {},       // Keyed by hash. Contains metadata, path, etc.
    progress: {}     // Keyed by hash. Contains playback progress in seconds.
};

function loadState() {
    if (fs.existsSync(STATE_FILE)) {
        try {
            const data = fs.readFileSync(STATE_FILE, 'utf8');
            state = JSON.parse(data);
            if (!state.media) state.media = {};
            if (!state.progress) state.progress = {};
        } catch (err) {
            console.error("Error reading state.json:", err);
        }
    }
}

function saveState() {
    try {
        fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
    } catch (err) {
        console.error("Error writing state.json:", err);
    }
}

function updateMedia(hash, data) {
    state.media[hash] = { ...state.media[hash], ...data };
    saveState();
}

function getMedia(hash) {
    return state.media[hash];
}

function getAllMedia() {
    return Object.values(state.media);
}

function updateProgress(hash, time) {
    state.progress[hash] = {
        time,
        lastWatched: Date.now()
    };
    saveState();
}

function clearProgress(hash) {
    delete state.progress[hash];
    saveState();
}

function getProgress(hash) {
    const p = state.progress[hash];
    if (!p) return 0;
    return typeof p === 'object' ? p.time : p;
}

function getContinueWatching() {
    const items = Object.values(state.media)
        .map(m => {
            const p = state.progress[m.hash];
            if (!p) return null;
            
            const progressTime = typeof p === 'object' ? p.time : p;
            const lastWatched = typeof p === 'object' ? p.lastWatched : 0;
            
            // Only show if between 1% and 95% finished
            const percent = (progressTime / m.duration) * 100;
            if (percent < 1 || percent > 95) return null;
            
            return { ...m, progress: progressTime, lastWatched };
        })
        .filter(Boolean);

    // Group by series title for TV shows to only show the most recently watched
    const grouped = {};
    items.forEach(item => {
        if (item.type === 'tv') {
            const seriesTitle = item.title;
            if (!grouped[seriesTitle] || item.lastWatched > grouped[seriesTitle].lastWatched) {
                grouped[seriesTitle] = item;
            }
        } else {
            // Movies are not grouped
            grouped[item.hash] = item;
        }
    });

    return Object.values(grouped).sort((a, b) => b.lastWatched - a.lastWatched);
}

function cleanupMissing(activeHashes) {
    let changed = false;
    for (const hash of Object.keys(state.media)) {
        if (!activeHashes.has(hash)) {
            delete state.media[hash];
            changed = true;
        }
    }
    if (changed) saveState();
}

// Initial load
loadState();

module.exports = {
    updateMedia,
    getMedia,
    getAllMedia,
    updateProgress,
    clearProgress,
    getProgress,
    getContinueWatching,
    cleanupMissing
};
