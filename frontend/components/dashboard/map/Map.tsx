"use client";

import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { Box } from "@mui/material";

import "leaflet/dist/leaflet.css";

import { Coordinates, LiveDriverCoords, MapProps, RouteInfo } from "./types";
import { useLeafletMap } from "./hooks/useLeafletMap";
import { getOSRMRoute } from "./services/osrmService";
import {
  searchLocation,
  reverseGeocodeLocation,
} from "./services/geocodingService";
import { MapControls } from "./components/MapControls/MapControls";
import { SearchOverlay } from "./components/SearchOverlay/SearchOverlay";
import { MapLoading } from "./components/MapLoading/MapLoading";
import { useAppSelector } from "@/store/hooks";

import styles from "./Map.module.scss";

const DEFAULT_CENTER: Coordinates = { lat: 30.7333, lng: 76.7794 };

export const MapComponent: React.FC<MapProps> = ({
  initialCenter = DEFAULT_CENTER,
  zoom = 14,
  showSearchOverlay = false,
  showControls = true,
  interactivePins = true,
  nearbyCabs = [],
  pickupCoords: externalPickup,
  dropoffCoords: externalDropoff,
  liveDriverCoords: externalLiveCoords,
  onMapClickCoords,
  onPickupChange,
  onDropoffChange,
  onRouteChange,
  onRecenterLocation,
  drawRouteDirectly,
}) => {
  const liveLocation = useAppSelector(
    (state) => state.location.driverLiveLocation
  );
  const driverInfo = useAppSelector((state) => state.ride.driverInfo);
  const riderStep = useAppSelector((state) => state.ride.riderStep);
  const driverTripState = useAppSelector(
    (state) => state.driver.driverTripState
  );

  const isTrackingActive =
    riderStep === "driver_arriving" ||
    riderStep === "trip_active" ||
    driverTripState === "heading_to_pickup" ||
    driverTripState === "in_progress";

  const isApproachPhase =
    riderStep === "driver_arriving" || driverTripState === "heading_to_pickup";

  const activeLiveCoords: LiveDriverCoords | null = useMemo(() => {
    const liveSource =
      externalLiveCoords || (isTrackingActive ? liveLocation : null);
    if (!liveSource) return null;
    return {
      ...liveSource,
      label: driverInfo.name
        ? `${driverInfo.name} • Live GPS`
        : "Driver • Live GPS",
    };
  }, [externalLiveCoords, isTrackingActive, liveLocation, driverInfo.name]);

  const [localPickup, setLocalPickup] = useState<Coordinates | null>(null);
  const [localDropoff, setLocalDropoff] = useState<Coordinates | null | undefined>(
    undefined
  );
  const pickupCoords = externalPickup || localPickup || initialCenter;
  const dropoffCoords =
    externalDropoff !== undefined ? externalDropoff : (localDropoff ?? null);

  const [pickupAddress, setPickupAddress] = useState("Sector 22, Chandigarh");
  const [resolvedPickupAddress, setResolvedPickupAddress] = useState(
    "Sector 22, Chandigarh"
  );
  const [dropoffAddress, setDropoffAddress] = useState("");
  const [routeInfo, setRouteInfo] = useState<RouteInfo | null>(null);
  const drawnApproachKeyRef = useRef<string>("");

  const {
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
  } = useLeafletMap({
    initialCenter,
    zoom,
    interactivePins,
    nearbyCabs: isTrackingActive ? [] : nearbyCabs,
    liveDriverCoords: activeLiveCoords,
    onMapClick: async (coords) => {
      if (!interactivePins) return;
      if (onMapClickCoords) {
        onMapClickCoords(coords);
      } else {
        setLocalDropoff(coords);
        setDropoffMarker(coords);
        onDropoffChange?.(coords);

        const address = await reverseGeocodeLocation(coords);
        setDropoffAddress(
          address || `${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}`
        );
      }
    },
    onPickupDragEnd: async (coords) => {
      if (!interactivePins) return;
      setLocalPickup(coords);
      onPickupChange?.(coords);

      const address = await reverseGeocodeLocation(coords);
      const resolved =
        address || `${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}`;
      setPickupAddress(resolved);
      setResolvedPickupAddress(resolved);
    },
    onDropoffDragEnd: async (coords) => {
      if (!interactivePins) return;
      setLocalDropoff(coords);
      onDropoffChange?.(coords);

      const address = await reverseGeocodeLocation(coords);
      setDropoffAddress(
        address || `${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}`
      );
    },
  });

  const calculateRoute = useCallback(
    async (pickup: Coordinates, dropoff: Coordinates) => {
      const route = await getOSRMRoute(pickup, dropoff);
      if (route && route.coordinates) {
        setRouteInfo(route);
        drawRoutePolyline(route.coordinates);
        onRouteChange?.(route);
      }
    },
    [drawRoutePolyline, onRouteChange]
  );

  useEffect(() => {
    if (externalPickup) {
      setPickupMarker(externalPickup);
    } else if (!interactivePins) {
      clearPickupMarker();
    }
  }, [externalPickup, interactivePins, setPickupMarker, clearPickupMarker]);

  useEffect(() => {
    if (externalDropoff) {
      setDropoffMarker(externalDropoff);
    } else if (externalDropoff === null && !interactivePins) {
      clearRouteFromMap();
    }
  }, [externalDropoff, interactivePins, setDropoffMarker, clearRouteFromMap]);

  useEffect(() => {
    const p = interactivePins ? externalPickup || localPickup || initialCenter : externalPickup;
    const d = externalDropoff !== undefined ? externalDropoff : localDropoff ?? null;
    if (!p || !d) return;

    let cancelled = false;
    getOSRMRoute(p, d).then((route) => {
      if (!cancelled && route && route.coordinates) {
        setRouteInfo(route);
        drawRoutePolyline(route.coordinates);
        onRouteChange?.(route);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    interactivePins,
    externalPickup,
    externalDropoff,
    localPickup,
    localDropoff,
    initialCenter,
    drawRoutePolyline,
    onRouteChange,
  ]);

  useEffect(() => {
    if (!isApproachPhase) {
      if (drawnApproachKeyRef.current) {
        drawnApproachKeyRef.current = "";
        drawApproachPolyline(null);
      }
      return;
    }

    const origin =
      driverInfo.lat !== undefined && driverInfo.lng !== undefined
        ? { lat: driverInfo.lat, lng: driverInfo.lng }
        : activeLiveCoords
        ? { lat: activeLiveCoords.lat, lng: activeLiveCoords.lng }
        : null;
    const targetPickup = externalPickup || localPickup || initialCenter;

    if (!origin || !targetPickup) return;
    if (
      Math.abs(origin.lat - targetPickup.lat) < 0.0005 &&
      Math.abs(origin.lng - targetPickup.lng) < 0.0005
    ) {
      return;
    }

    const key = `${origin.lat.toFixed(4)},${origin.lng.toFixed(4)}->${targetPickup.lat.toFixed(4)},${targetPickup.lng.toFixed(4)}`;
    if (drawnApproachKeyRef.current === key) return;
    drawnApproachKeyRef.current = key;

    getOSRMRoute(origin, targetPickup).then((route) => {
      if (route?.coordinates?.length) {
        drawApproachPolyline(route.coordinates);
      }
    });
  }, [
    isApproachPhase,
    driverInfo.lat,
    driverInfo.lng,
    externalPickup,
    localPickup,
    initialCenter,
    activeLiveCoords,
    drawApproachPolyline,
  ]);

  useEffect(() => {
    if (drawRouteDirectly && drawRouteDirectly.length > 0) {
      drawRoutePolyline(drawRouteDirectly);
    }
  }, [drawRouteDirectly, drawRoutePolyline]);

  const handleClearRoute = () => {
    clearRouteFromMap();
    setLocalDropoff(null);
    setDropoffAddress("");
    setRouteInfo(null);
    onRouteChange?.(null);
    onDropoffChange?.(null);
    recenterMap(pickupCoords);
  };

  const handleFindCabs = async (pickupQuery: string, dropoffQuery: string) => {
    let pCoords = pickupCoords;

    const isPickupAlreadySet =
      pickupQuery === "Current Location" ||
      pickupQuery === resolvedPickupAddress ||
      pickupQuery === pickupAddress;

    if (!isPickupAlreadySet && pickupQuery.trim()) {
      const targetPickup = await searchLocation(pickupQuery);
      if (targetPickup) {
        pCoords = targetPickup;
        setLocalPickup(targetPickup);
        setPickupMarker(targetPickup);
        setResolvedPickupAddress(pickupQuery);
        onPickupChange?.(targetPickup);
      }
    }

    let dCoords = dropoffCoords;
    if (!dCoords || dropoffQuery !== dropoffAddress) {
      const targetDropoff = await searchLocation(dropoffQuery);
      if (targetDropoff) {
        dCoords = targetDropoff;
        setLocalDropoff(targetDropoff);
        setDropoffMarker(targetDropoff);
        onDropoffChange?.(targetDropoff);
      }
    }

    if (pCoords && dCoords) {
      calculateRoute(pCoords, dCoords);
    }
  };

  const handleFetchCurrentLocation = () => {
    if (!navigator.geolocation) {
      alert("Geolocation is not supported by your browser");
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const coords: Coordinates = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        };
        recenterMap(coords);
        onRecenterLocation?.(coords);

        if (!interactivePins) {
          return;
        }

        setLocalPickup(coords);
        setPickupMarker(coords);
        onPickupChange?.(coords);

        const address = await reverseGeocodeLocation(coords);
        const resolved = address || "Current Location";
        setPickupAddress(resolved);
        setResolvedPickupAddress(resolved);
      },
      () => {
        alert(
          "Please allow location access in your browser to detect current location."
        );
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0,
      }
    );
  };

  return (
    <Box className={styles.mapWrapper}>
      {isLoading && <MapLoading message="Loading Map..." />}

      <div ref={containerRef} className={styles.mapContainer} />

      {showSearchOverlay && (
        <SearchOverlay
          pickupAddress={pickupAddress}
          setPickupAddress={setPickupAddress}
          dropoffAddress={dropoffAddress}
          setDropoffAddress={setDropoffAddress}
          routeInfo={routeInfo}
          nearbyCabsCount={nearbyCabs.length}
          onUseCurrentLocation={handleFetchCurrentLocation}
          onFindCabs={handleFindCabs}
          onClearRoute={handleClearRoute}
        />
      )}

      {showControls && (
        <MapControls
          onRecenter={handleFetchCurrentLocation}
          onZoomIn={zoomIn}
          onZoomOut={zoomOut}
        />
      )}
    </Box>
  );
};

export default MapComponent;
