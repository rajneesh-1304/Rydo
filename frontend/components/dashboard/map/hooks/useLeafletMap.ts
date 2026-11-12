import { useEffect, useRef, useState, useCallback } from "react";
import type * as Leaflet from "leaflet";
import { Coordinates, LiveDriverCoords, NearbyCab } from "../types";
import { loadLeaflet } from "../services/leafletLoader";
import { createCarIcon, createPinIcon } from "../services/markerIcons";

interface UseLeafletMapOptions {
  initialCenter: Coordinates;
  zoom: number;
  interactivePins?: boolean;
  nearbyCabs?: NearbyCab[];
  liveDriverCoords?: LiveDriverCoords | null;
  onMapClick?: (coords: Coordinates) => void;
  onPickupDragEnd?: (coords: Coordinates) => void;
  onDropoffDragEnd?: (coords: Coordinates) => void;
}

const buildLiveDriverHtml = (heading: number = 0) => `
  <div style="background-color:#2563eb; color:#ffffff; width:36px; height:36px; border-radius:50%; display:flex; align-items:center; justify-content:center; box-shadow:0 0 0 6px rgba(37,99,235,0.22), 0 4px 12px rgba(0,0,0,0.35); border:2.5px solid #ffffff; transform:rotate(${heading}deg); transition:transform 0.45s linear;">
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
      <path d="M18.92 6.01C18.72 5.42 18.16 5 17.5 5h-11c-.66 0-1.21.42-1.42 1.01L3 12v8c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1h12v1c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-8l-2.08-5.99zM6.85 7h10.29l1.04 3H5.81l1.04-3zM19 17H5v-4.66l.12-.34h13.77l.11.34V17z"/>
      <circle cx="7.5" cy="14.5" r="1.5"/>
      <circle cx="16.5" cy="14.5" r="1.5"/>
    </svg>
  </div>
`;

export const useLeafletMap = ({
  initialCenter,
  zoom,
  interactivePins = true,
  nearbyCabs = [],
  liveDriverCoords,
  onMapClick,
  onPickupDragEnd,
  onDropoffDragEnd,
}: UseLeafletMapOptions) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<Leaflet.Map | null>(null);
  const pickupMarkerRef = useRef<Leaflet.Marker | null>(null);
  const dropoffMarkerRef = useRef<Leaflet.Marker | null>(null);
  const driverLiveMarkerRef = useRef<Leaflet.Marker | null>(null);
  const routePolylineRef = useRef<Leaflet.Polyline | null>(null);
  const approachPolylineRef = useRef<Leaflet.Polyline | null>(null);
  const cabsLayerRef = useRef<Leaflet.LayerGroup | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const lastDriverLatLngRef = useRef<Coordinates | null>(null);
  const lastRouteKeyRef = useRef<string>("");

  const initialCenterRef = useRef(initialCenter);
  const zoomRef = useRef(zoom);
  const nearbyCabsRef = useRef(nearbyCabs);
  const onMapClickRef = useRef(onMapClick);
  const onPickupDragEndRef = useRef(onPickupDragEnd);
  const onDropoffDragEndRef = useRef(onDropoffDragEnd);
  const interactivePinsRef = useRef(interactivePins);

  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    onMapClickRef.current = onMapClick;
    onPickupDragEndRef.current = onPickupDragEnd;
    onDropoffDragEndRef.current = onDropoffDragEnd;
    interactivePinsRef.current = interactivePins;
    nearbyCabsRef.current = nearbyCabs;
  }, [onMapClick, onPickupDragEnd, onDropoffDragEnd, interactivePins, nearbyCabs]);

  useEffect(() => {
    let isMounted = true;
    let resizeTimer: ReturnType<typeof setTimeout> | null = null;

    const init = async () => {
      try {
        const L = await loadLeaflet();
        if (!isMounted || !containerRef.current) return;

        if (mapRef.current) {
          mapRef.current.remove();
          mapRef.current = null;
        }

        const startCenter = initialCenterRef.current;
        const map = L.map(containerRef.current, {
          center: [startCenter.lat, startCenter.lng],
          zoom: zoomRef.current,
          zoomControl: false,
        });
        mapRef.current = map;

        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
          maxZoom: 19,
        }).addTo(map);

        if (interactivePinsRef.current) {
          const pickupIcon = createPinIcon(L, "#10b981", "Pickup");
          const pickupMarker = L.marker([startCenter.lat, startCenter.lng], {
            icon: pickupIcon,
            draggable: true,
          }).addTo(map);
          pickupMarkerRef.current = pickupMarker;

          pickupMarker.on("dragend", () => {
            if (!interactivePinsRef.current) return;
            const pos = pickupMarker.getLatLng();
            onPickupDragEndRef.current?.({ lat: pos.lat, lng: pos.lng });
          });
        }

        const cabsLayer = L.layerGroup().addTo(map);
        cabsLayerRef.current = cabsLayer;

        const carIcon = createCarIcon(L);
        nearbyCabsRef.current.forEach((cab) => {
          L.marker([cab.lat, cab.lng], { icon: carIcon })
            .bindTooltip(`${cab.type} • ${cab.eta}`, {
              direction: "top",
              offset: [0, -10],
            })
            .addTo(cabsLayer);
        });

        map.on("click", (e: Leaflet.LeafletMouseEvent) => {
          if (!interactivePinsRef.current) return;
          onMapClickRef.current?.({ lat: e.latlng.lat, lng: e.latlng.lng });
        });

        resizeTimer = setTimeout(() => {
          if (mapRef.current) {
            mapRef.current.invalidateSize();
          }
        }, 150);

        setIsLoading(false);
      } catch {
        setIsLoading(false);
      }
    };

    init();

    return () => {
      isMounted = false;
      if (resizeTimer) clearTimeout(resizeTimer);
      if (animFrameRef.current !== null) {
        cancelAnimationFrame(animFrameRef.current);
      }
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const updateCabs = async () => {
      if (!mapRef.current || !cabsLayerRef.current) return;
      const layerGroup = cabsLayerRef.current;
      const L = await loadLeaflet();
      layerGroup.clearLayers();

      const carIcon = createCarIcon(L);
      nearbyCabs.forEach((cab) => {
        L.marker([cab.lat, cab.lng], { icon: carIcon })
          .bindTooltip(`${cab.type} • ${cab.eta}`, {
            direction: "top",
            offset: [0, -10],
          })
          .addTo(layerGroup);
      });
    };

    updateCabs();
  }, [nearbyCabs]);

  useEffect(() => {
    if (!mapRef.current) return;

    let cancelled = false;

    const updateDriverLiveMarker = async () => {
      const L = await loadLeaflet();
      if (cancelled || !mapRef.current) return;

      if (!liveDriverCoords) {
        if (animFrameRef.current !== null) {
          cancelAnimationFrame(animFrameRef.current);
          animFrameRef.current = null;
        }
        if (driverLiveMarkerRef.current) {
          mapRef.current.removeLayer(driverLiveMarkerRef.current);
          driverLiveMarkerRef.current = null;
        }
        lastDriverLatLngRef.current = null;
        return;
      }

      const heading = liveDriverCoords.heading ?? 0;
      const label = liveDriverCoords.label || "Captain • Live GPS";

      if (!driverLiveMarkerRef.current) {
        const driverIcon = L.divIcon({
          className: "custom-live-driver-marker",
          html: buildLiveDriverHtml(heading),
          iconSize: [36, 36],
          iconAnchor: [18, 18],
        });

        const marker = L.marker([liveDriverCoords.lat, liveDriverCoords.lng], {
          icon: driverIcon,
          zIndexOffset: 1000,
        })
          .bindTooltip(label, {
            direction: "top",
            offset: [0, -14],
          })
          .addTo(mapRef.current);

        driverLiveMarkerRef.current = marker;
        lastDriverLatLngRef.current = {
          lat: liveDriverCoords.lat,
          lng: liveDriverCoords.lng,
        };
      } else {
        const marker = driverLiveMarkerRef.current;
        const iconEl = marker.getElement();
        const inner = iconEl?.firstElementChild as HTMLElement | null;
        if (inner) {
          inner.style.transform = `rotate(${heading}deg)`;
        }
        marker.setTooltipContent(label);

        const startLatLng = lastDriverLatLngRef.current || {
          lat: liveDriverCoords.lat,
          lng: liveDriverCoords.lng,
        };
        const targetLat = liveDriverCoords.lat;
        const targetLng = liveDriverCoords.lng;

        const distSq =
          (targetLat - startLatLng.lat) ** 2 +
          (targetLng - startLatLng.lng) ** 2;

        if (animFrameRef.current !== null) {
          cancelAnimationFrame(animFrameRef.current);
          animFrameRef.current = null;
        }

        if (distSq < 1e-12 || distSq > 0.01) {
          marker.setLatLng([targetLat, targetLng]);
          lastDriverLatLngRef.current = { lat: targetLat, lng: targetLng };
          return;
        }

        const durationMs = 900;
        const startTime = performance.now();

        const animateFrame = (now: number) => {
          if (cancelled || !driverLiveMarkerRef.current) return;
          const progress = Math.min((now - startTime) / durationMs, 1);
          const lat =
            startLatLng.lat + (targetLat - startLatLng.lat) * progress;
          const lng =
            startLatLng.lng + (targetLng - startLatLng.lng) * progress;

          driverLiveMarkerRef.current.setLatLng([lat, lng]);
          lastDriverLatLngRef.current = { lat, lng };

          if (progress < 1) {
            animFrameRef.current = requestAnimationFrame(animateFrame);
          } else {
            animFrameRef.current = null;
          }
        };

        animFrameRef.current = requestAnimationFrame(animateFrame);
      }
    };

    updateDriverLiveMarker();

    return () => {
      cancelled = true;
    };
  }, [liveDriverCoords]);

  useEffect(() => {
    if (pickupMarkerRef.current?.dragging) {
      if (interactivePins) {
        pickupMarkerRef.current.dragging.enable();
      } else {
        pickupMarkerRef.current.dragging.disable();
      }
    }
    if (dropoffMarkerRef.current?.dragging) {
      if (interactivePins) {
        dropoffMarkerRef.current.dragging.enable();
      } else {
        dropoffMarkerRef.current.dragging.disable();
      }
    }
  }, [interactivePins]);

  const setDropoffMarker = useCallback(async (coords: Coordinates) => {
    if (!mapRef.current) return;
    const L = await loadLeaflet();

    if (!dropoffMarkerRef.current) {
      const dropoffIcon = createPinIcon(L, "#ef4444", "Drop-off");
      const dropMarker = L.marker([coords.lat, coords.lng], {
        icon: dropoffIcon,
        draggable: interactivePinsRef.current,
      }).addTo(mapRef.current);

      dropMarker.on("dragend", () => {
        if (!interactivePinsRef.current) return;
        const pos = dropMarker.getLatLng();
        onDropoffDragEndRef.current?.({ lat: pos.lat, lng: pos.lng });
      });

      dropoffMarkerRef.current = dropMarker;
    } else {
      dropoffMarkerRef.current.setLatLng([coords.lat, coords.lng]);
    }
  }, []);

  const setPickupMarker = useCallback(async (coords: Coordinates) => {
    if (!mapRef.current) return;
    if (!pickupMarkerRef.current) {
      const L = await loadLeaflet();
      const pickupIcon = createPinIcon(L, "#10b981", "Pickup");
      const pickupMarker = L.marker([coords.lat, coords.lng], {
        icon: pickupIcon,
        draggable: interactivePinsRef.current,
      }).addTo(mapRef.current);

      pickupMarker.on("dragend", () => {
        if (!interactivePinsRef.current) return;
        const pos = pickupMarker.getLatLng();
        onPickupDragEndRef.current?.({ lat: pos.lat, lng: pos.lng });
      });

      pickupMarkerRef.current = pickupMarker;
    } else {
      pickupMarkerRef.current.setLatLng([coords.lat, coords.lng]);
    }
  }, []);

  const clearPickupMarker = useCallback(() => {
    if (pickupMarkerRef.current && mapRef.current) {
      mapRef.current.removeLayer(pickupMarkerRef.current);
      pickupMarkerRef.current = null;
    }
  }, []);

  const drawRoutePolyline = useCallback(
    async (coordinates: [number, number][]) => {
      if (!mapRef.current || coordinates.length === 0) return;
      const L = await loadLeaflet();

      if (routePolylineRef.current) {
        mapRef.current.removeLayer(routePolylineRef.current);
      }

      const polyline = L.polyline(coordinates, {
        color: "#2563eb",
        weight: 5,
        opacity: 0.85,
        lineJoin: "round",
      }).addTo(mapRef.current);

      routePolylineRef.current = polyline;
      const first = coordinates[0];
      const last = coordinates[coordinates.length - 1];
      const key = `${first[0].toFixed(4)},${first[1].toFixed(4)}->${last[0].toFixed(4)},${last[1].toFixed(4)}`;

      if (lastRouteKeyRef.current !== key) {
        lastRouteKeyRef.current = key;
        mapRef.current.fitBounds(polyline.getBounds(), { padding: [50, 50] });
      }
    },
    []
  );

  const drawApproachPolyline = useCallback(
    async (coordinates: [number, number][] | null) => {
      if (!mapRef.current) return;
      const L = await loadLeaflet();

      if (approachPolylineRef.current) {
        mapRef.current.removeLayer(approachPolylineRef.current);
        approachPolylineRef.current = null;
      }

      if (!coordinates || coordinates.length === 0) return;

      const polyline = L.polyline(coordinates, {
        color: "#10b981",
        weight: 5,
        opacity: 0.9,
        dashArray: "8, 8",
        lineJoin: "round",
      }).addTo(mapRef.current);

      approachPolylineRef.current = polyline;
    },
    []
  );

  const clearRouteFromMap = useCallback(() => {
    lastRouteKeyRef.current = "";
    if (dropoffMarkerRef.current && mapRef.current) {
      mapRef.current.removeLayer(dropoffMarkerRef.current);
      dropoffMarkerRef.current = null;
    }
    if (routePolylineRef.current && mapRef.current) {
      mapRef.current.removeLayer(routePolylineRef.current);
      routePolylineRef.current = null;
    }
    if (approachPolylineRef.current && mapRef.current) {
      mapRef.current.removeLayer(approachPolylineRef.current);
      approachPolylineRef.current = null;
    }
  }, []);

  const recenterMap = useCallback((coords: Coordinates) => {
    if (mapRef.current) {
      mapRef.current.setView([coords.lat, coords.lng], 15);
      mapRef.current.invalidateSize();
    }
  }, []);

  const zoomIn = useCallback(() => {
    if (mapRef.current) mapRef.current.zoomIn();
  }, []);

  const zoomOut = useCallback(() => {
    if (mapRef.current) mapRef.current.zoomOut();
  }, []);

  return {
    containerRef,
    isLoading,
    setPickupMarker,
    clearPickupMarker,
    setDropoffMarker,
    drawRoutePolyline,
    drawApproachPolyline,
    clearRouteFromMap,
    recenterMap,
    zoomIn,
    zoomOut,
  };
};
