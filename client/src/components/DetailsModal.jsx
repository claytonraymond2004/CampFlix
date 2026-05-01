import React, { useEffect, useState, useMemo } from 'react';
import { Play, X, Check, RotateCcw } from 'lucide-react';

function DetailsModal({ media, onClose, onUpdate, onPlay, onSelectEpisode }) {
  const [selectedSeason, setSelectedSeason] = useState(null);
  // localProgress overrides episode progress for instant UI feedback without re-opening modal
  // Keys are episode hashes, values are progress numbers (null = cleared/unwatched)
  const [localProgress, setLocalProgress] = useState({});

  // Prevent scrolling on background when modal is open
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = 'auto';
    };
  }, []);

  const seasons = useMemo(() => {
    if (media.type !== 'tv_show') return [];
    const s = {};
    media.episodes.forEach(ep => {
      if (!s[ep.season]) s[ep.season] = [];
      s[ep.season].push(ep);
    });
    return Object.keys(s).sort((a, b) => a - b).map(num => ({
      number: parseInt(num),
      episodes: s[num].sort((a, b) => a.episode - b.episode)
    }));
  }, [media]);

  useEffect(() => {
    if (media.type === 'tv_show' && seasons.length > 0 && selectedSeason === null) {
      // Find furthest watched/watching season
      let furthestSeason = seasons[0].number;

      // Check for any progress in any season
      for (const season of seasons) {
        const hasActivity = season.episodes.some(ep => ep.progress > 0);
        if (hasActivity) {
          furthestSeason = season.number;
        }
      }

      setSelectedSeason(furthestSeason);
    }
  }, [media, seasons, selectedSeason]);

  const fallbackImage = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 800 400"><rect width="100%" height="100%" fill="%23222"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" fill="%23666" font-family="sans-serif">No Image</text></svg>';

  const displayTitle = media.type === 'tv'
    ? `${media.title} S${media.season}E${media.episode} - ${media.episodeTitle || 'Episode'}`
    : media.title;

  const handlePlayClick = (item, startOver) => {
    const isMobile = window.matchMedia('(max-width: 768px)').matches;
    if (isMobile) {
      try {
        if (document.documentElement.requestFullscreen) {
          document.documentElement.requestFullscreen();
        }
      } catch (err) {
        console.warn("Fullscreen failed:", err);
      }
    }
    onPlay(item, startOver);
  };

  const handleMarkAsWatched = async (e, ep) => {
    e.stopPropagation();
    // Optimistic update
    setLocalProgress(prev => ({ ...prev, [ep.hash]: ep.duration }));
    try {
      await fetch(`/api/progress/${ep.hash}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ time: ep.duration })
      });
      if (onUpdate) onUpdate();
    } catch (err) {
      console.error("Error marking as watched:", err);
      // Revert on failure
      setLocalProgress(prev => { const n = { ...prev }; delete n[ep.hash]; return n; });
    }
  };

  const handleUnmarkWatched = async (e, ep) => {
    e.stopPropagation();
    // Optimistic update: treat as 0 progress locally
    setLocalProgress(prev => ({ ...prev, [ep.hash]: 0 }));
    try {
      await fetch(`/api/progress/${ep.hash}`, { method: 'DELETE' });
      if (onUpdate) onUpdate();
    } catch (err) {
      console.error("Error unmarking as watched:", err);
      // Revert on failure
      setLocalProgress(prev => { const n = { ...prev }; delete n[ep.hash]; return n; });
    }
  };

  const currentSeasonEpisodes = seasons.find(s => s.number === selectedSeason)?.episodes || [];

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={e => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose}>
          <X size={24} />
        </button>

        <div className="modal-hero">
          <img
            src={media.poster || fallbackImage}
            alt={displayTitle}
            onError={(e) => { e.target.src = fallbackImage; }}
            style={{ objectPosition: 'center 20%' }}
          />
          <div className="modal-hero-fade"></div>
        </div>

        <div className="modal-body">
          <h2 className="modal-title">{displayTitle}</h2>

          <div className="modal-meta">
            {media.year && <span>{media.year}</span>}
            {media.type === 'movie' && <span>Movie</span>}
            {(media.type === 'tv' || media.type === 'tv_show') && <span>TV Show</span>}
            {media.type === 'tv_show' && <span>{seasons.length} {seasons.length === 1 ? 'Season' : 'Seasons'}</span>}
            {media.type !== 'tv_show' && media.progress > 0 && <span style={{ color: 'var(--accent-color)' }}>Resume Available</span>}
          </div>

          {media.type !== 'tv_show' && (
            <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', marginBottom: '2rem' }}>
              {media.progress > 0 ? (
                <>
                  <button className="play-button" onClick={() => handlePlayClick(media, false)} style={{ marginBottom: 0 }}>
                    <Play size={24} fill="currentColor" />
                    Resume
                  </button>
                  <button className="play-button" onClick={() => handlePlayClick(media, true)} style={{ marginBottom: 0, background: 'rgba(255,255,255,0.2)', color: 'white' }}>
                    <RotateCcw size={18} />
                    Start Over
                  </button>
                </>
              ) : (
                <button className="play-button" onClick={() => handlePlayClick(media, false)} style={{ marginBottom: 0 }}>
                  <Play size={24} fill="currentColor" />
                  Play
                </button>
              )}
            </div>
          )}

          <p className="modal-description" style={{ marginBottom: media.type === 'tv_show' ? '2rem' : '1rem' }}>
            {media.description || "No description available."}
          </p>

          {media.type === 'tv_show' && (
            <div className="season-browser">
              <div className="season-pills">
                {seasons.map(s => (
                  <button
                    key={s.number}
                    className={`season-pill ${selectedSeason === s.number ? 'active' : ''}`}
                    onClick={() => setSelectedSeason(s.number)}
                  >
                    Season {s.number}
                  </button>
                ))}
              </div>

              <div className="episode-list">
                {currentSeasonEpisodes.map(ep => {
                  // Merge server progress with any local optimistic overrides
                  const effectiveProgress = ep.hash in localProgress ? localProgress[ep.hash] : ep.progress;
                  const isWatched = ep.duration && effectiveProgress > ep.duration * 0.95;
                  const isWatching = effectiveProgress > 0 && !isWatched;

                  return (
                    <div key={ep.hash} className={`episode-item ${isWatched ? 'watched' : ''}`} onClick={() => {
                      const prog = ep.hash in localProgress ? localProgress[ep.hash] : ep.progress;
                      if (prog > 0 && onSelectEpisode) {
                        // Has progress: open the episode's own DetailsModal (Resume / Start Over)
                        onSelectEpisode(ep);
                      } else {
                        handlePlayClick(ep, false);
                      }
                    }}>
                      <div className="episode-thumbnail">
                        <img src={ep.poster || fallbackImage} alt={ep.episodeTitle} />
                        <div className="episode-play-overlay">
                          <Play size={32} fill="white" />
                        </div>

                        {isWatched && (
                          <div className="watched-badge">
                            <Check size={12} />
                            Watched
                          </div>
                        )}

                        {isWatching && (
                          <div className="episode-progress-bar">
                            <div
                              className="episode-progress-fill"
                              style={{ width: `${(effectiveProgress / ep.duration) * 100}%` }}
                            ></div>
                          </div>
                        )}
                      </div>
                      <div className="episode-info">
                        <div className="episode-header">
                          <span className="episode-number">{ep.episode}. {ep.episodeTitle || `Episode ${ep.episode}`}</span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                            {isWatched ? (
                              <button className="mark-watched-btn unmark" onClick={(e) => handleUnmarkWatched(e, ep)}>
                                <RotateCcw size={14} />
                                Mark Unwatched
                              </button>
                            ) : (
                              <button className="mark-watched-btn" onClick={(e) => handleMarkAsWatched(e, ep)}>
                                <Check size={14} />
                                Mark Watched
                              </button>
                            )}
                            {ep.duration && <span className="episode-duration">{Math.floor(ep.duration / 60)}m</span>}
                          </div>
                        </div>
                        <p className="episode-desc">{ep.description}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default DetailsModal;
