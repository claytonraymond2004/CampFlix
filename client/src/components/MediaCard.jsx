import React from 'react';

function MediaCard({ item, onClick }) {
  const fallbackImage = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 250 375"><rect width="100%" height="100%" fill="%23222"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" fill="%23666" font-family="sans-serif">No Image</text></svg>';

  const displayTitle = item.type === 'tv' 
    ? `${item.title || item.filename} S${item.season}E${item.episode}`
    : item.type === 'tv_show'
    ? item.title
    : (item.title || item.filename);

  return (
    <div className="media-card-wrapper" onClick={onClick}>
      <div className="media-card">
        <img 
          src={item.poster || fallbackImage} 
          alt={displayTitle} 
          onError={(e) => { e.target.src = fallbackImage; }}
        />
        <div className="card-overlay">
          <h3 className="card-title">{displayTitle}</h3>
          <div className="card-meta">
            {item.year && <span>{item.year}</span>}
            {item.type === 'tv_show' && (
              <span style={{ marginLeft: '0.5rem', color: 'var(--accent-color)' }}>
                {item.episodes.length} Episodes
              </span>
            )}
          </div>
        </div>
        {item.type !== 'tv_show' && item.progress > 0 && (
          <div className="progress-bar-container">
            <div 
              className="progress-bar-fill" 
              style={{ width: item.duration ? `${Math.min(100, (item.progress / item.duration) * 100)}%` : '50%' }}
            ></div>
          </div>
        )}
      </div>
      <div className="media-card-label">{displayTitle}</div>
    </div>
  );
}

export default MediaCard;
