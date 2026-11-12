"use client";

import { useEffect, useRef } from "react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  setDriverGpsStatus,
  setRouteProgressRatio,
  updateDriverLiveLocationThunk,
} from "@/store/slices/locationSlice";
import { setDriverInfo } from "@/store/slices/rideSlice";
import { socketService } from "@/services/socketService";
import { Coordinates } from "@/components/dashboard/map/types";
import { calculateDistanceKm } from "@/lib/geo";

export const requestDriverGpsLocation = (
  dispatch: ReturnType<typeof useAppDispatch>,
  driverId: string,
  rideId?: string
) => {
  if (typeof navigator === "undefined" || !navigator.geolocation) {
    dispatch(setDriverGpsStatus("unavailable"));
    return;
  }

  dispatch(setDriverGpsStatus("requesting"));
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      dispatch(setDriverGpsStatus("granted"));
      dispatch(
        updateDriverLiveLocationThunk({
          driverId,
          rideId: rideId || undefined,
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          heading:
            typeof pos.coords.heading === "number" && !Number.isNaN(pos.coords.heading)
              ? Math.round(pos.coords.heading)
              : 0,
          speed:
            typeof pos.coords.speed === "number" && pos.coords.speed !== null
              ? Math.max(0, Math.round(pos.coords.speed * 3.6))
              : 0,
        })
      );
    },
    (err) => {
      dispatch(setDriverGpsStatus(err.code === 1 ? "denied" : "unavailable"));
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
  );
};

export const useLiveLocationTracking = () => {
  const dispatch = useAppDispatch();
  const isLoggedIn = useAppSelector((state) => state.user.isLoggedIn);
  const appMode = useAppSelector((state) => state.user.appMode);
  const isDriverOnline = useAppSelector((state) => state.driver.isDriverOnline);
  const driverTripState = useAppSelector(
    (state) => state.driver.driverTripState
  );
  const riderStep = useAppSelector((state) => state.ride.riderStep);
  const pickupCoords = useAppSelector((state) => state.ride.pickupCoords);
  const dropoffCoords = useAppSelector((state) => state.ride.dropoffCoords);
  const rideId = useAppSelector((state) => state.ride.rideId);
  const incomingDetails = useAppSelector(
    (state) => state.driver.incomingRideDetails
  );
  const driverProfile = useAppSelector((state) => state.user.driverProfile);
  const driverLiveLocation = useAppSelector(
    (state) => state.location.driverLiveLocation
  );

  const initialLegKmRef = useRef<number | null>(null);
  const activeRideId = rideId || incomingDetails?.rideId || "";
  const activeDriverId = driverProfile.uuid;

  useEffect(() => {
    if (!isLoggedIn || appMode !== "driver" || !activeDriverId) return;

    requestDriverGpsLocation(dispatch, activeDriverId, activeRideId);

    if (!isDriverOnline && driverTripState === "idle") {
      return;
    }

    if (typeof navigator === "undefined" || !navigator.geolocation) {
      dispatch(setDriverGpsStatus("unavailable"));
      return;
    }

    let lastSent: Coordinates | null = null;

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        dispatch(setDriverGpsStatus("granted"));
        const nextCoords: Coordinates = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        };

        const moved =
          !lastSent ||
          Math.abs(nextCoords.lat - lastSent.lat) > 0.00005 ||
          Math.abs(nextCoords.lng - lastSent.lng) > 0.00005;

        if (moved) {
          lastSent = nextCoords;
          dispatch(
            updateDriverLiveLocationThunk({
              driverId: activeDriverId,
              rideId: activeRideId || undefined,
              lat: nextCoords.lat,
              lng: nextCoords.lng,
              heading:
                typeof pos.coords.heading === "number" && !Number.isNaN(pos.coords.heading)
                  ? Math.round(pos.coords.heading)
                  : 0,
              speed:
                typeof pos.coords.speed === "number" && pos.coords.speed !== null
                  ? Math.max(0, Math.round(pos.coords.speed * 3.6))
                  : 0,
            })
          );
        }
      },
      (err) => {
        dispatch(setDriverGpsStatus(err.code === 1 ? "denied" : "unavailable"));
      },
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 10000 }
    );

    const handleServerLocationRequest = () => {
      requestDriverGpsLocation(dispatch, activeDriverId, activeRideId);
    };

    const socket = socketService.getSocket();
    socket?.on("request-live-location", handleServerLocationRequest);

    return () => {
      navigator.geolocation.clearWatch(watchId);
      socket?.off("request-live-location", handleServerLocationRequest);
    };
  }, [
    dispatch,
    isLoggedIn,
    appMode,
    isDriverOnline,
    driverTripState,
    activeDriverId,
    activeRideId,
  ]);

  useEffect(() => {
    initialLegKmRef.current = null;
  }, [driverTripState, riderStep, activeRideId]);

  useEffect(() => {
    const isDriverDriving =
      driverTripState === "heading_to_pickup" ||
      driverTripState === "in_progress";
    const isRiderWatchingTrip =
      riderStep === "driver_arriving" || riderStep === "trip_active";

    if (!isDriverDriving && !isRiderWatchingTrip) return;

    const targetPoint =
      driverTripState === "in_progress" || riderStep === "trip_active"
        ? incomingDetails?.dropoffCoords ||
          dropoffCoords || { lat: 30.7055, lng: 76.8013 }
        : incomingDetails?.pickupCoords || pickupCoords;

    const remainingKm = Number(
      calculateDistanceKm(
        { lat: driverLiveLocation.lat, lng: driverLiveLocation.lng },
        targetPoint,
        0
      ).toFixed(1)
    );

    if (initialLegKmRef.current === null || remainingKm > initialLegKmRef.current) {
      initialLegKmRef.current = Math.max(remainingKm, 0.2);
    }

    const etaMinutes =
      remainingKm < 0.1 ? 0 : Math.max(1, Math.ceil((remainingKm / 30) * 60));
    const progress =
      initialLegKmRef.current > 0
        ? Math.min(1, Math.max(0, 1 - remainingKm / initialLegKmRef.current))
        : 0;

    dispatch(setRouteProgressRatio(progress));
    dispatch(setDriverInfo({ distanceKm: remainingKm, etaMinutes }));
  }, [
    dispatch,
    driverTripState,
    riderStep,
    driverLiveLocation.lat,
    driverLiveLocation.lng,
    pickupCoords,
    dropoffCoords,
    incomingDetails?.pickupCoords,
    incomingDetails?.dropoffCoords,
  ]);
};

export default useLiveLocationTracking;
