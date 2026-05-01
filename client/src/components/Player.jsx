import React, { useRef, useEffect, useState, useCallback } from 'react';
import { ArrowLeft, Play, Pause, Volume2, VolumeX, Maximize, Subtitles, Settings, PictureInPicture } from 'lucide-react';

function Player({ media, onClose }) {
  const videoRef = useRef(null);
  const [quality, setQuality] = useState('copy'); // direct, copy, high, medium, low
  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [startOffset, setStartOffset] = useState(media.progress || 0);
  const [showCcMenu, setShowCcMenu] = useState(false);
  const [showQualityMenu, setShowQualityMenu] = useState(false);
  const [activeTrackIndex, setActiveTrackIndex] = useState(-1);
  const [isControlsVisible, setIsControlsVisible] = useState(true);
  const inactivityTimer = useRef(null);
  const progressInterval = useRef(null);

  const displayTitle = media.type === 'tv' 
    ? `${media.title} S${media.season}E${media.episode}`
    : media.title;

  const tracksList = [];
  if (media.sidecarSubtitle) {
      tracksList.push({ label: 'External Subtitle' });
  }
  if (Array.isArray(media.embeddedSubs)) {
      media.embeddedSubs.forEach((sub) => {
          tracksList.push({ 
              label: sub.title + (sub.language && sub.language !== 'und' ? ` (${sub.language})` : '')
          });
      });
  }

  const handleTrackSelect = (idx) => {
    setActiveTrackIndex(idx);
    setShowCcMenu(false);
    if (videoRef.current && videoRef.current.textTracks) {
        const tracks = videoRef.current.textTracks;
        for (let i = 0; i < tracks.length; i++) {
            tracks[i].mode = (i === idx) ? 'showing' : 'hidden';
        }
    }
  };

  const resetInactivityTimer = useCallback((forceHide = false) => {
    if (inactivityTimer.current) clearTimeout(inactivityTimer.current);
    
    if (forceHide) {
      setIsControlsVisible(false);
      setShowCcMenu(false);
      setShowQualityMenu(false);
      return;
    }

    setIsControlsVisible(true);
    inactivityTimer.current = setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused) {
        setIsControlsVisible(false);
        setShowCcMenu(false);
        setShowQualityMenu(false);
      }
    }, 3000);
  }, []);

  useEffect(() => {
    // Attempt orientation lock on mobile
    const lockOrientation = async () => {
      try {
        if (window.screen.orientation && window.screen.orientation.lock) {
          await window.screen.orientation.lock('landscape');
        }
      } catch (err) {
        // Many browsers require fullscreen for this to work
        console.warn("Orientation lock failed (probably needs fullscreen):", err);
      }
    };

    lockOrientation();

    resetInactivityTimer();
    const handleMove = () => resetInactivityTimer();
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mousedown', handleMove);

    return () => {
      if (window.screen.orientation && window.screen.orientation.unlock) {
        window.screen.orientation.unlock();
      }
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mousedown', handleMove);
      if (inactivityTimer.current) clearTimeout(inactivityTimer.current);
    };
  }, [resetInactivityTimer]);

  const togglePlay = useCallback(() => {
    if (!videoRef.current) return;
    const isMobile = window.matchMedia('(max-width: 768px)').matches;
    if (videoRef.current.paused) {
      if (isMobile && !document.fullscreenElement) {
        try {
          document.documentElement.requestFullscreen();
        } catch (err) {}
      }
      videoRef.current.play();
      if (isMobile) {
        const isLandscape = window.innerWidth > window.innerHeight;
        if (isLandscape) {
          resetInactivityTimer(true); // Force hide immediately in landscape
        } else {
          resetInactivityTimer(); // Standard 3s fade in portrait
        }
      } else {
        resetInactivityTimer();
      }
    } else {
      videoRef.current.pause();
      setIsControlsVisible(true);
    }
  }, [resetInactivityTimer]);

  const skip = useCallback((seconds) => {
    if (!videoRef.current) return;
    const newTime = currentTime + seconds;
    const clampedTime = Math.max(0, Math.min(newTime, media.duration || 100000));
    
    if (quality === 'direct') {
      videoRef.current.currentTime = clampedTime;
    } else {
      setStartOffset(clampedTime);
      const src = `/api/stream/${media.hash}?quality=${quality}&start=${clampedTime}&t=${Date.now()}`;
      videoRef.current.src = src;
      videoRef.current.play().catch(console.error);
    }
    resetInactivityTimer();
  }, [currentTime, media.duration, media.hash, quality, resetInactivityTimer]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      // Don't trigger if user is in an input or something
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;

      switch (e.code) {
        case 'Space':
        case 'KeyK':
          e.preventDefault();
          togglePlay();
          break;
        case 'ArrowRight':
        case 'KeyL':
          e.preventDefault();
          skip(10);
          break;
        case 'ArrowLeft':
        case 'KeyJ':
          e.preventDefault();
          skip(-10);
          break;
        case 'KeyF':
          e.preventDefault();
          if (document.fullscreenElement) document.exitFullscreen();
          else document.documentElement.requestFullscreen();
          break;
        case 'KeyM':
          e.preventDefault();
          toggleMute();
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [togglePlay, skip]);

  useEffect(() => {
    // Ping progress every 5 seconds
    progressInterval.current = setInterval(() => {
      if (videoRef.current && !videoRef.current.paused) {
        let saveTime = videoRef.current.currentTime;
        if (quality !== 'direct') saveTime += startOffset;
        
        fetch(`/api/progress/${media.hash}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ time: saveTime })
        }).catch(err => console.error("Progress save error:", err));
      }
    }, 5000);

    return () => clearInterval(progressInterval.current);
  }, [media.hash, quality, startOffset]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const updateTime = () => {
      if (quality === 'direct') {
        setCurrentTime(video.currentTime);
      } else {
        setCurrentTime(startOffset + video.currentTime);
      }
    };

    video.addEventListener('timeupdate', updateTime);
    video.addEventListener('play', () => {
      setIsPlaying(true);
      const isMobile = window.matchMedia('(max-width: 768px)').matches;
      if (!isMobile) resetInactivityTimer();
    });
    video.addEventListener('pause', () => {
      setIsPlaying(false);
      setIsControlsVisible(true);
    });

    const handleMobileStateChange = () => {
      const isMobile = window.matchMedia('(max-width: 768px)').matches;
      if (!isMobile) return;

      const isPortrait = window.innerHeight > window.innerWidth;
      const isNotFullscreen = !document.fullscreenElement;

      if (isPortrait || isNotFullscreen) {
        if (videoRef.current && !videoRef.current.paused) {
          videoRef.current.pause();
        }
      }
    };

    document.addEventListener('fullscreenchange', handleMobileStateChange);
    window.addEventListener('resize', handleMobileStateChange);

    return () => {
      video.removeEventListener('timeupdate', updateTime);
      video.removeEventListener('play', () => setIsPlaying(true));
      video.removeEventListener('pause', () => setIsPlaying(false));
      document.removeEventListener('fullscreenchange', handleMobileStateChange);
      window.removeEventListener('resize', handleMobileStateChange);
    };
  }, [quality, startOffset, resetInactivityTimer]);
  
  // --- Document Title ---
  useEffect(() => {
    document.title = `CampFlix | ${displayTitle}`;
    return () => {
      document.title = 'CampFlix';
    };
  }, [displayTitle]);
  // -------------------------

  // --- MediaSession Integration ---
  useEffect(() => {
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new window.MediaMetadata({
        title: displayTitle,
        artist: media.type === 'tv' ? media.title : 'CampFlix',
        album: media.type === 'tv' ? `Season ${media.season} Episode ${media.episode}` : (media.year ? `${media.year}` : 'Movie'),
        artwork: [
          { src: media.poster, sizes: '512x512', type: 'image/jpeg' }
        ]
      });

      // Handlers
      navigator.mediaSession.setActionHandler('play', togglePlay);
      navigator.mediaSession.setActionHandler('pause', togglePlay);
      navigator.mediaSession.setActionHandler('seekbackward', () => skip(-10));
      navigator.mediaSession.setActionHandler('seekforward', () => skip(10));
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (details.seekTime !== undefined) {
          handleSeek({ target: { value: details.seekTime } });
        }
      });

      return () => {
        navigator.mediaSession.setActionHandler('play', null);
        navigator.mediaSession.setActionHandler('pause', null);
        navigator.mediaSession.setActionHandler('seekbackward', null);
        navigator.mediaSession.setActionHandler('seekforward', null);
        navigator.mediaSession.setActionHandler('seekto', null);
      };
    }
  }, [displayTitle, media, togglePlay, skip]);

  useEffect(() => {
    if ('mediaSession' in navigator && videoRef.current && media.duration > 0) {
      try {
        navigator.mediaSession.setPositionState({
          duration: media.duration,
          playbackRate: videoRef.current.playbackRate || 1,
          position: Math.min(currentTime, media.duration)
        });
      } catch (e) {
        // Fallback for some browsers or edge cases
      }
    }
  }, [currentTime, media.duration]);
  // --------------------------------

  const handleLoadedMetadata = () => {
    if (quality === 'direct' && media.progress > 0 && startOffset > 0) {
      videoRef.current.currentTime = startOffset;
      setStartOffset(0); // For direct, we just use absolute currentTime
    }
  };

  const handleQualityChange = (newQuality) => {
    let newStart = quality === 'direct' ? videoRef.current.currentTime : startOffset + videoRef.current.currentTime;
    
    setQuality(newQuality);
    setStartOffset(newStart);
    
    if (videoRef.current) {
      const src = `/api/stream/${media.hash}?quality=${newQuality}&start=${newStart}&t=${Date.now()}`;
      videoRef.current.src = src;
      videoRef.current.play().catch(console.error);
    }
  };

  const toggleMute = () => {
    if (!videoRef.current) return;
    videoRef.current.muted = !videoRef.current.muted;
    setIsMuted(videoRef.current.muted);
    resetInactivityTimer();
  };

  const handleSeek = (e) => {
    const newTime = parseFloat(e.target.value);
    setCurrentTime(newTime);
    
    if (quality === 'direct') {
      videoRef.current.currentTime = newTime;
    } else {
      setStartOffset(newTime);
      const src = `/api/stream/${media.hash}?quality=${quality}&start=${newTime}&t=${Date.now()}`;
      videoRef.current.src = src;
      videoRef.current.play().catch(console.error);
    }
    resetInactivityTimer();
  };

  const togglePiP = async () => {
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (videoRef.current) {
        await videoRef.current.requestPictureInPicture();
      }
    } catch (error) {
      console.error("PiP failed", error);
    }
  };


  const formatTime = (seconds) => {
    if (isNaN(seconds)) return "0:00";
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  let initialSrc = `/api/stream/${media.hash}?quality=${quality}`;
  if (quality !== 'direct' && startOffset > 0) {
    initialSrc += `&start=${startOffset}`;
  }

  const duration = media.duration || 0;

  const handleVideoClick = (e) => {
    const isMobile = window.matchMedia('(max-width: 768px)').matches;
    
    if (isMobile) {
      if (!isControlsVisible) {
        // Tapping while hidden -> pause and show
        if (isPlaying) videoRef.current.pause();
        resetInactivityTimer();
      } else {
        // Tapping while visible
        if (!isPlaying) {
          // If paused, tapping the video resumes
          togglePlay();
        } else {
          // If playing, tapping the video hides them
          resetInactivityTimer(true);
        }
      }
    } else {
      togglePlay();
    }
  };

  return (
    <div className={`player-container ${!isControlsVisible ? 'inactive' : ''}`}>
      <video
        ref={videoRef}
        className="video-element"
        autoPlay
        disableRemotePlayback
        onLoadedMetadata={handleLoadedMetadata}
        onClick={handleVideoClick}
      >
        <source src={initialSrc} type="video/mp4" />
        {media.sidecarSubtitle && (
          <track 
            kind="subtitles" 
            src={`/api/subtitles/external/${media.hash}${quality !== 'direct' && startOffset > 0 ? `?start=${startOffset}` : ''}`} 
            srcLang="en" 
            label="External Subtitle" 
          />
        )}
        {Array.isArray(media.embeddedSubs) && media.embeddedSubs.map((sub, idx) => (
          <track 
            key={sub.index}
            kind="subtitles" 
            src={`/api/subtitles/embedded/${media.hash}/${sub.index}${quality !== 'direct' && startOffset > 0 ? `?start=${startOffset}` : ''}`} 
            srcLang={sub.language} 
            label={sub.title + (sub.language && sub.language !== 'und' ? ` (${sub.language})` : '')} 
          />
        ))}
      </video>

      {isControlsVisible && !isPlaying && (
        <div className="center-play-overlay" onClick={togglePlay}>
          <div className="center-play-button">
            <Play size={64} fill="white" color="white" />
          </div>
        </div>
      )}

      <div className={`player-ui ${isControlsVisible ? 'visible' : ''}`}>
        <div className="player-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
            <button className="player-back" onClick={onClose}>
              <ArrowLeft size={32} />
            </button>
            <span className="player-title">{displayTitle}</span>
          </div>
          <div className="player-header-actions">
            <div style={{ position: 'relative' }}>
              <button onClick={() => setShowQualityMenu(!showQualityMenu)}>
                <Settings size={28} color="white" />
              </button>
              {showQualityMenu && (
                <div className="cc-menu top">
                  {[
                    { label: 'Direct Stream', value: 'direct' },
                    { label: 'Direct Video (Transcode Audio)', value: 'copy' },
                    { label: 'Transcode High', value: 'high' },
                    { label: 'Transcode Medium', value: 'medium' },
                    { label: 'Transcode Low', value: 'low' }
                  ].map(option => (
                    <div 
                      key={option.value} 
                      className="cc-menu-item" 
                      onClick={() => {
                        handleQualityChange(option.value);
                        setShowQualityMenu(false);
                      }}
                    >
                      {quality === option.value ? '✓ ' : ''}{option.label}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
        
        <div className="player-controls-bottom">
          <input 
            type="range" 
            className="player-scrubber" 
            min="0" 
            max={duration > 0 ? duration : 100} 
            value={currentTime} 
            onChange={handleSeek}
          />
          <div className="player-controls-row">
            <div className="player-controls-left">
              <button onClick={togglePlay}>
                {isPlaying ? <Pause size={24} /> : <Play size={24} />}
              </button>
              <button onClick={toggleMute}>
                {isMuted ? <VolumeX size={24} /> : <Volume2 size={24} />}
              </button>
              <span className="time-display">
                {formatTime(currentTime)} / {formatTime(duration)}
              </span>
            </div>
            <div className="player-controls-right">
              <button onClick={togglePiP} title="Picture in Picture">
                <PictureInPicture size={24} />
              </button>
              {tracksList.length > 0 && (
                <div style={{ position: 'relative' }}>
                    <button onClick={() => setShowCcMenu(!showCcMenu)}>
                      <Subtitles size={24} color={activeTrackIndex !== -1 ? 'white' : 'gray'} />
                    </button>
                    {showCcMenu && (
                        <div className="cc-menu">
                            <div className="cc-menu-item" onClick={() => handleTrackSelect(-1)}>
                                {activeTrackIndex === -1 ? '✓ ' : ''}Off
                            </div>
                            {tracksList.map((t, idx) => (
                                <div key={idx} className="cc-menu-item" onClick={() => handleTrackSelect(idx)}>
                                    {activeTrackIndex === idx ? '✓ ' : ''}{t.label}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
              )}
              <button onClick={() => {
                if (document.fullscreenElement) document.exitFullscreen();
                else document.documentElement.requestFullscreen();
              }}>
                <Maximize size={24} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default Player;
