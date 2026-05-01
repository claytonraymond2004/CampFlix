const ffmpeg = require('fluent-ffmpeg');
const ffmpegStatic = require('ffmpeg-static');
const fs = require('fs');
const path = require('path');
const { POSTERS_DIR } = require('./config');

ffmpeg.setFfmpegPath(ffmpegStatic);

function extractKeyframe(videoPath, hash) {
    return new Promise((resolve) => {
        const targetPath = path.join(POSTERS_DIR, `${hash}.jpg`);
        if (fs.existsSync(targetPath)) {
            return resolve(`/posters/${hash}.jpg`);
        }

        ffmpeg(videoPath)
            .screenshots({
                timestamps: ['50%'], // Take a screenshot at 10% of the video length
                filename: `${hash}.jpg`,
                folder: POSTERS_DIR,
                size: '500x?'
            })
            .on('end', () => resolve(`/posters/${hash}.jpg`))
            .on('error', (err) => {
                console.error("Error generating keyframe:", err);
                resolve(null);
            });
    });
}

function transcodeStream(videoPath, res, startOffset = 0, quality = 'direct') {
    let command;

    if (quality === 'copy') {
        // Hybrid seek for copy mode: Fast seek to 10s before, then accurate seek for the rest.
        // This provides the best balance of speed and perfect AV sync.
        command = ffmpeg(videoPath);
        if (startOffset > 0) {
            const fastSeek = Math.max(0, startOffset - 10);
            const accurateSeek = startOffset - fastSeek;
            command.inputOptions(['-ss', fastSeek.toString()]);
            command.outputOptions(['-ss', accurateSeek.toString()]);
        }
    } else {
        // Fast seek (input-side) works for transcoding because we can fix sync with filters
        command = ffmpeg();
        if (startOffset > 0) {
            command.inputOptions(['-ss', startOffset.toString()]);
        }
        command.input(videoPath);
    }

    command
        .audioCodec('aac')
        .format('mp4')
        .outputOptions([
            '-movflags frag_keyframe+empty_moov+default_base_moof',
            '-avoid_negative_ts make_zero',
            '-map_metadata -1',
            '-fflags +genpts',
            '-max_muxing_queue_size 1024'
        ]);

    command.audioFilters([
        'aresample=async=1',
        'asetpts=PTS-STARTPTS'
    ]);

    if (quality === 'copy') {
        command.videoCodec('copy');
    } else {
        command.videoCodec('libx264').outputOptions(['-preset veryfast', '-crf 23']);
        command.videoFilters('setpts=PTS-STARTPTS');

        if (quality === 'high') {
            command.outputOptions(['-maxrate 5M', '-bufsize 10M']);
        } else if (quality === 'medium') {
            command.size('?x720').outputOptions(['-maxrate 2.5M', '-bufsize 5M']);
        } else if (quality === 'low') {
            command.size('?x480').outputOptions(['-maxrate 1M', '-bufsize 2M']);
        } else if (quality !== 'direct') {
            command.outputOptions([`-maxrate ${quality}`, `-bufsize ${quality}`]);
        }
    }

    command.on('error', (err, stdout, stderr) => {
        if (err.message && err.message.includes('SIGKILL')) return;
        console.error('Transcoding error:', err.message);
    });

    command.pipe(res, { end: true });

    // Store the command on the response object so we can kill it if the connection closes
    res.on('close', () => {
        command.kill('SIGKILL');
    });
}

function getSubtitleTracks(videoPath) {
    return new Promise((resolve) => {
        ffmpeg.ffprobe(videoPath, (err, metadata) => {
            if (err) return resolve([]);
            const streams = metadata.streams || [];
            const subs = streams
                .filter(s => s.codec_type === 'subtitle')
                .map((s, idx) => ({
                    index: idx,
                    language: (s.tags && s.tags.language) ? s.tags.language : 'und',
                    title: (s.tags && s.tags.title) ? s.tags.title : `Subtitle ${idx + 1}`
                }));
            resolve(subs);
        });
    });
}

function extractSubtitles(videoPath, res, index = 0, startOffset = 0) {
    let command = ffmpeg(videoPath);

    if (startOffset > 0) {
        command.inputOptions(['-ss', startOffset.toString()]);
    }

    command = command
        .noVideo()
        .noAudio();

    if (index !== null && index !== undefined) {
        command = command.outputOptions([`-map 0:s:${index}`]);
    }

    command = command.outputOptions(['-f webvtt']);

    command.on('error', (err) => {
        if (err.message && err.message.includes('SIGKILL')) return;
        console.error('Subtitle extraction error:', err.message);
    });

    command.pipe(res, { end: true });

    res.on('close', () => {
        command.kill('SIGKILL');
    });
}

function getDuration(videoPath) {
    return new Promise((resolve) => {
        ffmpeg.ffprobe(videoPath, (err, metadata) => {
            if (err) return resolve(0);
            resolve(metadata.format.duration || 0);
        });
    });
}

module.exports = {
    extractKeyframe,
    transcodeStream,
    getSubtitleTracks,
    extractSubtitles,
    getDuration
};
