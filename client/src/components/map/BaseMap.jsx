// A Leaflet map with the configured tile server and its attribution. If the tiles cannot be
// loaded (offline, blocked, provider down), the map says so instead of showing a grey box;
// every page that uses a map also offers the same information without it.
import { Component, useState } from 'react';
import { MapContainer, TileLayer } from 'react-leaflet';
import { DEFAULT_CENTER, DEFAULT_ZOOM, MAX_ZOOM, TILE_ATTRIBUTION, TILE_URL } from '../../utils/geo.js';

// Catches errors thrown while rendering the map itself.
class MapErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <div role="alert" className={`flex items-center justify-center border border-line bg-surface p-4 text-center text-sm text-sage ${this.props.className}`}>
          The map could not be displayed. {this.props.fallbackText}
        </div>
      );
    }
    return this.props.children;
  }
}

export default function BaseMap({
  center = DEFAULT_CENTER, zoom = DEFAULT_ZOOM, label, className = 'h-80', fallbackText = '', mapRef, children,
}) {
  const [tiles, setTiles] = useState({ loaded: 0, failed: 0 });
  const tilesDown = tiles.failed >= 3 && tiles.loaded === 0;

  return (
    <MapErrorBoundary className={className} fallbackText={fallbackText}>
      <div className={`relative isolate border border-line ${className}`}>
        <MapContainer
          ref={mapRef}
          center={[center.latitude, center.longitude]}
          zoom={zoom}
          maxZoom={MAX_ZOOM}
          scrollWheelZoom={false}
          className="h-full w-full"
          aria-label={label}
        >
          <TileLayer
            url={TILE_URL}
            attribution={TILE_ATTRIBUTION}
            maxZoom={MAX_ZOOM}
            eventHandlers={{
              tileload: () => setTiles((t) => ({ ...t, loaded: t.loaded + 1 })),
              tileerror: () => setTiles((t) => ({ ...t, failed: t.failed + 1 })),
            }}
          />
          {children}
        </MapContainer>
        {tilesDown && (
          <p role="alert" className="absolute inset-x-2 top-2 z-[1000] border-l-4 border-warn bg-warn-bg px-3 py-2 text-sm text-warn">
            Map tiles could not be loaded, so the background map is missing. {fallbackText}
          </p>
        )}
      </div>
    </MapErrorBoundary>
  );
}
