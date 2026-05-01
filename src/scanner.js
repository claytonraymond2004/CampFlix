const fs = require('fs');
const path = require('path');
const chokidar = require('chokidar');
const crypto = require('crypto');
const { MEDIA_DIR } = require('./config');
const { updateMedia, getMedia, cleanupMissing } = require('./state');
const { findByImdbId, searchMedia, getEpisodeInfo, downloadPoster } = require('./tmdb');
const { extractKeyframe, getSubtitleTracks, getDuration } = require('./ffmpeg');

const VIDEO_EXTS = ['.mp4', '.mkv', '.avi', '.mov', '.webm'];

function getFileHash(filePath) {
    return new Promise((resolve) => {
        try {
            const stats = fs.statSync(filePath);
            const size = stats.size;
            
            // If file is smaller than 128KB, just hash the whole thing
            if (size <= 131072) {
                const data = fs.readFileSync(filePath);
                return resolve(crypto.createHash('md5').update(data).digest('hex'));
            }

            const fd = fs.openSync(filePath, 'r');
            const headBuffer = Buffer.alloc(65536);
            const tailBuffer = Buffer.alloc(65536);

            fs.readSync(fd, headBuffer, 0, 65536, 0);
            fs.readSync(fd, tailBuffer, 0, 65536, size - 65536);
            fs.closeSync(fd);

            const hash = crypto.createHash('md5');
            hash.update(size.toString());
            hash.update(headBuffer);
            hash.update(tailBuffer);
            
            resolve(hash.digest('hex'));
        } catch (err) {
            console.error(`Error hashing ${filePath}:`, err);
            resolve(null);
        }
    });
}

// TV Shows: {Series TitleYear} - S{season:00}E{episode:00} - {Episode CleanTitle:90} ...
const tvRegex = /^(.*?)\s*-\s*S(\d+)E(\d+)\s*-\s*(.*?)(?:\s*\[.*\])*$/i;
// Movies: {Movie CleanTitle} {(Release Year)} [imdbid-{ImdbId}] ...
const movieRegex = /^(.*?)\s*(?:\((\d{4})\))?(?:\s*\[imdbid-(tt\d+)\])?(?:.*)$/i;

function parseFilename(filename) {
    const nameWithoutExt = path.basename(filename, path.extname(filename));

    const tvMatch = nameWithoutExt.match(/^(.*?)\s*-\s*S(\d+)E(\d+)\s*-\s*(.*?)(?:\s*\[.*\])*$/i);
    if (tvMatch) {
        let title = tvMatch[1].trim();
        let year = null;
        const yearMatch = title.match(/\((\d{4})\)$/);
        if (yearMatch) {
            year = parseInt(yearMatch[1], 10);
            title = title.replace(/\s*\(\d{4}\)$/, '').trim();
        }

        return {
            type: 'tv',
            title: title,
            season: parseInt(tvMatch[2], 10),
            episode: parseInt(tvMatch[3], 10),
            episodeTitle: tvMatch[4].trim(),
            year: year
        };
    }

    let title = nameWithoutExt;
    let year = null;
    let imdbId = null;

    const imdbMatch = nameWithoutExt.match(/\[imdbid-(tt\d+)\]/i);
    if (imdbMatch) {
        imdbId = imdbMatch[1];
    }

    const yearMatch = nameWithoutExt.match(/\((\d{4})\)/);
    if (yearMatch) {
        year = parseInt(yearMatch[1], 10);
    }

    // Attempt to extract title by removing everything after the year or imdbId
    let titleEnd = nameWithoutExt.length;
    if (yearMatch && yearMatch.index < titleEnd) titleEnd = yearMatch.index;
    if (imdbMatch && imdbMatch.index < titleEnd) titleEnd = imdbMatch.index;

    title = nameWithoutExt.substring(0, titleEnd).trim();

    // If it still has weird trailing dashes
    title = title.replace(/\s+-$/, '').trim();

    return { type: 'movie', title, year, imdbId };
}

async function scanDirectory() {
    console.log(`Scanning directory: ${MEDIA_DIR}`);
    const activeHashes = new Set();

    const walkSync = (dir, filelist = []) => {
        const files = fs.readdirSync(dir);
        for (const file of files) {
            const filepath = path.join(dir, file);
            if (fs.statSync(filepath).isDirectory()) {
                filelist = walkSync(filepath, filelist);
            } else {
                if (VIDEO_EXTS.includes(path.extname(file).toLowerCase())) {
                    filelist.push(filepath);
                }
            }
        }
        return filelist;
    };

    const mediaFiles = walkSync(MEDIA_DIR);

    for (const file of mediaFiles) {
        const hash = await getFileHash(file);
        if (!hash) continue;
        
        activeHashes.add(hash);
        const existing = getMedia(hash);
        
        // Find sidecar subtitles
        const baseName = file.substring(0, file.lastIndexOf('.'));
        let subPath = null;
        if (fs.existsSync(baseName + '.srt')) subPath = baseName + '.srt';
        else if (fs.existsSync(baseName + '.vtt')) subPath = baseName + '.vtt';

        if (existing && existing.path === file && existing.tmdbId) {
            // Already scanned and has TMDB data, just update sub if needed
            updateMedia(hash, { sidecarSubtitle: subPath });
            continue;
        }

        console.log(`New media found: ${path.basename(file)}`);
        const parsed = parseFilename(path.basename(file));
        
        let tmdbData = null;
        let tmdbId = existing ? existing.tmdbId : null;

        if (!tmdbId) {
            if (parsed.imdbId) {
                tmdbData = await findByImdbId(parsed.imdbId);
                if (tmdbData) tmdbData = tmdbData.data;
            } else {
                tmdbData = await searchMedia(parsed.title, parsed.year, parsed.type);
            }
            if (tmdbData) tmdbId = tmdbData.id;
        }

        // If we have a TMDB ID but it's a TV show, try to get episode-specific info (stills, title, overview)
        let episodeData = null;
        if (tmdbId && parsed.type === 'tv') {
            episodeData = await getEpisodeInfo(tmdbId, parsed.season, parsed.episode);
        }

        let poster = existing ? existing.poster : null;
        let seriesPoster = existing ? existing.seriesPoster : null;
        let description = existing ? existing.description : '';
        let tmdbMatchFound = !!tmdbId;

        // 1. Handle Series/Movie Poster (The vertical one)
        if (tmdbData && tmdbData.poster_path) {
            // Use tmdbId as part of the filename for series posters to avoid duplication
            const posterKey = parsed.type === 'tv' ? `series_${tmdbId}` : hash;
            const downloadedSeriesPoster = await downloadPoster(tmdbData.poster_path, posterKey, !existing || !existing.tmdbId);
            
            if (parsed.type === 'tv') {
                seriesPoster = downloadedSeriesPoster;
            } else {
                poster = downloadedSeriesPoster;
            }
            
            description = tmdbData.overview || description;
        }

        // 2. Handle Episode Still (The horizontal one)
        if (episodeData && episodeData.still_path) {
            // For episodes, 'poster' is the still, but we kept 'seriesPoster' for the show row
            poster = await downloadPoster(episodeData.still_path, hash, !existing || !existing.tmdbId);
            description = episodeData.overview || description;
            if (episodeData.name) parsed.episodeTitle = episodeData.name;
        }

        if (!poster) {
            poster = await extractKeyframe(file, hash);
        }

        const embeddedSubs = await getSubtitleTracks(file);
        const duration = await getDuration(file);

        const mediaInfo = {
            hash,
            path: file,
            filename: path.basename(file),
            type: parsed.type,
            title: parsed.title,
            season: parsed.season,
            episode: parsed.episode,
            episodeTitle: parsed.episodeTitle,
            year: parsed.year || (tmdbData ? (tmdbData.release_date ? tmdbData.release_date.substring(0,4) : null) : null),
            description: description,
            duration,
            poster,
            seriesPoster,
            sidecarSubtitle: subPath,
            embeddedSubs,
            tmdbId
        };

        updateMedia(hash, mediaInfo);
    }

    cleanupMissing(activeHashes);
    console.log(`Scan complete. Found ${activeHashes.size} media files.`);
}

function startWatcher() {
    scanDirectory(); // Initial scan
    
    // Optional: could use chokidar to watch for new files, 
    // but for simplicity and stability, we'll just scan on startup.
    // If we want real-time we can use:
    // chokidar.watch(MEDIA_DIR, { ignored: /(^|[\/\\])\../ }).on('add', (path) => { ... })
}

module.exports = {
    startWatcher,
    scanDirectory
};
