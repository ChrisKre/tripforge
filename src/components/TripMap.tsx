'use client';
import { useEffect, useRef } from 'react';
import { useBackend } from '@/lib/backend';
import type { LegResult, StopResult } from '@/lib/engine';

/** Leaflet map of the stops (numbered) and legs (blue dashed = fly, orange = drive). */
export default function TripMap({ stops, legs, onSelect }: { stops: StopResult[]; legs: LegResult[]; onSelect?: (stopIndex: number) => void }) {
  const { mapLand } = useBackend();
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<import('leaflet').Map | null>(null);
  const layer = useRef<import('leaflet').LayerGroup | null>(null);
  const L = useRef<typeof import('leaflet') | null>(null);
  const fitted = useRef('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const leaflet = await import('leaflet');
      if (cancelled || !el.current || map.current) return;
      L.current = leaflet;
      map.current = leaflet.map(el.current, { worldCopyJump: false, zoomControl: true, attributionControl: true }).setView([30, -100], 3);
      if (mapLand) {
        // Offline mode (no tile server reachable): draw land outlines,
        // three copies so routes across the date line stay on land.
        const css = getComputedStyle(document.documentElement);
        const land = css.getPropertyValue('--land').trim() || '#e3e7ec';
        const coast = css.getPropertyValue('--line').trim() || '#c9d0d8';
        for (const shift of [-360, 0, 360]) {
          leaflet.polygon(mapLand.map((ring) => ring.map(([la, lo]) => [la, lo + shift] as [number, number])), {
            color: coast, weight: 0.6, fillColor: land, fillOpacity: 1, interactive: false,
          }).addTo(map.current);
        }
        map.current.attributionControl.addAttribution('Natural Earth');
      } else {
        leaflet.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 18, attribution: '&copy; OpenStreetMap contributors',
        }).addTo(map.current);
      }
      layer.current = leaflet.layerGroup().addTo(map.current);
      draw();
    })();
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function draw() {
    const leaflet = L.current;
    if (!leaflet || !map.current || !layer.current) return;
    layer.current.clearLayers();
    // Unwrap longitudes so a route across the date line (Melbourne → Fiji → USA) stays continuous.
    const pts: Array<[number, number]> = [];
    let prevLon: number | null = null;
    for (const s of stops) {
      let lon = s.stop.lon;
      if (prevLon !== null) while (lon - prevLon > 180) lon -= 360;
      if (prevLon !== null) while (prevLon - lon > 180) lon += 360;
      pts.push([s.stop.lat, lon]);
      prevLon = lon;
    }
    // SVG attributes cannot use CSS variables: resolve the theme colours first.
    const css = getComputedStyle(document.documentElement);
    const flyColor = css.getPropertyValue('--fly').trim() || '#0f6fd6';
    const driveColor = css.getPropertyValue('--drive').trim() || '#c06a12';
    legs.forEach((l, i) => {
      const fly = l.settings.mode === 'fly';
      leaflet.polyline([pts[i], pts[i + 1]], {
        color: fly ? flyColor : driveColor, weight: fly ? 2.5 : 4, dashArray: fly ? '6 8' : undefined, opacity: 0.9,
      }).addTo(layer.current!);
    });
    const seen = new Map<string, number>();
    stops.forEach((s, i) => {
      const key = `${pts[i][0].toFixed(2)},${pts[i][1].toFixed(2)}`;
      if (seen.has(key)) return; // home appears twice
      seen.set(key, i);
      const icon = leaflet.divIcon({ className: '', html: `<div class="stop-marker">${i === 0 ? '⌂' : i}</div>`, iconSize: [24, 24], iconAnchor: [12, 12] });
      leaflet.marker(pts[i], { icon, title: s.stop.name }).on('click', () => onSelect?.(i)).bindTooltip(`${s.stop.name}${s.nights ? ` · ${s.nights} nights` : ''}`).addTo(layer.current!);
    });
    const sig = stops.map((s) => s.stop.id).join();
    if (pts.length && fitted.current !== sig) {
      // Fit the trip without the home stops when there are other stops (otherwise the USA becomes tiny).
      const inner = pts.slice(1, -1);
      map.current.fitBounds(leaflet.latLngBounds(inner.length >= 2 ? inner : pts), { padding: [24, 24] });
      fitted.current = sig;
    }
  }

  useEffect(draw);

  return <div ref={el} className="h-[240px] w-full overflow-hidden rounded-2xl border border-line lg:h-[360px]" />;
}
