const fs = require('fs');
const path = require('path');
const { TMDB_API_TOKEN, POSTERS_DIR } = require('./config');

const TMDB_BASE_URL = 'https://api.themoviedb.org/3';
const TMDB_IMAGE_BASE_URL = 'https://image.tmdb.org/t/p/w500';

async function fetchFromTMDB(endpoint, queryParams = {}) {
    if (!TMDB_API_TOKEN) return null;

    const url = new URL(`${TMDB_BASE_URL}${endpoint}`);
    Object.keys(queryParams).forEach(key => url.searchParams.append(key, queryParams[key]));

    try {
        const response = await fetch(url.toString(), {
            headers: {
                accept: 'application/json',
                Authorization: `Bearer ${TMDB_API_TOKEN}`
            }
        });
        if (!response.ok) return null;
        return await response.json();
    } catch (err) {
        console.error("TMDB API Error:", err);
        return null;
    }
}

async function findByImdbId(imdbId) {
    const data = await fetchFromTMDB(`/find/${imdbId}`, { external_source: 'imdb_id' });
    if (data) {
        if (data.movie_results && data.movie_results.length > 0) return { type: 'movie', data: data.movie_results[0] };
        if (data.tv_results && data.tv_results.length > 0) return { type: 'tv', data: data.tv_results[0] };
    }
    return null;
}

async function searchMedia(title, year, type) {
    const endpoint = type === 'movie' ? '/search/movie' : '/search/tv';
    const params = { query: title };
    if (year) params[type === 'movie' ? 'primary_release_year' : 'first_air_date_year'] = year;

    const data = await fetchFromTMDB(endpoint, params);
    if (data && data.results && data.results.length > 0) {
        return data.results[0];
    }
    return null;
}

async function getEpisodeInfo(seriesId, seasonNumber, episodeNumber) {
    return await fetchFromTMDB(`/tv/${seriesId}/season/${seasonNumber}/episode/${episodeNumber}`);
}

async function downloadPoster(posterPath, hash, overwrite = false) {
    if (!posterPath) return null;
    const url = `${TMDB_IMAGE_BASE_URL}${posterPath}`;
    const targetPath = path.join(POSTERS_DIR, `${hash}.jpg`);

    if (!overwrite && fs.existsSync(targetPath)) return `/posters/${hash}.jpg`;

    try {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Failed to fetch ${url}`);
        const buffer = await response.arrayBuffer();
        fs.writeFileSync(targetPath, Buffer.from(buffer));
        return `/posters/${hash}.jpg`;
    } catch (err) {
        console.error("Poster download error:", err);
        return null;
    }
}

module.exports = {
    findByImdbId,
    searchMedia,
    getEpisodeInfo,
    downloadPoster
};
