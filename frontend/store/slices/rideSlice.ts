import { createSlice, createAsyncThunk, PayloadAction } from "@reduxjs/toolkit";
import { Coordinates } from "@/components/dashboard/map/types";
import { socketService } from "@/services/socketService";
import { getErrorMessage } from "@/lib/errors";
import { calculateDistanceKm as computeGeoDistanceKm } from "@/lib/geo";

interface RawRideRecord {
  id?: string | number;
  uuid?: string;
  fare?: number | string;
  pickup_address?: string;
  dropoff_address?: string;
  created_at?: string;
  status?: string;
  otp?: string;
  rider?: { first_name?: string; last_name?: string };
  driver?: {
    rating?: number | string;
    user?: { first_name?: string; last_name?: string };
    vehicle?: { cab_type?: string; model?: string; plate_number?: string };
  };
}

function normalizeCabType(cabType?: string): BookingItem["cabType"] {
  switch (cabType) {
    case "Bike":
    case "Auto":
    case "Mini":
    case "Sedan":
      return cabType;
    default:
      return "Sedan";
  }
}

export interface BookingItem {
  id: string;
  cabType: "Bike" | "Auto" | "Mini" | "Sedan";
  price: number;
  pickup: string;
  dropoff: string;
  date: string;
  time: string;
  paymentMethod: string;
  status: "Completed" | "In Progress" | "Cancelled";
  passengerName?: string;
  driverName: string;
  driverRating: number;
  vehicleModel: string;
  vehicleNumber: string;
  otp?: string;
}

export type RiderStep =
  | "booking"
  | "finding_driver"
  | "driver_arriving"
  | "trip_active"
  | "completed";

export interface DriverInfo {
  driverId?: string;
  name: string;
  rating: number;
  rides: number;
  vehicleModel: string;
  vehiclePlate: string;
  avatar: string;
  etaMinutes: number;
  distanceKm: number;
  phone: string;
  lat?: number;
  lng?: number;
}

export interface RideState {
  riderStep: RiderStep;
  selectedCab: "Bike" | "Auto" | "Mini" | "Sedan";
  pickupLocation: string;
  dropoffLocation: string;
  pickupCoords: Coordinates;
  dropoffCoords: Coordinates | null;
  mapPinMode: "pickup" | "dropoff";
  fareAmount: number;
  distanceKm: number;
  ridesSearched: boolean;
  driverSearchStep: number;
  currentRideOtp: string;
  rideId: string;
  driverInfo: DriverInfo;
  bookings: BookingItem[];
  isLoadingRides: boolean;
  isSubmittingRide: boolean;
  rideError: string | null;
}

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:8080";

const CAB_FARE_RATES: Record<
  "Bike" | "Auto" | "Mini" | "Sedan",
  { min: number; base: number; perKm: number }
> = {
  Bike: { min: 40, base: 25, perKm: 12 },
  Auto: { min: 60, base: 35, perKm: 15 },
  Mini: { min: 90, base: 50, perKm: 20 },
  Sedan: { min: 130, base: 70, perKm: 25 },
};

export function calculateDistanceKm(
  c1: Coordinates,
  c2: Coordinates | null
): number {
  if (!c2) return 4.5;
  return Math.max(1, Math.round(computeGeoDistanceKm(c1, c2) * 10) / 10);
}

export function calculateCabFare(
  cab: "Bike" | "Auto" | "Mini" | "Sedan",
  distanceKm: number
): number {
  const rate = CAB_FARE_RATES[cab] || CAB_FARE_RATES.Sedan;
  return Math.max(rate.min, Math.round(rate.base + distanceKm * rate.perKm));
}

const DEFAULT_CENTER: Coordinates = { lat: 30.7333, lng: 76.7794 };
const DEFAULT_DROPOFF: Coordinates = { lat: 30.7055, lng: 76.8013 };
const initialDist = calculateDistanceKm(DEFAULT_CENTER, DEFAULT_DROPOFF);

export const fetchRideHistoryThunk = createAsyncThunk(
  "ride/fetchHistory",
  async (
    params: { userId?: string; role?: "rider" | "driver" } | string | undefined,
    { rejectWithValue }
  ) => {
    try {
      const userId =
        typeof params === "string"
          ? params
          : params?.userId || "u-rajneesh-38";
      const role = typeof params === "string" ? "rider" : params?.role || "rider";
      const queryKey = role === "driver" ? "driverId" : "riderId";
      const res = await fetch(`${BACKEND_URL}/rides?${queryKey}=${userId}`);
      if (!res.ok) throw new Error("Failed to fetch ride history");
      const json = await res.json();
      const rides = (json?.data || []) as RawRideRecord[];

      return rides.map(
        (r): BookingItem => ({
          id: r.uuid || `BK-${r.id}`,
          cabType: normalizeCabType(r.driver?.vehicle?.cab_type),
          price: Number(r.fare) || 0,
          pickup: r.pickup_address || "",
          dropoff: r.dropoff_address || "",
          date: r.created_at
            ? new Date(r.created_at).toLocaleDateString("en-IN", {
              day: "numeric",
              month: "short",
              year: "numeric",
            })
            : "",
          time: r.created_at
            ? new Date(r.created_at).toLocaleTimeString("en-IN", {
              hour: "2-digit",
              minute: "2-digit",
            })
            : "",
          paymentMethod: "UPI",
          status:
            r.status === "COMPLETED"
              ? "Completed"
              : r.status === "CANCELLED"
                ? "Cancelled"
                : "In Progress",
          passengerName: r.rider
            ? `${r.rider.first_name || ""} ${r.rider.last_name || ""}`.trim()
            : "",
          driverName: r.driver?.user
            ? `${r.driver.user.first_name || ""} ${r.driver.user.last_name || ""}`.trim()
            : "",
          driverRating: Number(r.driver?.rating) || 4.85,
          vehicleModel: r.driver?.vehicle?.model || "",
          vehicleNumber: r.driver?.vehicle?.plate_number || "",
          otp: r.otp || "",
        })
      );
    } catch (err: unknown) {
      return rejectWithValue(getErrorMessage(err, "Failed to load rides"));
    }
  }
);

export const requestRideThunk = createAsyncThunk(
  "ride/requestRide",
  async (
    payload: {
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
    },
    { rejectWithValue }
  ) => {
    try {
      const res = await fetch(`${BACKEND_URL}/rides/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rider_id: payload.riderId,
          pickup_address: payload.pickupAddress,
          pickup_latitude: String(payload.pickupCoords.lat),
          pickup_longitude: String(payload.pickupCoords.lng),
          dropoff_address: payload.dropoffAddress,
          dropoff_latitude: String(payload.dropoffCoords.lat),
          dropoff_longitude: String(payload.dropoffCoords.lng),
          distance: payload.distance.replace(" km", ""),
          fare: String(payload.fare),
        }),
      });

      if (!res.ok) {
        const errorJson = await res.json().catch(() => null);
        throw new Error(errorJson?.message || "Failed to request ride");
      }

      const json = await res.json();
      const rideData = json?.data;

      const rideId =
        rideData?.uuid || `BK-${Math.floor(1000 + Math.random() * 9000)}`;
      const otp =
        rideData?.otp || Math.floor(1000 + Math.random() * 9000).toString();

      socketService.requestRide({
        rideId,
        riderId: payload.riderId,
        riderName: payload.riderName,
        riderPhone: payload.riderPhone,
        pickupAddress: payload.pickupAddress,
        pickupCoords: payload.pickupCoords,
        dropoffAddress: payload.dropoffAddress,
        dropoffCoords: payload.dropoffCoords,
        cabType: payload.cabType,
        fare: payload.fare,
        distance: payload.distance,
      });

      return {
        rideId,
        otp,
        status: rideData?.status || "REQUESTED",
      };
    } catch (err: unknown) {
      return rejectWithValue(getErrorMessage(err, "Failed to request ride"));
    }
  }
);

export const cancelRideThunk = createAsyncThunk(
  "ride/cancelRide",
  async (
    payload: {
      rideId: string;
      reason?: string;
      cancelledBy?: "rider" | "driver";
    },
    { rejectWithValue }
  ) => {
    try {
      await fetch(`${BACKEND_URL}/rides/${payload.rideId}/cancel`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: payload.reason || "Cancelled by user" }),
      }).catch(() => { });

      socketService.cancelRide(
        payload.rideId,
        payload.reason,
        payload.cancelledBy
      );
      return payload.rideId;
    } catch (err: unknown) {
      return rejectWithValue(getErrorMessage(err, "Failed to cancel ride"));
    }
  }
);

const initialState: RideState = {
  riderStep: "booking",
  selectedCab: "Sedan",
  pickupLocation: "Sector 22, Chandigarh",
  dropoffLocation: "Elante Mall, Chandigarh",
  pickupCoords: DEFAULT_CENTER,
  dropoffCoords: DEFAULT_DROPOFF,
  mapPinMode: "dropoff",
  fareAmount: calculateCabFare("Sedan", initialDist),
  distanceKm: initialDist,
  ridesSearched: false,
  driverSearchStep: 0,
  currentRideOtp: "",
  rideId: "",
  driverInfo: {
    name: "",
    rating: 4.85,
    rides: 0,
    vehicleModel: "",
    vehiclePlate: "",
    avatar: "/amit-driver.jpg",
    etaMinutes: 0,
    distanceKm: 0,
    phone: "",
  },
  bookings: [],
  isLoadingRides: false,
  isSubmittingRide: false,
  rideError: null,
};

const emptyDriverInfo: DriverInfo = {
  name: "",
  rating: 4.85,
  rides: 0,
  vehicleModel: "",
  vehiclePlate: "",
  avatar: "/amit-driver.jpg",
  etaMinutes: 0,
  distanceKm: 0,
  phone: "",
};

function clearActiveRideState(state: RideState) {
  state.rideId = "";
  state.currentRideOtp = "";
  state.driverInfo = { ...emptyDriverInfo };
  state.isSubmittingRide = false;
}

export const rideSlice = createSlice({
  name: "ride",
  initialState,
  reducers: {
    setRiderStep: (state, action: PayloadAction<RiderStep>) => {
      state.riderStep = action.payload;
      if (action.payload === "booking") {
        state.rideError = null;
      }
    },
    setSelectedCab: (
      state,
      action: PayloadAction<"Bike" | "Auto" | "Mini" | "Sedan">
    ) => {
      state.selectedCab = action.payload;
      state.fareAmount = calculateCabFare(action.payload, state.distanceKm);
    },
    setPickupLocation: (state, action: PayloadAction<string>) => {
      state.pickupLocation = action.payload;
    },
    setDropoffLocation: (state, action: PayloadAction<string>) => {
      state.dropoffLocation = action.payload;
    },
    setPickupCoords: (state, action: PayloadAction<Coordinates>) => {
      state.pickupCoords = action.payload;
      state.distanceKm = calculateDistanceKm(
        action.payload,
        state.dropoffCoords
      );
      state.fareAmount = calculateCabFare(state.selectedCab, state.distanceKm);
    },
    setDropoffCoords: (state, action: PayloadAction<Coordinates | null>) => {
      state.dropoffCoords = action.payload;
      state.distanceKm = calculateDistanceKm(
        state.pickupCoords,
        action.payload
      );
      state.fareAmount = calculateCabFare(state.selectedCab, state.distanceKm);
    },
    setMapPinMode: (state, action: PayloadAction<"pickup" | "dropoff">) => {
      state.mapPinMode = action.payload;
    },
    setRidesSearched: (state, action: PayloadAction<boolean>) => {
      state.ridesSearched = action.payload;
      if (action.payload) {
        state.rideError = null;
      }
    },
    setDriverSearchStep: (state, action: PayloadAction<number>) => {
      state.driverSearchStep = action.payload;
    },
    setCurrentRideOtp: (state, action: PayloadAction<string>) => {
      state.currentRideOtp = action.payload;
    },
    setRideId: (state, action: PayloadAction<string>) => {
      state.rideId = action.payload;
    },
    setDriverInfo: (state, action: PayloadAction<Partial<DriverInfo>>) => {
      state.driverInfo = { ...state.driverInfo, ...action.payload };
    },
    swapLocations: (state) => {
      const tempLoc = state.pickupLocation;
      state.pickupLocation = state.dropoffLocation;
      state.dropoffLocation = tempLoc;

      if (state.dropoffCoords) {
        const tempCoords = state.pickupCoords;
        state.pickupCoords = state.dropoffCoords;
        state.dropoffCoords = tempCoords;
        state.distanceKm = calculateDistanceKm(
          state.pickupCoords,
          state.dropoffCoords
        );
        state.fareAmount = calculateCabFare(state.selectedCab, state.distanceKm);
      }
    },
    startFindingDriver: (state) => {
      state.riderStep = "finding_driver";
      state.driverSearchStep = 0;
      state.rideError = null;
    },
    rideAcceptedFromSocket: (
      state,
      action: PayloadAction<{
        driver?: Partial<DriverInfo>;
        otp?: string;
        rideId?: string;
      }>
    ) => {
      if (action.payload.driver) {
        state.driverInfo = { ...state.driverInfo, ...action.payload.driver };
      }
      if (action.payload.otp) {
        state.currentRideOtp = action.payload.otp;
      }
      if (action.payload.rideId) {
        state.rideId = action.payload.rideId;
      }
      state.rideError = null;
      state.riderStep = "driver_arriving";
    },
    tripStartedFromSocket: (state) => {
      state.riderStep = "trip_active";
    },
    rideDeclinedByDriver: (state, action: PayloadAction<string>) => {
      clearActiveRideState(state);
      state.riderStep = "booking";
      state.rideError = action.payload;
    },
    cancelRide: (state) => {
      clearActiveRideState(state);
      state.riderStep = "booking";
    },
    completeRideManually: (state) => {
      state.riderStep = "completed";
      const newRide: BookingItem = {
        id: state.rideId || `BK-${Math.floor(1000 + Math.random() * 9000)}`,
        cabType: state.selectedCab,
        price: state.fareAmount,
        pickup: state.pickupLocation,
        dropoff: state.dropoffLocation,
        date: "Today",
        time: "Just now",
        paymentMethod: "UPI",
        status: "Completed",
        driverName: state.driverInfo.name,
        driverRating: state.driverInfo.rating,
        vehicleModel: state.driverInfo.vehicleModel,
        vehicleNumber: state.driverInfo.vehiclePlate,
        otp: state.currentRideOtp,
      };
      state.bookings = [newRide, ...state.bookings];
    },
    resetToNewBooking: (state) => {
      clearActiveRideState(state);
      state.riderStep = "booking";
      state.ridesSearched = false;
      state.rideError = null;
    },
    addBooking: (state, action: PayloadAction<BookingItem>) => {
      state.bookings = [action.payload, ...state.bookings];
    },
    setBookings: (state, action: PayloadAction<BookingItem[]>) => {
      state.bookings = action.payload;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchRideHistoryThunk.pending, (state) => {
        state.isLoadingRides = true;
        state.rideError = null;
      })
      .addCase(fetchRideHistoryThunk.fulfilled, (state, action) => {
        state.isLoadingRides = false;
        state.bookings = action.payload;
      })
      .addCase(fetchRideHistoryThunk.rejected, (state, action) => {
        state.isLoadingRides = false;
        state.rideError = (action.payload as string) || "Failed to load rides";
      })
      .addCase(requestRideThunk.pending, (state) => {
        state.isSubmittingRide = true;
        state.rideError = null;
        state.riderStep = "finding_driver";
        state.driverSearchStep = 0;
      })
      .addCase(requestRideThunk.fulfilled, (state, action) => {
        state.isSubmittingRide = false;
        state.rideId = action.payload.rideId;
        state.currentRideOtp = action.payload.otp;
      })
      .addCase(requestRideThunk.rejected, (state, action) => {
        state.isSubmittingRide = false;
        state.riderStep = "booking";
        state.rideError =
          (action.payload as string) || "Failed to request ride";
      })
      .addCase(cancelRideThunk.fulfilled, (state) => {
        clearActiveRideState(state);
        state.riderStep = "booking";
      });
  },
});

export const {
  setRiderStep,
  setSelectedCab,
  setPickupLocation,
  setDropoffLocation,
  setPickupCoords,
  setDropoffCoords,
  setMapPinMode,
  setRidesSearched,
  setDriverSearchStep,
  setCurrentRideOtp,
  setRideId,
  setDriverInfo,
  swapLocations,
  startFindingDriver,
  rideAcceptedFromSocket,
  tripStartedFromSocket,
  rideDeclinedByDriver,
  cancelRide,
  completeRideManually,
  resetToNewBooking,
  addBooking,
  setBookings,
} = rideSlice.actions;

export default rideSlice.reducer;
