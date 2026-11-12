import { io, Socket } from "socket.io-client";
import type { UnknownAction } from "@reduxjs/toolkit";
import {
  BookingItem,
  DriverInfo,
  rideAcceptedFromSocket,
  tripStartedFromSocket,
  completeRideManually,
  cancelRide,
  rideDeclinedByDriver,
  setBookings,
  setCurrentRideOtp,
  setRideId,
} from "@/store/slices/rideSlice";
import {
  DriverTripState,
  setHasIncomingRideRequest,
  setIncomingRideDetails,
  tripStartedSuccess,
  finishDriverTrip,
  setOtpError,
  resetDriverToIdle,
} from "@/store/slices/driverSlice";
import {
  setDriverLiveLocation,
  setNearbyDrivers,
} from "@/store/slices/locationSlice";
import { addMessage } from "@/store/slices/chatSlice";
import { Coordinates, NearbyCab } from "@/components/dashboard/map/types";

interface SocketStoreState {
  user?: {
    isLoggedIn?: boolean;
    appMode?: "rider" | "driver";
    driverProfile?: { uuid?: string; name?: string };
    riderProfile?: { uuid?: string; name?: string };
  };
  driver?: {
    isDriverOnline?: boolean;
    driverTripState?: DriverTripState;
  };
  ride?: {
    rideId?: string;
    pickupCoords?: Coordinates;
  };
}

interface SocketAppStore {
  dispatch: (action: UnknownAction) => unknown;
  getState: () => SocketStoreState;
}

interface NearbyDriverSocketItem {
  id?: string | number;
  lat: number | string;
  lng: number | string;
  type?: string;
  eta?: string;
}

interface IncomingRideSocketPayload {
  rideId?: string;
  fare?: number;
  distance?: string;
  duration?: string;
  passengerName?: string;
  passengerRating?: number;
  passengerPhone?: string;
  pickup?: string;
  dropoff?: string;
  pickupCoords?: Coordinates;
  dropoffCoords?: Coordinates;
}

interface RideAcceptedSocketPayload {
  rideId?: string;
  otp?: string;
  driver?: Partial<DriverInfo>;
}

interface RideCreatedSocketPayload {
  rideId?: string;
  otp?: string;
}

interface LocationUpdatedSocketPayload {
  lat?: number | string;
  lng?: number | string;
  heading?: number;
  speed?: number;
  timestamp?: number;
}

interface RideTerminatedSocketPayload {
  reason?: string;
  cancelledBy?: string;
}

interface ChatSocketPayload {
  id?: string;
  rideId?: string;
  senderName?: string;
  senderRole: "rider" | "driver";
  text: string;
  timestamp?: string;
}

interface ErrorSocketPayload {
  message?: string;
}

let appStore: SocketAppStore | null = null;

export const setSocketStore = (s: SocketAppStore) => {
  appStore = s;
};

const dispatchAction = (action: UnknownAction) => {
  appStore?.dispatch(action);
};

const getStoreState = (): SocketStoreState | null => {
  return appStore ? appStore.getState() : null;
};

class SocketService {
  private socket: Socket | null = null;
  private isConnected = false;
  private backendUrl =
    process.env.NEXT_PUBLIC_SOCKET_URL || "http://localhost:8080";

  public init() {
    if (this.socket && this.isConnected) return this.socket;

    this.socket = io(this.backendUrl, {
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 2000,
      timeout: 5000,
    });

    this.setupListeners();
    return this.socket;
  }

  private setupListeners() {
    if (!this.socket) return;

    this.socket.on("connect", () => {
      this.isConnected = true;
      const state = getStoreState();
      if (!state?.user?.isLoggedIn) return;

      const role = state.user?.appMode || "rider";
      const userId =
        role === "driver"
          ? state.user?.driverProfile?.uuid
          : state.user?.riderProfile?.uuid;
      const name =
        role === "driver"
          ? state.user?.driverProfile?.name
          : state.user?.riderProfile?.name;

      if (!userId) return;

      this.registerClient(
        userId,
        role,
        name,
        role === "driver" ? state.driver?.isDriverOnline : undefined
      );

      const pickupCoords = state.ride?.pickupCoords || {
        lat: 30.7333,
        lng: 76.7794,
      };
      this.getNearbyDrivers(pickupCoords.lat, pickupCoords.lng);
      this.getRideHistory(userId, role);
    });

    this.socket.on("disconnect", () => {
      this.isConnected = false;
    });

    this.socket.on(
      "nearby-drivers-list",
      (drivers: NearbyDriverSocketItem[]) => {
        if (Array.isArray(drivers)) {
          const mapped: NearbyCab[] = drivers.map((d, idx) => ({
            id: d.id || idx + 1,
            lat: Number(d.lat),
            lng: Number(d.lng),
            type: d.type || "Sedan",
            eta: d.eta || "3 min",
          }));
          dispatchAction(setNearbyDrivers(mapped));
        }
      }
    );

    this.socket.on("ride-history", (rides: BookingItem[]) => {
      if (Array.isArray(rides) && rides.length > 0) {
        dispatchAction(setBookings(rides));
      }
    });

    this.socket.on(
      "incoming-ride-request",
      (data: IncomingRideSocketPayload) => {
        const state = getStoreState();
        if (
          !state?.user?.isLoggedIn ||
          state.user.appMode !== "driver" ||
          !state.driver?.isDriverOnline ||
          state.driver?.driverTripState !== "idle"
        ) {
          return;
        }

        if (data?.rideId) {
          this.joinRide(data.rideId);
        }
        dispatchAction(
          setIncomingRideDetails({
            fare: data.fare || 0,
            distance: data.distance || "4.5 km",
            duration: data.duration || "12 min",
            passengerName: data.passengerName || "Passenger",
            passengerRating: data.passengerRating || 4.9,
            passengerPhone: data.passengerPhone || "",
            pickup: data.pickup || "",
            dropoff: data.dropoff || "",
            pickupCoords: data.pickupCoords || { lat: 30.7333, lng: 76.7794 },
            dropoffCoords: data.dropoffCoords || { lat: 30.7055, lng: 76.8013 },
            rideId: data.rideId,
          })
        );
        dispatchAction(setHasIncomingRideRequest(true));
      }
    );

    this.socket.on("ride-accepted", (data: RideAcceptedSocketPayload) => {
      const state = getStoreState();
      if (state?.user?.appMode === "driver") return;
      if (state?.ride?.rideId && data?.rideId && data.rideId !== state.ride.rideId) {
        return;
      }

      if (data?.rideId) {
        this.joinRide(data.rideId);
      }
      dispatchAction(
        rideAcceptedFromSocket({
          driver: data.driver,
          otp: data.otp,
          rideId: data.rideId,
        })
      );
      if (data?.driver?.lat && data?.driver?.lng) {
        dispatchAction(
          setDriverLiveLocation({
            lat: Number(data.driver.lat),
            lng: Number(data.driver.lng),
            heading: 0,
            speed: 35,
          })
        );
      }
    });

    this.socket.on("ride-created", (data: RideCreatedSocketPayload) => {
      if (data?.rideId) {
        dispatchAction(setRideId(data.rideId));
        this.joinRide(data.rideId);
      }
      if (data?.otp) {
        dispatchAction(setCurrentRideOtp(data.otp));
      }
    });

    this.socket.on("location-updated", (data: LocationUpdatedSocketPayload) => {
      const state = getStoreState();
      if (state?.user?.appMode === "driver") return;
      if (data?.lat !== undefined && data?.lng !== undefined) {
        dispatchAction(
          setDriverLiveLocation({
            lat: Number(data.lat),
            lng: Number(data.lng),
            heading: data.heading ?? 0,
            speed: data.speed ?? 0,
            timestamp: data.timestamp || Date.now(),
          })
        );
      }
    });

    this.socket.on("trip-started", () => {
      dispatchAction(tripStartedFromSocket());
      dispatchAction(tripStartedSuccess());
    });

    this.socket.on("trip-completed", () => {
      dispatchAction(completeRideManually());
      dispatchAction(finishDriverTrip());
    });

    const handleRideDeclined = (data: RideTerminatedSocketPayload) => {
      const state = getStoreState();
      if (state?.user?.appMode !== "driver") {
        dispatchAction(
          rideDeclinedByDriver(
            data?.reason ||
              "Driver declined your ride. Please book a new ride."
          )
        );
      } else {
        dispatchAction(resetDriverToIdle());
      }
    };

    this.socket.on("ride-declined", handleRideDeclined);
    this.socket.on("no-drivers-available", handleRideDeclined);

    this.socket.on("ride-cancelled", (data: RideTerminatedSocketPayload) => {
      const state = getStoreState();
      if (
        data?.cancelledBy === "driver" &&
        state?.user?.appMode !== "driver"
      ) {
        dispatchAction(
          rideDeclinedByDriver(
            data?.reason || "Driver cancelled the ride. Please book a new ride."
          )
        );
      } else {
        dispatchAction(cancelRide());
      }
      dispatchAction(resetDriverToIdle());
    });

    this.socket.on("receive-message", (data: ChatSocketPayload) => {
      dispatchAction(
        addMessage({
          id: data.id || `msg-${Date.now()}`,
          sender: data.senderName || data.senderRole,
          senderRole: data.senderRole,
          text: data.text,
          time:
            data.timestamp ||
            new Date().toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            }),
          rideId: data.rideId,
        })
      );
    });

    this.socket.on("otp-error", (data: ErrorSocketPayload) => {
      dispatchAction(setOtpError(data.message || "Invalid OTP code"));
    });
  }

  public registerClient(
    userId: string,
    role: "rider" | "driver",
    name?: string,
    isOnline?: boolean
  ) {
    if (!this.socket) this.init();
    this.socket?.emit("register", { userId, role, name, isOnline });
  }

  public toggleDriverOnline(driverId: string, isOnline: boolean) {
    if (!this.socket) this.init();
    this.socket?.emit("driver-toggle-online", { driverId, isOnline });
  }

  public getNearbyDrivers(lat: number, lng: number) {
    if (!this.socket) this.init();
    this.socket?.emit("get-nearby-drivers", { lat, lng });
  }

  public getRideHistory(userId: string, role: "rider" | "driver" = "rider") {
    if (!this.socket) this.init();
    this.socket?.emit(
      "get-ride-history",
      role === "driver" ? { driverId: userId } : { riderId: userId }
    );
  }

  public joinRide(rideId: string) {
    if (!rideId) return;
    if (!this.socket) this.init();
    this.socket?.emit("join-ride", { rideId });
  }

  public requestRide(payload: {
    rideId: string;
    riderId: string;
    riderName: string;
    riderPhone: string;
    pickupAddress: string;
    pickupCoords: Coordinates;
    dropoffAddress: string;
    dropoffCoords: Coordinates;
    cabType: "Bike" | "Auto" | "Mini" | "Sedan";
    fare: number;
    distance: string;
  }) {
    if (!this.socket) this.init();
    this.socket?.emit("request-ride", payload);
  }

  public fastMatch(rideId: string) {
    if (!this.socket) this.init();
    this.socket?.emit("fast-match", { rideId });
  }

  public acceptRide(payload: {
    rideId: string;
    driverId: string;
    driverName: string;
    driverRating: number;
    vehicleModel: string;
    vehiclePlate: string;
    phone: string;
    avatar: string;
    etaMinutes: number;
    lat?: number;
    lng?: number;
  }) {
    if (!this.socket) this.init();
    if (payload.rideId) this.joinRide(payload.rideId);
    this.socket?.emit("accept-ride", payload);
  }

  public sendLocation(payload: {
    driverId: string;
    rideId?: string;
    lat: number;
    lng: number;
    heading?: number;
    speed?: number;
  }) {
    if (!this.socket) this.init();
    this.socket?.emit("update-location", payload);
  }

  public verifyOtp(rideId: string, otp: string, driverId?: string) {
    if (!this.socket) this.init();
    this.socket?.emit("verify-otp", { rideId, otp, driverId });
  }

  public completeTrip(rideId: string, fare?: number, driverId?: string) {
    if (!this.socket) this.init();
    this.socket?.emit("complete-trip", { rideId, fare, driverId });
  }

  public cancelRide(rideId: string, reason?: string, cancelledBy?: string) {
    if (!this.socket) this.init();
    this.socket?.emit("cancel-ride", { rideId, reason, cancelledBy });
  }

  public declineRide(rideId: string, driverId: string, reason?: string) {
    if (!this.socket) this.init();
    this.socket?.emit("decline-ride", { rideId, driverId, reason });
  }

  public sendMessage(payload: {
    id?: string;
    rideId: string;
    text: string;
    senderRole: "rider" | "driver";
    senderName: string;
    senderId?: string;
  }) {
    if (!this.socket) this.init();
    this.socket?.emit("send-message", payload);
  }

  public getSocket() {
    return this.socket;
  }
}

export const socketService = new SocketService();
