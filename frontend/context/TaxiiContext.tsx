"use client";

import React, {
  createContext,
  useContext,
  useEffect,
  useCallback,
  useRef,
} from "react";
import { Coordinates, NearbyCab } from "@/components/dashboard/map/types";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  BookingItem,
  RiderStep,
  DriverInfo,
  setRiderStep,
  setSelectedCab,
  setPickupLocation,
  setDropoffLocation,
  setPickupCoords,
  setDropoffCoords,
  setMapPinMode,
  setRidesSearched,
  setDriverSearchStep,
  swapLocations as swapLocationsAction,
  startFindingDriver as startFindingDriverAction,
  cancelRide as cancelRideAction,
  completeRideManually as completeRideManuallyAction,
  resetToNewBooking as resetToNewBookingAction,
  tripStartedFromSocket,
  fetchRideHistoryThunk,
  requestRideThunk,
  cancelRideThunk,
} from "@/store/slices/rideSlice";
import {
  DriverTripState,
  IncomingRideDetails,
  setHasIncomingRideRequest as setHasIncomingRideRequestAction,
  setDriverTripState as setDriverTripStateAction,
  setOtpError as setOtpErrorAction,
  acceptIncomingRequest as acceptIncomingRequestAction,
  rejectIncomingRequest as rejectIncomingRequestAction,
  tripStartedSuccess as tripStartedSuccessAction,
  toggleDriverOnlineThunk,
  verifyDriverOtpThunk,
  completeDriverTripThunk,
} from "@/store/slices/driverSlice";
import {
  DriverLiveLocation,
  fetchNearbyDriversThunk,
} from "@/store/slices/locationSlice";
import {
  setAppMode as setAppModeAction,
  fetchCurrentUserThunk,
  RiderProfile,
  DriverProfile,
} from "@/store/slices/userSlice";
import { socketService } from "@/services/socketService";
import { useLiveLocationTracking } from "@/hooks/useLiveLocationTracking";

export type { BookingItem, RiderStep, RiderProfile, DriverProfile };

export interface TaxiiContextType {
  appMode: "rider" | "driver";
  isLoggedIn: boolean;
  isAuthChecked: boolean;
  setAppMode: (mode: "rider" | "driver") => void;
  riderProfile: RiderProfile;
  driverProfile: DriverProfile;
  userProfile: RiderProfile | DriverProfile;
  riderStep: RiderStep;
  setRiderStep: (step: RiderStep) => void;
  selectedCab: "Bike" | "Auto" | "Mini" | "Sedan";
  setSelectedCab: (cab: "Bike" | "Auto" | "Mini" | "Sedan") => void;
  pickupLocation: string;
  setPickupLocation: (loc: string) => void;
  dropoffLocation: string;
  setDropoffLocation: (loc: string) => void;
  fareAmount: number;
  distanceKm: number;
  ridesSearched: boolean;
  setRidesSearched: (val: boolean) => void;
  pickupCoords: Coordinates;
  setPickupCoords: (c: Coordinates) => void;
  dropoffCoords: Coordinates | null;
  setDropoffCoords: (c: Coordinates | null) => void;
  mapPinMode: "pickup" | "dropoff";
  setMapPinMode: (m: "pickup" | "dropoff") => void;
  nearbyDrivers: NearbyCab[];
  recalculateNearbyDrivers: (center: Coordinates) => void;
  driverLiveLocation: DriverLiveLocation;
  currentRideOtp: string;
  otpError: string;
  setOtpError: (err: string) => void;
  verifyDriverOtp: (otpInput: string) => boolean;
  driverInfo: DriverInfo;
  driverSearchStep: number;
  startFindingDriver: () => void;
  fastMatchRide: () => void;
  cancelRide: () => void;
  completeRideManually: () => void;
  resetToNewBooking: () => void;
  swapLocations: () => void;
  bookings: BookingItem[];
  isDriverOnline: boolean;
  setIsDriverOnline: (val: boolean) => void;
  driverTodayEarnings: number;
  driverTripsCompleted: number;
  hasIncomingRideRequest: boolean;
  setHasIncomingRideRequest: (val: boolean) => void;
  incomingRideDetails: IncomingRideDetails;
  driverTripState: DriverTripState;
  setDriverTripState: (s: DriverTripState) => void;
  acceptIncomingRequest: () => void;
  rejectIncomingRequest: () => void;
  finishDriverTrip: () => void;
}

const DEFAULT_DROPOFF: Coordinates = { lat: 30.7055, lng: 76.8013 };

const TaxiiContext = createContext<TaxiiContextType | undefined>(undefined);

export const TaxiiProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const dispatch = useAppDispatch();

  const { appMode, isLoggedIn, isAuthChecked, riderProfile, driverProfile } =
    useAppSelector((s) => s.user);
  const ride = useAppSelector((s) => s.ride);
  const driver = useAppSelector((s) => s.driver);
  const { nearbyDrivers, driverLiveLocation } = useAppSelector((s) => s.location);

  useLiveLocationTracking();

  const incomingRideDetails: IncomingRideDetails =
    driver.incomingRideDetails || {
      fare: 0,
      distance: "",
      duration: "",
      passengerName: "",
      passengerRating: 5,
      passengerPhone: "",
      pickup: "",
      dropoff: "",
      pickupCoords: ride.pickupCoords,
      dropoffCoords: ride.dropoffCoords || DEFAULT_DROPOFF,
      rideId: "",
    };

  const activeRideId = ride.rideId || incomingRideDetails.rideId || "";
  const activeDriverId = driverProfile.uuid || "";
  const activeRiderId = riderProfile.uuid || "";
  const isDriverOnlineRef = useRef(driver.isDriverOnline);

  useEffect(() => {
    isDriverOnlineRef.current = driver.isDriverOnline;
  }, [driver.isDriverOnline]);

  useEffect(() => {
    dispatch(fetchCurrentUserThunk());
  }, [dispatch]);

  const refreshNearbyDrivers = useCallback(
    (center: Coordinates) => {
      dispatch(fetchNearbyDriversThunk({ lat: center.lat, lng: center.lng }));
      socketService.getNearbyDrivers(center.lat, center.lng);
    },
    [dispatch]
  );

  useEffect(() => {
    dispatch(
      fetchNearbyDriversThunk({
        lat: ride.pickupCoords.lat,
        lng: ride.pickupCoords.lng,
      })
    );
  }, [dispatch, ride.pickupCoords.lat, ride.pickupCoords.lng]);

  useEffect(() => {
    if (!isLoggedIn) return;
    const userId = appMode === "driver" ? activeDriverId : activeRiderId;
    if (!userId) return;

    dispatch(fetchRideHistoryThunk({ userId, role: appMode }));

    socketService.init();
    socketService.registerClient(
      userId,
      appMode,
      appMode === "driver" ? driverProfile.name : riderProfile.name,
      appMode === "driver" ? isDriverOnlineRef.current : undefined
    );
    socketService.getNearbyDrivers(ride.pickupCoords.lat, ride.pickupCoords.lng);
    socketService.getRideHistory(userId, appMode);
  }, [
    dispatch,
    isLoggedIn,
    appMode,
    activeDriverId,
    activeRiderId,
    driverProfile.name,
    riderProfile.name,
    ride.pickupCoords.lat,
    ride.pickupCoords.lng,
  ]);

  useEffect(() => {
    if (ride.riderStep !== "finding_driver") return;

    dispatch(setDriverSearchStep(0));
    const t1 = setTimeout(() => dispatch(setDriverSearchStep(1)), 1500);
    const t2 = setTimeout(() => dispatch(setDriverSearchStep(2)), 3000);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [ride.riderStep, dispatch]);

  const startFindingDriver = useCallback(() => {
    dispatch(startFindingDriverAction());
    dispatch(
      requestRideThunk({
        riderId: activeRiderId,
        riderName: riderProfile.name,
        riderPhone: riderProfile.phone,
        pickupAddress: ride.pickupLocation,
        pickupCoords: ride.pickupCoords,
        dropoffAddress: ride.dropoffLocation,
        dropoffCoords: ride.dropoffCoords || DEFAULT_DROPOFF,
        cabType: ride.selectedCab,
        fare: ride.fareAmount,
        distance: `${ride.distanceKm} km`,
      })
    );
  }, [dispatch, activeRiderId, riderProfile, ride]);

  const fastMatchRide = useCallback(() => {
    socketService.fastMatch(ride.rideId);
  }, [ride.rideId]);

  const cancelRide = useCallback(() => {
    dispatch(
      cancelRideThunk({
        rideId: activeRideId,
        reason: "Cancelled by user",
        cancelledBy: appMode,
      })
    );
    dispatch(cancelRideAction());
  }, [dispatch, activeRideId, appMode]);

  const completeRideManually = useCallback(() => {
    dispatch(completeRideManuallyAction());
    socketService.completeTrip(activeRideId, ride.fareAmount, activeDriverId);
  }, [dispatch, activeRideId, ride.fareAmount, activeDriverId]);

  const swapLocations = useCallback(() => {
    dispatch(swapLocationsAction());
    if (ride.dropoffCoords) {
      refreshNearbyDrivers(ride.dropoffCoords);
    }
  }, [dispatch, ride.dropoffCoords, refreshNearbyDrivers]);

  const acceptIncomingRequest = useCallback(() => {
    dispatch(acceptIncomingRequestAction());
    socketService.acceptRide({
      rideId: activeRideId,
      driverId: activeDriverId,
      driverName: driverProfile.name,
      driverRating: driverProfile.rating,
      vehicleModel: driverProfile.vehicleDetails,
      vehiclePlate: driverProfile.vehiclePlate,
      phone: driverProfile.phone,
      avatar: driverProfile.avatar,
      etaMinutes: 3,
      lat: driverLiveLocation.lat,
      lng: driverLiveLocation.lng,
    });
  }, [
    dispatch,
    activeRideId,
    activeDriverId,
    driverProfile,
    driverLiveLocation.lat,
    driverLiveLocation.lng,
  ]);

  const verifyDriverOtp = useCallback(
    (otpInput: string): boolean => {
      const trimmed = otpInput.trim();
      if (!trimmed) {
        dispatch(setOtpErrorAction("Please enter OTP"));
        return false;
      }

      dispatch(
        verifyDriverOtpThunk({
          rideId: activeRideId,
          otp: trimmed,
          driverId: activeDriverId,
          expectedOtp: ride.currentRideOtp,
        })
      );

      if (ride.currentRideOtp) {
        if (trimmed === ride.currentRideOtp.trim()) {
          dispatch(setOtpErrorAction(""));
          dispatch(tripStartedSuccessAction());
          dispatch(tripStartedFromSocket());
          return true;
        }
        dispatch(
          setOtpErrorAction(
            "Invalid OTP! Please ask passenger for the 4-digit code."
          )
        );
        return false;
      }

      if (trimmed.length === 4) {
        dispatch(setOtpErrorAction(""));
        return true;
      }

      dispatch(
        setOtpErrorAction(
          "Invalid OTP! Please ask passenger for the 4-digit code."
        )
      );
      return false;
    },
    [dispatch, ride.currentRideOtp, activeRideId, activeDriverId]
  );

  const finishDriverTrip = useCallback(() => {
    dispatch(
      completeDriverTripThunk({
        rideId: activeRideId,
        fare: incomingRideDetails.fare || ride.fareAmount,
        driverId: activeDriverId,
      })
    );
    dispatch(completeRideManuallyAction());
  }, [dispatch, activeRideId, incomingRideDetails.fare, ride.fareAmount, activeDriverId]);

  return (
    <TaxiiContext.Provider
      value={{
        appMode,
        isLoggedIn,
        isAuthChecked,
        setAppMode: (mode) => dispatch(setAppModeAction(mode)),
        riderProfile,
        driverProfile,
        userProfile: appMode === "driver" ? driverProfile : riderProfile,
        riderStep: ride.riderStep,
        setRiderStep: (step) => dispatch(setRiderStep(step)),
        selectedCab: ride.selectedCab,
        setSelectedCab: (cab) => dispatch(setSelectedCab(cab)),
        pickupLocation: ride.pickupLocation,
        setPickupLocation: (loc) => dispatch(setPickupLocation(loc)),
        dropoffLocation: ride.dropoffLocation,
        setDropoffLocation: (loc) => dispatch(setDropoffLocation(loc)),
        fareAmount: ride.fareAmount,
        distanceKm: ride.distanceKm,
        ridesSearched: ride.ridesSearched,
        setRidesSearched: (val) => dispatch(setRidesSearched(val)),
        pickupCoords: ride.pickupCoords,
        setPickupCoords: (c) => dispatch(setPickupCoords(c)),
        dropoffCoords: ride.dropoffCoords,
        setDropoffCoords: (c) => dispatch(setDropoffCoords(c)),
        mapPinMode: ride.mapPinMode,
        setMapPinMode: (m) => dispatch(setMapPinMode(m)),
        nearbyDrivers,
        recalculateNearbyDrivers: refreshNearbyDrivers,
        driverLiveLocation,
        currentRideOtp: ride.currentRideOtp,
        otpError: driver.otpError,
        setOtpError: (err) => dispatch(setOtpErrorAction(err)),
        verifyDriverOtp,
        driverInfo: ride.driverInfo,
        driverSearchStep: ride.driverSearchStep,
        startFindingDriver,
        fastMatchRide,
        cancelRide,
        completeRideManually,
        resetToNewBooking: () => dispatch(resetToNewBookingAction()),
        swapLocations,
        bookings: ride.bookings,
        isDriverOnline: driver.isDriverOnline,
        setIsDriverOnline: (val) =>
          dispatch(
            toggleDriverOnlineThunk({
              driverId: activeDriverId,
              isOnline: val,
            })
          ),
        driverTodayEarnings: driver.driverTodayEarnings,
        driverTripsCompleted: driver.driverTripsCompleted,
        hasIncomingRideRequest: driver.hasIncomingRideRequest,
        setHasIncomingRideRequest: (val) =>
          dispatch(setHasIncomingRideRequestAction(val)),
        incomingRideDetails,
        driverTripState: driver.driverTripState,
        setDriverTripState: (s) => dispatch(setDriverTripStateAction(s)),
        acceptIncomingRequest,
        rejectIncomingRequest: () => {
          const declineRideId =
            driver.incomingRideDetails?.rideId || ride.rideId || "";
          if (declineRideId && activeDriverId) {
            socketService.declineRide(declineRideId, activeDriverId);
          }
          dispatch(rejectIncomingRequestAction());
        },
        finishDriverTrip,
      }}
    >
      {children}
    </TaxiiContext.Provider>
  );
};

export const useTaxii = () => {
  const context = useContext(TaxiiContext);
  if (!context) {
    throw new Error("useTaxii must be used within a TaxiiProvider");
  }
  return context;
};
