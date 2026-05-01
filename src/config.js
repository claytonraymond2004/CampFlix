require('dotenv').config();
const fs = require('fs');
const path = require('path');

const MEDIA_DIR = process.env.MEDIA_DIR;
const TMDB_API_TOKEN = process.env.TMDB_API_TOKEN;
const PORT = process.env.PORT || 3000;

if (!MEDIA_DIR) {
    console.error("ERROR: MEDIA_DIR environment variable is not defined. Please check your .env file.");
    process.exit(1);
}

if (!fs.existsSync(MEDIA_DIR)) {
    console.error(`ERROR: The directory specified in MEDIA_DIR does not exist or is not accessible: ${MEDIA_DIR}`);
    process.exit(1);
}

const DATA_DIR = path.join(__dirname, '..', '.data');
const POSTERS_DIR = path.join(DATA_DIR, 'posters');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

// Ensure data directories exist
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(POSTERS_DIR)) fs.mkdirSync(POSTERS_DIR, { recursive: true });

module.exports = {
    MEDIA_DIR,
    TMDB_API_TOKEN,
    PORT,
    DATA_DIR,
    POSTERS_DIR,
    STATE_FILE
};
