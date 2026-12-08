import React from 'react';
import { ExternalLink, MapPin } from 'lucide-react';
import { getGoogleMapsUrl, Studio } from '../types';

interface PangkalpinangMapProps {
  studios: Studio[];
  selectedStudioId?: number | null;
  onSelectStudio?: (studio: Studio) => void;
  pickerMode?: boolean;
  pickedLat?: number;
  pickedLng?: number;
  onPickCoordinates?: (lat: number, lng: number) => void;
}

// Pangkalpinang geographic bounding box
const MIN_LAT = -2.162;
const MAX_LAT = -2.082;
const MIN_LNG = 106.078;
const MAX_LNG = 106.162;

const DISTRICT_ZONES = [
  { name: 'Gabek', lat: -2.098, lng: 106.108 },
  { name: 'Pangkalbalam', lat: -2.104, lng: 106.135 },
  { name: 'Gerunggang', lat: -2.117, lng: 106.096 },
  { name: 'Taman Sari', lat: -2.121, lng: 106.115 },
  { name: 'Rangkui', lat: -2.131, lng: 106.112 },
  { name: 'Girimaya', lat: -2.139, lng: 106.124 },
  { name: 'Bukit Intan', lat: -2.144, lng: 106.139 },
];

function coordsToSvg(lat: number, lng: number): { x: number; y: number } {
  const clampedLng = Math.min(MAX_LNG, Math.max(MIN_LNG, lng));
  const clampedLat = Math.min(MAX_LAT, Math.max(MIN_LAT, lat));
  const x = ((clampedLng - MIN_LNG) / (MAX_LNG - MIN_LNG)) * 640;
  const y = ((MAX_LAT - clampedLat) / (MAX_LAT - MIN_LAT)) * 340;
  return { x, y };
}

function svgToCoords(xRatio: number, yRatio: number): { lat: number; lng: number } {
  const lng = MIN_LNG + xRatio * (MAX_LNG - MIN_LNG);
  const lat = MAX_LAT - yRatio * (MAX_LAT - MIN_LAT);
  return {
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
  };
}

export const PangkalpinangMap: React.FC<PangkalpinangMapProps> = ({
  studios,
  selectedStudioId,
  onSelectStudio,
  pickerMode = false,
  pickedLat,
  pickedLng,
  onPickCoordinates,
}) => {
  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!pickerMode || !onPickCoordinates) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const xRatio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const yRatio = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    const coords = svgToCoords(xRatio, yRatio);
    onPickCoordinates(coords.lat, coords.lng);
  };

  const pickedPos =
    pickerMode && pickedLat !== undefined && pickedLng !== undefined
      ? coordsToSvg(pickedLat, pickedLng)
      : null;
  const selectedStudio = studios.find((studio) => studio.studio_id === selectedStudioId);
  const mapQuery = selectedStudio
    ? `${selectedStudio.latitude},${selectedStudio.longitude}`
    : 'Pangkalpinang, Bangka Belitung, Indonesia';
  const mapZoom = selectedStudio ? 16 : 13;

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
        <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
          <MapPin className="w-4 h-4 text-cyan-400 shrink-0" />
          <span>
            {pickerMode
              ? 'Klik peta Pangkalpinang untuk menentukan lokasi (SRID 4326)'
              : 'Peta Lokasi Studio Pangkalpinang · Google Maps'}
          </span>
        </div>
        <span className="text-xs font-mono tabular-nums text-slate-400">
          {pickerMode && pickedLat !== undefined && pickedLng !== undefined
            ? `${pickedLat.toFixed(4)}, ${pickedLng.toFixed(4)}`
            : `${studios.length} lokasi`}
        </span>
      </div>

      <div className="relative bg-slate-950">
        {pickerMode ? (
          <svg
            viewBox="0 0 640 340"
            onClick={handleSvgClick}
            className="w-full h-auto block select-none cursor-crosshair"
            role="img"
            aria-label="Peta studio 7 kecamatan Pangkalpinang"
          >
          <defs>
            <pattern id="pkpGrid" width="40" height="40" patternUnits="userSpaceOnUse">
              <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#1e293b" strokeWidth="1" />
            </pattern>
            <linearGradient id="coastWater" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#0f172a" stopOpacity="0" />
              <stop offset="100%" stopColor="#083344" stopOpacity="0.65" />
            </linearGradient>
          </defs>

          <rect width="640" height="340" fill="url(#pkpGrid)" />

          {/* Eastern Pangkalpinang coastal sea & Rangkui river geometry */}
          <path
            d="M 520 0 Q 490 90 535 165 T 575 340 L 640 340 L 640 0 Z"
            fill="url(#coastWater)"
          />
          <path
            d="M 140 240 Q 270 190 365 155 T 535 120"
            fill="none"
            stroke="#164e63"
            strokeWidth="3"
            strokeDasharray="6 4"
            opacity="0.7"
          />

          {/* Main arterial road lines */}
          <path
            d="M 190 45 L 255 155 L 245 225 L 430 285"
            fill="none"
            stroke="#334155"
            strokeWidth="1.5"
          />
          <path
            d="M 90 165 L 255 155 L 455 110"
            fill="none"
            stroke="#334155"
            strokeWidth="1.5"
          />

          {/* 7 Pangkalpinang District Labels */}
          {DISTRICT_ZONES.map((z) => {
            const pos = coordsToSvg(z.lat, z.lng);
            return (
              <g key={z.name} transform={`translate(${pos.x}, ${pos.y})`}>
                <circle r="22" fill="#1e293b" fillOpacity="0.45" stroke="#334155" strokeDasharray="3 3" />
                <text
                  y="3"
                  textAnchor="middle"
                  className="fill-slate-400 text-[10px] font-medium pointer-events-none"
                  style={{ fontFamily: 'DM Sans, sans-serif' }}
                >
                  {z.name}
                </text>
              </g>
            );
          })}

          {/* Coordinate Picker Pin */}
          {pickedPos && (
            <g transform={`translate(${pickedPos.x}, ${pickedPos.y})`}>
              <circle r="14" fill="#06b6d4" fillOpacity="0.25" stroke="#06b6d4" strokeWidth="1.5" />
              <circle r="6" fill="#22d3ee" stroke="#0f172a" strokeWidth="2" />
            </g>
          )}
          </svg>
        ) : (
          <>
            <iframe
              key={mapQuery}
              src={`https://maps.google.com/maps?q=${encodeURIComponent(mapQuery)}&z=${mapZoom}&output=embed`}
              title={selectedStudio ? `Peta Google Maps: ${selectedStudio.studio_name}` : 'Peta Google Maps Pangkalpinang'}
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              allowFullScreen
              className="block h-[340px] w-full border-0"
            />
            {studios.length > 0 && (
              <div className="border-t border-slate-800 p-3">
                <p className="mb-2 text-xs text-slate-400">
                  Pilih studio untuk memusatkan peta. Ikon tautan membuka Google Maps.
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {studios.map((studio) => {
                    const isSelected = studio.studio_id === selectedStudioId;
                    return (
                      <div
                        key={studio.studio_id}
                        className={`flex items-center gap-2 rounded-lg border px-3 py-2 ${
                          isSelected ? 'border-cyan-500 bg-cyan-950/40' : 'border-slate-800 bg-slate-900'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectStudio?.(studio)}
                          aria-pressed={isSelected}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left text-xs text-slate-200 hover:text-cyan-300"
                        >
                          <MapPin className={`h-4 w-4 shrink-0 ${isSelected ? 'text-cyan-300' : 'text-slate-400'}`} />
                          <span className="min-w-0">
                            <span className="block truncate font-medium">{studio.studio_name}</span>
                            <span className="block truncate text-slate-400">{studio.district}</span>
                          </span>
                        </button>
                        <a
                          href={getGoogleMapsUrl(studio)}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={`Buka ${studio.studio_name} di Google Maps`}
                          title={`Buka ${studio.studio_name} di Google Maps`}
                          className="rounded-md p-2 text-slate-400 hover:bg-slate-800 hover:text-cyan-300"
                        >
                          <ExternalLink className="h-4 w-4" />
                        </a>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
