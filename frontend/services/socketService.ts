import { io, Socket } from "socket.io-client";
import {
  rideAcceptedFromSocket,
  tripStartedFromSocket,
  completeRideManually,
  cancelRide,
  setBookings,
  setCurrentRideOtp,
  setRideId,
} from "@/store/slices/rideSlice";
import {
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

let appStore: any = null;

export const setSocketStore = (s: any) => {
  appStore = s;
};

const dispatchAction = (action: any) => {
  if (appStore) {
    appStore.dispatch(action);
  }
};

const getStoreState = () => {
  return appStore ? appStore.getState() : null;
};

class SocketService {
  private socket: Socket | null = null;
  private isConnected = false;
  private backendUrl =
    process.env.NEXT_PUBLIC_SOCKET_URL || "http://localhost:5001";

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
      if (!state) return;

      const role = state.user?.appMode || "rider";
      const userId =
        role === "driver"
          ? state.user?.driverProfile?.uuid || "d-amit-124"
          : state.user?.riderProfile?.uuid || "u-rajneesh-38";
      const name =
        role === "driver"
          ? state.user?.driverProfile?.name || "Amit Kumar"
          : state.user?.riderProfile?.name || "Rajneesh Sharma";

      this.registerClient(userId, role, name);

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

    this.socket.on("nearby-drivers-list", (drivers: any[]) => {
      if (Array.isArray(drivers)) {
        const mapped: NearbyCab[] = drivers.map((d: any, idx: number) => ({
          id: d.id || idx + 1,
          lat: Number(d.lat),
          lng: Number(d.lng),
          type: d.type || "Sedan",
          eta: d.eta || "3 min",
        }));
        dispatchAction(setNearbyDrivers(mapped));
      }
    });

    this.socket.on("ride-history", (rides: any[]) => {
      if (Array.isArray(rides) && rides.length > 0) {
        dispatchAction(setBookings(rides));
      }
    });

    this.socket.on("incoming-ride-request", (data: any) => {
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
    });

    this.socket.on("ride-accepted", (data: any) => {
      const state = getStoreState();
      if (state?.user?.appMode !== "driver") {
        dispatchAction(
          rideAcceptedFromSocket({
            driver: data.driver,
            otp: data.otp,
            rideId: data.rideId,
          })
        );
      }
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

    this.socket.on("ride-created", (data: any) => {
      if (data?.rideId) {
        dispatchAction(setRideId(data.rideId));
      }
      if (data?.otp) {
        dispatchAction(setCurrentRideOtp(data.otp));
      }
    });

    this.socket.on("location-updated", (data: any) => {
      if (data?.lat && data?.lng) {
        dispatchAction(
          setDriverLiveLocation({
            lat: data.lat,
            lng: data.lng,
            heading: data.heading ?? 45,
            speed: data.speed ?? 35,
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

    this.socket.on("ride-cancelled", () => {
      dispatchAction(cancelRide());
      dispatchAction(resetDriverToIdle());
    });

    this.socket.on("receive-message", (data: any) => {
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

    this.socket.on("otp-error", (data: any) => {
      dispatchAction(setOtpError(data.message || "Invalid OTP code"));
    });
  }

  public registerClient(
    userId: string,
    role: "rider" | "driver",
    name?: string
  ) {
    if (!this.socket) this.init();
    this.socket?.emit("register", { userId, role, name });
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
  }) {
    if (!this.socket) this.init();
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
