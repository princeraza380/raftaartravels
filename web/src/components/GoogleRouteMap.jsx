import React, { useState, useEffect, useMemo } from 'react';
import {
  Navigation,
  MapPin,
  LocateFixed,
  ExternalLink,
  Clock,
  Route as RouteIcon,
  Loader2,
  Map as MapIcon,
} from 'lucide-react';
import { tripsApi } from '../api';

function getPositionPromise(options) {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, options);
  });
}

function haversineKm(a, b) {
  if (!a || !b) return null;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return Number((2 * R * Math.asin(Math.sqrt(h))).toFixed(1));
}

/**
 * Multi-tier GPS & network locator:
 * 1. Browser/Android WebView high-accuracy GPS
 * 2. Low-accuracy / cached network positioning (prevents desktop/indoor timeouts)
 * 3. Server /api/trips/geocode/?auto=1 fallback when non-HTTPS blocks navigator.geolocation
 */
export async function fetchCurrentGpsLocation() {
  if (typeof navigator !== 'undefined' && navigator.geolocation) {
    for (const opts of [
      { enableHighAccuracy: true, timeout: 5500, maximumAge: 60000 },
      { enableHighAccuracy: false, timeout: 6000, maximumAge: 300000 },
    ]) {
      try {
        const pos = await getPositionPromise(opts);
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        const geo = await tripsApi.geocode(lat, lng);
        return {
          lat,
          lng,
          city: geo?.city || '',
          address: geo?.address || `${lat}, ${lng}`,
          accuracyMeters: Math.round(pos.coords.accuracy || 0),
          source: 'gps',
        };
      } catch {
        // Retry with lower-accuracy or fall back to server network geolocation
      }
    }
  }

  const autoGeo = await tripsApi.autoLocate();
  return {
    lat: Number(autoGeo.lat),
    lng: Number(autoGeo.lng),
    city: autoGeo.city || '',
    address: autoGeo.address || `${autoGeo.lat}, ${autoGeo.lng}`,
    accuracyMeters: 0,
    source: autoGeo.source || 'network',
  };
}

/**
 * Interactive Route Map & Location Component
 * Renders OpenStreetMap live embed (works without API keys on Web & APK) and Google Maps view,
 * resolves Origin & Destination coordinates via /api/trips/geocode/?q=...,
 * and supports one-tap GPS lock + turn-by-turn Google Maps launch.
 */
export default function GoogleRouteMap({
  origin,
  destination,
  waypoints = [],
  distanceKm,
  durationText,
  travelMode = 'driving',
  height = 280,
  dark = false,
  onGpsLocated,
  title = 'Live Route Map & GPS Location',
}) {
  const [locating, setLocating] = useState(false);
  const [gpsStatus, setGpsStatus] = useState(null);
  const [gpsCoords, setGpsCoords] = useState(null);
  const [originCoords, setOriginCoords] = useState(null);
  const [destCoords, setDestCoords] = useState(null);
  const [mapProvider, setMapProvider] = useState(() => (destination && destination.trim() ? 'google' : 'osm'));
  const [manualOverride, setManualOverride] = useState(false);

  const mapsApiKey = (import.meta?.env?.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  const cleanOrigin = (origin || '').trim() || (gpsCoords ? `${gpsCoords.lat},${gpsCoords.lng}` : 'New Delhi, India');
  const cleanDest = (destination || '').trim();

  // Automatically display Google Maps route directions whenever both pickup and destination are selected
  useEffect(() => {
    if (!manualOverride) {
      setMapProvider(cleanOrigin && cleanDest ? 'google' : 'osm');
    }
  }, [cleanOrigin, cleanDest, manualOverride]);

  // Forward-geocode Origin so markers and map viewport center accurately
  useEffect(() => {
    if (!origin || !origin.trim()) {
      if (gpsCoords) setOriginCoords(gpsCoords);
      return undefined;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await tripsApi.forwardGeocode(origin.trim());
        if (!cancelled && res?.lat && res?.lng) {
          setOriginCoords({ lat: Number(res.lat), lng: Number(res.lng) });
        }
      } catch {
        // Keep previous coordinates if request fails
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [origin, gpsCoords]);

  // Forward-geocode Destination
  useEffect(() => {
    if (!cleanDest) {
      setDestCoords(null);
      return undefined;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await tripsApi.forwardGeocode(cleanDest);
        if (!cancelled && res?.lat && res?.lng) {
          setDestCoords({ lat: Number(res.lat), lng: Number(res.lng) });
        }
      } catch {
        // Ignore transient failure
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [cleanDest]);

  const effectiveOriginCoords = gpsCoords || originCoords || { lat: 28.6139, lng: 77.209 };

  const computedDistanceKm = useMemo(() => {
    if (distanceKm != null) return distanceKm;
    if (effectiveOriginCoords && destCoords) {
      return haversineKm(effectiveOriginCoords, destCoords);
    }
    return null;
  }, [distanceKm, effectiveOriginCoords, destCoords]);

  const osmEmbedUrl = useMemo(() => {
    const p1 = effectiveOriginCoords;
    const p2 = destCoords;
    if (p1 && p2) {
      const minLat = Math.min(p1.lat, p2.lat);
      const maxLat = Math.max(p1.lat, p2.lat);
      const minLng = Math.min(p1.lng, p2.lng);
      const maxLng = Math.max(p1.lng, p2.lng);
      const padLat = Math.max(0.03, (maxLat - minLat) * 0.25);
      const padLng = Math.max(0.03, (maxLng - minLng) * 0.25);
      const bbox = `${(minLng - padLng).toFixed(5)},${(minLat - padLat).toFixed(5)},${(maxLng + padLng).toFixed(5)},${(maxLat + padLat).toFixed(5)}`;
      const markerPoint = gpsCoords ? p1 : p2;
      return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${markerPoint.lat},${markerPoint.lng}`;
    }
    const pad = 0.04;
    const bbox = `${(p1.lng - pad).toFixed(5)},${(p1.lat - pad).toFixed(5)},${(p1.lng + pad).toFixed(5)},${(p1.lat + pad).toFixed(5)}`;
    return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${p1.lat},${p1.lng}`;
  }, [effectiveOriginCoords, destCoords, gpsCoords]);

  const googleEmbedUrl = useMemo(() => {
    const oStr = gpsCoords ? `${gpsCoords.lat},${gpsCoords.lng}` : cleanOrigin || (originCoords ? `${originCoords.lat},${originCoords.lng}` : 'New Delhi, India');
    const dStr = cleanDest || (destCoords ? `${destCoords.lat},${destCoords.lng}` : '');
    const dirFlag = travelMode === 'walking' ? 'w' : travelMode === 'transit' ? 'r' : 'd';
    if (mapsApiKey && dStr) {
      return `https://www.google.com/maps/embed/v1/directions?key=${encodeURIComponent(mapsApiKey)}&origin=${encodeURIComponent(oStr)}&destination=${encodeURIComponent(dStr)}&mode=${encodeURIComponent(travelMode)}`;
    }
    if (dStr) {
      const via = waypoints.length > 0 ? `+to:${waypoints.slice(0, 3).map((w) => encodeURIComponent(w)).join('+to:')}` : '';
      return `https://maps.google.com/maps?f=d&source=s_d&saddr=${encodeURIComponent(oStr)}&daddr=${encodeURIComponent(dStr)}${via}&dirflg=${dirFlag}&hl=en&t=m&output=embed`;
    }
    return `https://maps.google.com/maps?q=${effectiveOriginCoords.lat},${effectiveOriginCoords.lng}&z=14&hl=en&output=embed`;
  }, [mapsApiKey, gpsCoords, originCoords, destCoords, cleanOrigin, cleanDest, travelMode, waypoints, effectiveOriginCoords]);

  const externalDirectionsUrl = cleanDest
    ? `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(
        gpsCoords ? `${gpsCoords.lat},${gpsCoords.lng}` : cleanOrigin
      )}&destination=${encodeURIComponent(cleanDest)}&travelmode=${encodeURIComponent(travelMode)}${
        waypoints.length ? `&waypoints=${encodeURIComponent(waypoints.slice(0, 5).join('|'))}` : ''
      }`
    : `https://www.google.com/maps/search/?api=1&query=${effectiveOriginCoords.lat},${effectiveOriginCoords.lng}`;

  const handleUseGps = async () => {
    setLocating(true);
    setGpsStatus(null);
    try {
      const loc = await fetchCurrentGpsLocation();
      const coords = { lat: loc.lat, lng: loc.lng };
      setGpsCoords(coords);
      setOriginCoords(coords);
      setGpsStatus(`Location detected: ${loc.address}`);
      if (onGpsLocated) onGpsLocated(loc);
    } catch (err) {
      setGpsStatus(err?.message || 'Unable to access GPS. Please enter city or check location access.');
    } finally {
      setLocating(false);
    }
  };

  return (
    <div
      className={`rounded-xl border overflow-hidden ${
        dark ? 'bg-[#111622] border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-900 shadow-sm'
      }`}
    >
      <div
        className={`px-3.5 py-2.5 border-b flex flex-wrap items-center justify-between gap-2 ${
          dark ? 'border-slate-800 bg-[#0d111a]' : 'border-slate-100 bg-slate-50'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-[#0f766e]/15 text-[#0f766e] flex items-center justify-center shrink-0">
            <Navigation size={14} />
          </div>
          <div className="min-w-0">
            <p className={`text-xs font-bold truncate ${dark ? 'text-white' : 'text-slate-900'}`}>{title}</p>
            <p className={`text-[11px] truncate ${dark ? 'text-slate-400' : 'text-slate-500'}`}>
              {cleanDest ? `${cleanOrigin} → ${cleanDest}` : cleanOrigin}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {computedDistanceKm != null && (
            <span
              className={`text-[11px] font-semibold px-2 py-1 rounded-md inline-flex items-center gap-1 ${
                dark ? 'bg-slate-800 text-slate-200' : 'bg-white border border-slate-200 text-slate-700'
              }`}
            >
              <RouteIcon size={11} /> {computedDistanceKm} km
            </span>
          )}
          {durationText && (
            <span
              className={`text-[11px] font-semibold px-2 py-1 rounded-md inline-flex items-center gap-1 ${
                dark ? 'bg-slate-800 text-emerald-300' : 'bg-emerald-50 border border-emerald-200 text-emerald-700'
              }`}
            >
              <Clock size={11} /> {durationText}
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              setManualOverride(true);
              setMapProvider((p) => (p === 'osm' ? 'google' : 'osm'));
            }}
            className={`text-[11px] font-semibold px-2.5 py-1 rounded-md inline-flex items-center gap-1 border cursor-pointer ${
              dark
                ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
            }`}
            title="Switch map view"
          >
            <MapIcon size={11} />
            {mapProvider === 'osm' ? 'Route Map' : 'Area Map'}
          </button>
          <button
            type="button"
            onClick={handleUseGps}
            disabled={locating}
            className="text-[11px] font-bold px-2.5 py-1 rounded-md bg-[#0f766e] hover:bg-[#0d645d] text-white inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
          >
            {locating ? <Loader2 size={11} className="animate-spin" /> : <LocateFixed size={11} />}
            {locating ? 'Locating...' : 'Fetch GPS'}
          </button>
          <a
            href={externalDirectionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`text-[11px] font-semibold px-2.5 py-1 rounded-md inline-flex items-center gap-1 border ${
              dark
                ? 'border-slate-700 bg-slate-800/80 text-slate-200 hover:bg-slate-700'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            Directions <ExternalLink size={11} />
          </a>
        </div>
      </div>

      {gpsStatus && (
        <div
          className={`px-3.5 py-1.5 text-[11px] border-b flex items-center gap-1.5 ${
            dark
              ? 'bg-emerald-950/40 border-slate-800 text-emerald-300'
              : 'bg-emerald-50 border-emerald-100 text-emerald-800'
          }`}
        >
          <MapPin size={12} className="shrink-0" />
          <span className="truncate">{gpsStatus}</span>
        </div>
      )}

      {/* Live Pickup -> Destination Direction Strip */}
      <div
        className={`px-3.5 py-2 text-[11.5px] border-b flex flex-wrap items-center justify-between gap-2 ${
          dark ? 'border-slate-800 bg-[#0b0e16] text-slate-300' : 'border-slate-100 bg-slate-50/70 text-slate-600'
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0 truncate">
          <span className="inline-block w-2 h-2 rounded-full bg-[#4cc38a] shrink-0" />
          <span className="truncate font-medium">{cleanOrigin}</span>
          {cleanDest && (
            <>
              <span className="text-[#2dd4bf] font-bold">→</span>
              <span className="inline-block w-2 h-2 rounded-full bg-[#e5484d] shrink-0" />
              <span className="truncate font-medium">{cleanDest}</span>
            </>
          )}
        </div>
        {cleanDest && (
          <span className="text-[11px] text-[#2dd4bf] font-medium shrink-0">
            Directions ready
          </span>
        )}
      </div>

      <div className="relative w-full bg-[#e5e9f0]" style={{ height }}>
        <iframe
          key={`${mapProvider}-${mapProvider === 'osm' ? osmEmbedUrl : googleEmbedUrl}`}
          title={`Live Route Map ${cleanOrigin} to ${cleanDest}`}
          src={mapProvider === 'osm' ? osmEmbedUrl : googleEmbedUrl}
          width="100%"
          height={height}
          style={{ border: 0 }}
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
          allowFullScreen
        />
      </div>

      {waypoints.length > 0 && (
        <div
          className={`px-3.5 py-2 border-t flex items-center gap-2 overflow-x-auto text-[11px] ${
            dark ? 'border-slate-800 bg-[#0d111a] text-slate-400' : 'border-slate-100 bg-slate-50 text-slate-600'
          }`}
        >
          <span className="font-bold shrink-0">Stops via:</span>
          {waypoints.map((w, idx) => (
            <span
              key={`${w}-${idx}`}
              className={`px-2 py-0.5 rounded shrink-0 ${
                dark ? 'bg-slate-800 text-slate-200' : 'bg-white border border-slate-200 text-slate-700'
              }`}
            >
              {w}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
