import { useState, useEffect, useMemo } from 'react';
import MediaRow from './components/MediaRow';
import DetailsModal from './components/DetailsModal';
import Player from './components/Player';

function App() {
  const [library, setLibrary] = useState({ continueWatching: [], movies: [], tvShows: [] });
  const [selectedMedia, setSelectedMedia] = useState(null);
  const [playingMedia, setPlayingMedia] = useState(null);

  const fetchLibrary = () => {
    fetch('/api/library')
      .then(res => res.json())
      .then(data => setLibrary(data))
      .catch(err => console.error("Error fetching library:", err));
  };

  useEffect(() => {
    fetchLibrary();
  }, []);

  useEffect(() => {
    document.title = 'CampFlix';
  }, []);


  const groupTVShows = (episodes) => {
    const showsMap = {};
    episodes.forEach(ep => {
      const showTitle = ep.title;
      if (!showsMap[showTitle]) {
        showsMap[showTitle] = {
          type: 'tv_show',
          title: showTitle,
          year: ep.year,
          description: ep.description,
          // Prefer the series poster (TMDB show art), fall back to episode still
          poster: ep.seriesPoster || ep.poster,
          episodes: []
        };
      } else if (!showsMap[showTitle].poster && (ep.seriesPoster || ep.poster)) {
        // Fill in poster if we didn't have one yet
        showsMap[showTitle].poster = ep.seriesPoster || ep.poster;
      }
      showsMap[showTitle].episodes.push(ep);
    });

    return Object.values(showsMap).map(show => {
      show.episodes.sort((a, b) => {
        if (a.season !== b.season) return a.season - b.season;
        return a.episode - b.episode;
      });
      return show;
    });
  };

  const processedTVShows = useMemo(() => {
    return groupTVShows(library.tvShows);
  }, [library.tvShows]);

  // Go straight to the player — resume decision is already made in DetailsModal's UI
  const handlePlay = (mediaItem, startOver, episodeList = null) => {
    const mediaToPlay = { ...mediaItem };
    if (startOver) mediaToPlay.progress = 0;
    // Attach the full ordered episode list if provided (for TV auto-play)
    if (episodeList) mediaToPlay._allEpisodes = episodeList;
    setSelectedMedia(null);
    setPlayingMedia(mediaToPlay);
  };

  const handleNextEpisode = (nextEp) => {
    // Called by Player when auto-playing next episode
    const mediaToPlay = { ...nextEp, progress: 0, _allEpisodes: playingMedia._allEpisodes };
    setPlayingMedia(mediaToPlay);
    fetchLibrary();
  };

  if (playingMedia) {
    return <Player
      media={playingMedia}
      onClose={() => {
        setPlayingMedia(null);
        fetchLibrary();
      }}
      onNextEpisode={handleNextEpisode}
    />;
  }

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo-container">
          <img src="/campfire.svg" alt="Campfire Icon" className="header-logo" />
          <h1>CampFlix</h1>
        </div>
      </header>

      <main>
        {library.continueWatching.length > 0 && (
          <MediaRow title="Continue Watching" media={library.continueWatching} onSelect={setSelectedMedia} />
        )}

        <MediaRow title="Movies" media={library.movies} onSelect={setSelectedMedia} />
        <MediaRow title="TV Shows" media={processedTVShows} onSelect={setSelectedMedia} />
      </main>

      {selectedMedia && (
        <DetailsModal
          media={selectedMedia}
          onClose={() => setSelectedMedia(null)}
          onUpdate={fetchLibrary}
          onPlay={(item, startOver) => {
            // For TV shows opened from DetailsModal, pass the full episode list
            const epList = selectedMedia.type === 'tv_show'
              ? selectedMedia.episodes
              : (item.type === 'tv' && processedTVShows.find(s => s.title === item.title)?.episodes)
              || null;
            handlePlay(item, startOver, epList);
          }}
          onSelectEpisode={ep => setSelectedMedia({ ...ep })}
        />
      )}
    </div>
  );
}

export default App;
