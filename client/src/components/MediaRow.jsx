import React from 'react';
import MediaCard from './MediaCard';

function MediaRow({ title, media, onSelect }) {
  if (!media || media.length === 0) return null;

  return (
    <div className="media-row">
      <h2 className="media-row-title">{title}</h2>
      <div className="row-container">
        {media.map((item) => (
          <MediaCard key={item.hash} item={item} onClick={() => onSelect(item)} />
        ))}
      </div>
    </div>
  );
}

export default MediaRow;
