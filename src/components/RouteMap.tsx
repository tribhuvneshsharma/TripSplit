'use client';

import { useEffect, useRef } from 'react';
import type { RouteStop } from '@/lib/tripsplit/types';
import { TRAVEL_MODE_META } from './TravelModeIcon';

interface RouteMapProps {
  stops: RouteStop[];
  selectedStopId?: string | null;
  onSelectStop?: (stopId: string) => void;
}

export function RouteMap({ stops, selectedStopId, onSelectStop }: RouteMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<import('leaflet').Map | null>(null);
  const layerGroupRef = useRef<import('leaflet').LayerGroup | null>(null);
  const boundsRef = useRef<[number, number][]>([]);

  const mappedStops = stops.filter(
    (s) => typeof s.lat === 'number' && typeof s.lng === 'number' && Number.isFinite(s.lat) && Number.isFinite(s.lng)
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      const map = mapRef.current;
      if (!rect || rect.width === 0 || rect.height === 0 || !map) return;
      map.invalidateSize({ animate: false });
      const b = boundsRef.current;
      if (b.length === 1) {
        map.setView(b[0], 10, { animate: false });
      } else if (b.length > 1) {
        map.fitBounds(b, { padding: [44, 44], maxZoom: 11, animate: false });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let active = true;
    if (!containerRef.current || mappedStops.length === 0) return;

    (async () => {
      const L = (await import('leaflet')).default;
      if (!active || !containerRef.current) return;

      if (!mapRef.current) {
        const map = L.map(containerRef.current, {
          scrollWheelZoom: false,
          attributionControl: true,
        });
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; OpenStreetMap contributors',
          maxZoom: 18,
        }).addTo(map);
        mapRef.current = map;
        layerGroupRef.current = L.layerGroup().addTo(map);
      }

      const map = mapRef.current;
      const group = layerGroupRef.current!;
      group.clearLayers();

      const bounds: [number, number][] = [];

      // Draw each leg polyline with its travel-mode color & dash style
      for (let i = 0; i < mappedStops.length - 1; i++) {
        const a = mappedStops[i];
        const b = mappedStops[i + 1];
        const mode = a.mode_to_next || 'car';
        const meta = TRAVEL_MODE_META[mode];
        L.polyline(
          [
            [a.lat!, a.lng!],
            [b.lat!, b.lng!],
          ],
          {
            color: meta.color,
            weight: 4,
            opacity: 0.88,
            dashArray: meta.dashArray,
          }
        )
          .bindTooltip(`${a.name} → ${b.name} (${meta.label})`, { sticky: true })
          .addTo(group);
      }

      // Draw numbered markers
      mappedStops.forEach((stop) => {
        const latlng: [number, number] = [stop.lat!, stop.lng!];
        bounds.push(latlng);
        const isSelected = stop.id === selectedStopId;
        const bg =
          stop.stop_kind === 'origin'
            ? '#059669'
            : stop.stop_kind === 'destination'
              ? '#e11d48'
              : '#0f766e';

        const icon = L.divIcon({
          className: 'tripsplit-map-pin',
          html: `<div style="display:flex;align-items:center;justify-content:center;width:${isSelected ? 34 : 28}px;height:${isSelected ? 34 : 28}px;border-radius:9999px;background:${bg};color:#fff;font-weight:700;font-size:12px;border:2.5px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,0.3);transform:translate(-50%,-50%);">${stop.order_index + 1}</div>`,
          iconSize: [0, 0],
        });

        const marker = L.marker(latlng, { icon }).addTo(group);
        marker.bindPopup(
          `<div style="font-family:system-ui,sans-serif;min-width:140px;">
            <strong style="font-size:13px;">#${stop.order_index + 1} ${stop.name.replace(/</g, '&lt;')}</strong>
            <div style="font-size:11px;color:#555;margin-top:2px;">${stop.stop_kind.toUpperCase()}</div>
            ${stop.notes ? `<div style="font-size:11px;margin-top:4px;">${stop.notes.replace(/</g, '&lt;')}</div>` : ''}
          </div>`
        );
        marker.on('click', () => onSelectStop?.(stop.id));
      });

      boundsRef.current = bounds;
      if (bounds.length === 1) {
        map.setView(bounds[0], 10);
      } else if (bounds.length > 1) {
        map.fitBounds(bounds, { padding: [44, 44], maxZoom: 11 });
      }
    })();

    return () => {
      active = false;
    };
  }, [mappedStops, selectedStopId, onSelectStop]);

  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        layerGroupRef.current = null;
      }
    };
  }, []);

  if (mappedStops.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-muted)] p-8 text-center">
        <p className="text-sm font-medium text-[var(--fg)]">No map coordinates yet</p>
        <p className="text-xs text-[var(--fg-muted)] mt-1">
          Add recognized city names to visualize your multi-stop route on the interactive map.
        </p>
      </div>
    );
  }

  return (
    <div className="relative rounded-2xl overflow-hidden border border-[var(--border)] bg-[var(--surface-muted)] shadow-sm">
      <div ref={containerRef} className="w-full h-[280px] sm:h-[340px] z-0" />
      <div className="px-3.5 py-2 border-t border-[var(--border)] bg-[var(--surface)] flex flex-wrap items-center gap-3 text-[11px] text-[var(--fg-muted)]">
        <span className="font-semibold text-[var(--fg)]">Map Legend:</span>
        {Object.entries(TRAVEL_MODE_META).map(([k, v]) => (
          <span key={k} className="inline-flex items-center gap-1.5">
            <span
              className="inline-block w-4 h-0.5 rounded-full"
              style={{
                backgroundColor: v.color,
                borderTop: v.dashArray ? `2px dashed ${v.color}` : undefined,
              }}
            />
            {v.shortLabel}
          </span>
        ))}
      </div>
    </div>
  );
}
