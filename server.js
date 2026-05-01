const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const { PORT, POSTERS_DIR } = require('./src/config');
const { startWatcher } = require('./src/scanner');
const { getAllMedia, getMedia, updateProgress, clearProgress, getProgress, getContinueWatching } = require('./src/state');
const { transcodeStream, extractSubtitles } = require('./src/ffmpeg');

const app = express();
app.use(cors());
app.use(express.json());

// Serve cached posters
app.use('/posters', express.static(POSTERS_DIR));

// API Routes
app.get('/api/library', (req, res) => {
    const allMedia = getAllMedia().map(m => ({
        ...m,
        progress: getProgress(m.hash)
    }));

    res.json({
        continueWatching: getContinueWatching(),
        movies: allMedia.filter(m => m.type === 'movie'),
        tvShows: allMedia.filter(m => m.type === 'tv')
    });
});

app.get('/api/media/:hash', (req, res) => {
    const media = getMedia(req.params.hash);
    if (!media) return res.status(404).json({ error: 'Not found' });
    
    media.progress = getProgress(req.params.hash);
    res.json(media);
});

app.post('/api/progress/:hash', (req, res) => {
    const { time } = req.body;
    updateProgress(req.params.hash, time);
    res.json({ success: true });
});

app.delete('/api/progress/:hash', (req, res) => {
    clearProgress(req.params.hash);
    res.json({ success: true });
});

app.get('/api/subtitles/external/:hash', (req, res) => {
    const media = getMedia(req.params.hash);
    if (!media || !media.sidecarSubtitle) return res.status(404).send('Not found');
    
    const start = parseFloat(req.query.start || '0');
    if (start === 0) {
        res.sendFile(media.sidecarSubtitle);
    } else {
        res.setHeader('Content-Type', 'text/vtt');
        extractSubtitles(media.sidecarSubtitle, res, null, start);
    }
});

app.get('/api/subtitles/embedded/:hash/:index', (req, res) => {
    const media = getMedia(req.params.hash);
    if (!media || !media.embeddedSubs) return res.status(404).send('Not found');
    
    const index = parseInt(req.params.index, 10);
    const start = parseFloat(req.query.start || '0');
    res.setHeader('Content-Type', 'text/vtt');
    extractSubtitles(media.path, res, index, start);
});

app.get('/api/stream/:hash', (req, res) => {
    const media = getMedia(req.params.hash);
    if (!media) return res.status(404).send('Not found');

    const videoPath = media.path;
    const quality = req.query.quality || 'direct'; // direct, high, medium, low
    const start = parseFloat(req.query.start || '0');

    if (quality === 'direct' && start === 0 && !req.query.transcode) {
        // Direct stream with range support
        const stat = fs.statSync(videoPath);
        const fileSize = stat.size;
        const range = req.headers.range;

        if (range) {
            const parts = range.replace(/bytes=/, "").split("-");
            const startRange = parseInt(parts[0], 10);
            const endRange = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
            const chunksize = (endRange - startRange) + 1;
            const file = fs.createReadStream(videoPath, { start: startRange, end: endRange });
            const head = {
                'Content-Range': `bytes ${startRange}-${endRange}/${fileSize}`,
                'Accept-Ranges': 'bytes',
                'Content-Length': chunksize,
                'Content-Type': 'video/mp4', // Simplification, browser often sniffs
            };
            res.writeHead(206, head);
            file.pipe(res);
        } else {
            const head = {
                'Content-Length': fileSize,
                'Content-Type': 'video/mp4',
            };
            res.writeHead(200, head);
            fs.createReadStream(videoPath).pipe(res);
        }
    } else {
        // Transcode stream (fragmented MP4)
        res.setHeader('Content-Type', 'video/mp4');
        transcodeStream(videoPath, res, start, quality);
    }
});

// Serve frontend
const clientDist = path.join(__dirname, 'client', 'dist');
app.use(express.static(clientDist));
app.use((req, res) => {
    if (fs.existsSync(path.join(clientDist, 'index.html'))) {
        res.sendFile(path.join(clientDist, 'index.html'));
    } else {
        res.status(404).send('Frontend not built. Run "npm run build" in client directory.');
    }
});

// Start Scanner and Server
startWatcher();
app.listen(PORT, () => {
    console.log(`CampFlix Server running on http://localhost:${PORT}`);
});
