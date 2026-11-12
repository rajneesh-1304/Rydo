"use client";

import { useEffect, useRef } from "react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  setDriverLiveLocation,
  setRouteProgressRatio,
  updateDriverLiveLocationThunk,
} from "@/store/slices/locationSlice";
import { setDriverInfo } from "@/store/slices/rideSlice";
import { socketService } from "@/services/socketService";
import { Coordinates } from "@/components/dashboard/map/types";
import { getOSRMRoute } from "@/components/dashboard/map/services/osrmService";

const FALLBACK_DRIVER_ORIGIN: Coordinates = { lat: 30.7425, lng: 76.7675 };

const isDistinctPoint = (a: Coordinates, b: Coordinates): boolean =>
  Math.abs(a.lat - b.lat) > 0.0005 || Math.abs(a.lng - b.lng) > 0.0005;

const calcSegmentKm = (a: [number, number], b: [number, number]): number => {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b[0] - a[0]);
  const dLng = toRad(b[1] - a[1]);
  const s =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(a[0])) *
      Math.cos(toRad(b[0])) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 6371 * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
};

const remainingRouteDistanceKm = (
  coords: [number, number][],
  fromIdx: number
): number => {
  let total = 0;
  for (let i = fromIdx; i < coords.length - 1; i++) {
    total += calcSegmentKm(coords[i], coords[i + 1]);
  }
  return Number(total.toFixed(1));
};

export const useLiveLocationTracking = () => {
  const dispatch = useAppDispatch();
  const appMode = useAppSelector((state) => state.user.appMode);
  const driverTripState = useAppSelector(
    (state) => state.driver.driverTripState
  );
  const riderStep = useAppSelector((state) => state.ride.riderStep);
  const pickupCoords = useAppSelector((state) => state.ride.pickupCoords);
  const dropoffCoords = useAppSelector((state) => state.ride.dropoffCoords);
  const rideId = useAppSelector((state) => state.ride.rideId);
  const driverInfo = useAppSelector((state) => state.ride.driverInfo);
  const incomingDetails = useAppSelector(
    (state) => state.driver.incomingRideDetails
  );
  const driverProfile = useAppSelector((state) => state.user.driverProfile);
  const nearbyDrivers = useAppSelector((state) => state.location.nearbyDrivers);
  const driverLiveLocation = useAppSelector(
    (state) => state.location.driverLiveLocation
  );

  const routeCoordsRef = useRef<[number, number][]>([]);
  const currentIndexRef = useRef<number>(0);
  const tickCountRef = useRef<number>(0);
  const nearbyDriversRef = useRef(nearbyDrivers);
  const liveLocationRef = useRef(driverLiveLocation);
  const driverInfoRef = useRef(driverInfo);
  const hardwareActiveRef = useRef<boolean>(false);

  nearbyDriversRef.current = nearbyDrivers;
  liveLocationRef.current = driverLiveLocation;
  driverInfoRef.current = driverInfo;

  useEffect(() => {
    const isDriverDriving =
      driverTripState === "heading_to_pickup" ||
      driverTripState === "in_progress";
    const isRiderWatchingTrip =
      riderStep === "driver_arriving" || riderStep === "trip_active";

    if (!isDriverDriving && !isRiderWatchingTrip) {
      routeCoordsRef.current = [];
      currentIndexRef.current = 0;
      tickCountRef.current = 0;
      hardwareActiveRef.current = false;
      return;
    }

    const activePickup = incomingDetails?.pickupCoords || pickupCoords;
    const currentDriverInfo = driverInfoRef.current;
    let startPoint: Coordinates;
    let endPoint: Coordinates;

    if (
      driverTripState === "heading_to_pickup" ||
      riderStep === "driver_arriving"
    ) {
      endPoint = activePickup;

      const matchedCab = nearbyDriversRef.current.find(
        (cab) =>
          (currentDriverInfo.driverId &&
            String(cab.id) === currentDriverInfo.driverId) ||
          isDistinctPoint(cab, endPoint)
      );

      if (
        currentDriverInfo.lat !== undefined &&
        currentDriverInfo.lng !== undefined &&
        isDistinctPoint(
          { lat: currentDriverInfo.lat, lng: currentDriverInfo.lng },
          endPoint
        )
      ) {
        startPoint = { lat: currentDriverInfo.lat, lng: currentDriverInfo.lng };
      } else if (
        liveLocationRef.current &&
        isDistinctPoint(liveLocationRef.current, endPoint)
      ) {
        startPoint = {
          lat: liveLocationRef.current.lat,
          lng: liveLocationRef.current.lng,
        };
      } else if (matchedCab && isDistinctPoint(matchedCab, endPoint)) {
        startPoint = { lat: matchedCab.lat, lng: matchedCab.lng };
      } else if (isDistinctPoint(FALLBACK_DRIVER_ORIGIN, endPoint)) {
        startPoint = FALLBACK_DRIVER_ORIGIN;
      } else {
        startPoint = {
          lat: endPoint.lat + 0.009,
          lng: endPoint.lng - 0.011,
        };
      }
    } else {
      startPoint = activePickup;
      endPoint = incomingDetails?.dropoffCoords ||
        dropoffCoords || { lat: 30.7055, lng: 76.8013 };
    }

    let isMounted = true;
    const targetDriverId =
      currentDriverInfo.driverId || driverProfile.uuid || "d-amit-124";
    const targetRideId = rideId || incomingDetails?.rideId || "";

    const publishStep = (idx: number, forceSync: boolean) => {
      const coords = routeCoordsRef.current;
      if (!coords.length) return;

      const totalPoints = coords.length;
      const clampedIdx = Math.min(Math.max(idx, 0), totalPoints - 1);
      const currentCoord = coords[clampedIdx];
      const nextCoord = coords[Math.min(totalPoints - 1, clampedIdx + 1)];

      const dLng = nextCoord[1] - currentCoord[1];
      const dLat = nextCoord[0] - currentCoord[0];
      const heading =
        dLat !== 0 || dLng !== 0
          ? Math.round((Math.atan2(dLng, dLat) * 180) / Math.PI)
          : 0;

      const isArrived = clampedIdx >= totalPoints - 1;
      const speed = isArrived ? 0 : 38;

      dispatch(setRouteProgressRatio((clampedIdx + 1) / totalPoints));

      const remainingKm = remainingRouteDistanceKm(coords, clampedIdx);
      const etaMinutes = isArrived
        ? 0
        : Math.max(1, Math.ceil((remainingKm / 32) * 60));
      dispatch(
        setDriverInfo({
          distanceKm: remainingKm,
          etaMinutes,
        })
      );

      tickCountRef.current += 1;
      const shouldSyncNetwork =
        forceSync || isArrived || tickCountRef.current % 3 === 0;

      if (shouldSyncNetwork && targetRideId) {
        dispatch(
          updateDriverLiveLocationThunk({
            driverId: targetDriverId,
            rideId: targetRideId,
            lat: currentCoord[0],
            lng: currentCoord[1],
            heading,
            speed,
          })
        );
      } else {
        dispatch(
          setDriverLiveLocation({
            lat: currentCoord[0],
            lng: currentCoord[1],
            heading,
            speed,
          })
        );
      }
    };

    const advanceVehiclePosition = () => {
      if (hardwareActiveRef.current) return;

      const coords = routeCoordsRef.current;
      if (coords.length > 0) {
        const totalPoints = coords.length;
        if (currentIndexRef.current >= totalPoints - 1) return;

        const stepSize = Math.max(1, Math.ceil(totalPoints / 35));
        currentIndexRef.current = Math.min(
          totalPoints - 1,
          currentIndexRef.current + stepSize
        );
        publishStep(currentIndexRef.current, false);
      }
    };

    const loadRoadRoute = async () => {
      const routeData = await getOSRMRoute(startPoint, endPoint);
      if (!isMounted) return;

      if (routeData?.coordinates?.length) {
        routeCoordsRef.current = routeData.coordinates;
        currentIndexRef.current = 0;
        tickCountRef.current = 0;
        publishStep(0, true);
      } else {
        routeCoordsRef.current = [
          [startPoint.lat, startPoint.lng],
          [(startPoint.lat + endPoint.lat) / 2, (startPoint.lng + endPoint.lng) / 2],
          [endPoint.lat, endPoint.lng],
        ];
        currentIndexRef.current = 0;
        tickCountRef.current = 0;
        publishStep(0, true);
      }
    };

    loadRoadRoute();

    const intervalTimer = setInterval(advanceVehiclePosition, 1000);
    const socket = socketService.getSocket();
    socket?.on("request-live-location", advanceVehiclePosition);

    let watchId: number | null = null;
    if (
      appMode === "driver" &&
      isDriverDriving &&
      typeof navigator !== "undefined" &&
      navigator.geolocation
    ) {
      let lastWatchCoord: Coordinates | null = null;
      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          const movedEnough =
            lastWatchCoord &&
            (Math.abs(pos.coords.latitude - lastWatchCoord.lat) > 0.0001 ||
              Math.abs(pos.coords.longitude - lastWatchCoord.lng) > 0.0001);
          if (movedEnough) {
            hardwareActiveRef.current = true;
            dispatch(
              updateDriverLiveLocationThunk({
                driverId: targetDriverId,
                rideId: targetRideId || undefined,
                lat: pos.coords.latitude,
                lng: pos.coords.longitude,
                heading: pos.coords.heading || 0,
                speed: pos.coords.speed
                  ? Math.round(pos.coords.speed * 3.6)
                  : 35,
              })
            );
          }
          lastWatchCoord = {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
          };
        },
        () => {},
        { enableHighAccuracy: true, maximumAge: 2000 }
      );
    }

    return () => {
      isMounted = false;
      clearInterval(intervalTimer);
      socket?.off("request-live-location", advanceVehiclePosition);
      if (watchId !== null && typeof navigator !== "undefined" && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchId);
      }
    };
  }, [
    appMode,
    driverTripState,
    riderStep,
    pickupCoords.lat,
    pickupCoords.lng,
    dropoffCoords?.lat,
    dropoffCoords?.lng,
    incomingDetails?.rideId,
    rideId,
    driverProfile.uuid,
    dispatch,
  ]);
};

export default useLiveLocationTracking;
