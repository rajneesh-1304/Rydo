import { createSlice, createAsyncThunk, PayloadAction } from "@reduxjs/toolkit";
import { Coordinates } from "@/components/dashboard/map/types";
import { socketService } from "@/services/socketService";
import { getErrorMessage } from "@/lib/errors";

export interface IncomingRideDetails {
  fare: number;
  distance: string;
  duration: string;
  passengerName: string;
  passengerRating: number;
  passengerPhone: string;
  pickup: string;
  dropoff: string;
  pickupCoords: Coordinates;
  dropoffCoords: Coordinates;
  rideId?: string;
}

export type DriverTripState =
  | "idle"
  | "heading_to_pickup"
  | "at_pickup"
  | "in_progress"
  | "completed";

export interface DriverState {
  isDriverOnline: boolean;
  driverTodayEarnings: number;
  driverTripsCompleted: number;
  hasIncomingRideRequest: boolean;
  incomingRideDetails: IncomingRideDetails | null;
  driverActiveTab: "home" | "earnings" | "profile";
  driverTripState: DriverTripState;
  driverEnteredOtp: string;
  otpError: string;
  isUpdatingStatus: boolean;
}

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:8080";

export const toggleDriverOnlineThunk = createAsyncThunk(
  "driver/toggleOnline",
  async (
    payload: { driverId: string; isOnline: boolean },
    { dispatch, rejectWithValue }
  ) => {
    try {
      dispatch(setIsDriverOnline(payload.isOnline));
      socketService.toggleDriverOnline(payload.driverId, payload.isOnline);

      await fetch(`${BACKEND_URL}/drivers/${payload.driverId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_online: payload.isOnline }),
      });

      return payload.isOnline;
    } catch (err: unknown) {
      return rejectWithValue(
        getErrorMessage(err, "Failed to toggle online status")
      );
    }
  }
);

export const verifyDriverOtpThunk = createAsyncThunk(
  "driver/verifyOtp",
  async (
    payload: {
      rideId: string;
      otp: string;
      driverId: string;
      expectedOtp?: string;
    },
    { dispatch, rejectWithValue }
  ) => {
    try {
      const trimmed = payload.otp.trim();
      if (!trimmed || trimmed.length !== 4) {
        throw new Error("Please enter a valid 4-digit OTP");
      }

      socketService.verifyOtp(payload.rideId, trimmed, payload.driverId);

      if (payload.expectedOtp) {
        if (trimmed !== payload.expectedOtp.trim()) {
          throw new Error(
            "Invalid OTP code! Please ask passenger for the 4-digit code."
          );
        }
        dispatch(tripStartedSuccess());
      }

      return { success: true, rideId: payload.rideId };
    } catch (err: unknown) {
      const msg = getErrorMessage(err, "Invalid OTP code");
      dispatch(setOtpError(msg));
      return rejectWithValue(msg);
    }
  }
);

export const completeDriverTripThunk = createAsyncThunk(
  "driver/completeTrip",
  async (
    payload: { rideId: string; fare?: number; driverId?: string },
    { dispatch }
  ) => {
    dispatch(finishDriverTrip());
    socketService.completeTrip(payload.rideId, payload.fare, payload.driverId);

    await fetch(`${BACKEND_URL}/rides/${payload.rideId}/complete`, {
      method: "PATCH",
    }).catch(() => { });

    setTimeout(() => {
      dispatch(resetDriverToIdle());
    }, 2500);

    return payload;
  }
);

const initialState: DriverState = {
  isDriverOnline: true,
  driverTodayEarnings: 0,
  driverTripsCompleted: 0,
  hasIncomingRideRequest: false,
  incomingRideDetails: null,
  driverActiveTab: "home",
  driverTripState: "idle",
  driverEnteredOtp: "",
  otpError: "",
  isUpdatingStatus: false,
};

export const driverSlice = createSlice({
  name: "driver",
  initialState,
  reducers: {
    setIsDriverOnline: (state, action: PayloadAction<boolean>) => {
      state.isDriverOnline = action.payload;
      if (!action.payload) {
        state.hasIncomingRideRequest = false;
      }
    },
    setHasIncomingRideRequest: (state, action: PayloadAction<boolean>) => {
      state.hasIncomingRideRequest = action.payload;
    },
    setIncomingRideDetails: (
      state,
      action: PayloadAction<IncomingRideDetails | null>
    ) => {
      state.incomingRideDetails = action.payload;
    },
    setDriverActiveTab: (
      state,
      action: PayloadAction<"home" | "earnings" | "profile">
    ) => {
      state.driverActiveTab = action.payload;
    },
    setDriverTripState: (state, action: PayloadAction<DriverTripState>) => {
      state.driverTripState = action.payload;
    },
    setDriverEnteredOtp: (state, action: PayloadAction<string>) => {
      state.driverEnteredOtp = action.payload;
      state.otpError = "";
    },
    setOtpError: (state, action: PayloadAction<string>) => {
      state.otpError = action.payload;
    },
    acceptIncomingRequest: (state) => {
      state.hasIncomingRideRequest = false;
      state.driverTripState = "heading_to_pickup";
    },
    rejectIncomingRequest: (state) => {
      state.hasIncomingRideRequest = false;
      state.incomingRideDetails = null;
    },
    tripStartedSuccess: (state) => {
      state.driverTripState = "in_progress";
      state.driverEnteredOtp = "";
      state.otpError = "";
    },
    finishDriverTrip: (state) => {
      state.driverTripState = "completed";
      if (state.incomingRideDetails?.fare) {
        state.driverTodayEarnings += state.incomingRideDetails.fare;
      }
      state.driverTripsCompleted += 1;
    },
    resetDriverToIdle: (state) => {
      state.driverTripState = "idle";
      state.hasIncomingRideRequest = false;
      state.incomingRideDetails = null;
      state.driverEnteredOtp = "";
      state.otpError = "";
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(toggleDriverOnlineThunk.pending, (state) => {
        state.isUpdatingStatus = true;
      })
      .addCase(toggleDriverOnlineThunk.fulfilled, (state, action) => {
        state.isUpdatingStatus = false;
        state.isDriverOnline = action.payload;
      })
      .addCase(toggleDriverOnlineThunk.rejected, (state) => {
        state.isUpdatingStatus = false;
      });
  },
});

export const {
  setIsDriverOnline,
  setHasIncomingRideRequest,
  setIncomingRideDetails,
  setDriverActiveTab,
  setDriverTripState,
  setDriverEnteredOtp,
  setOtpError,
  acceptIncomingRequest,
  rejectIncomingRequest,
  tripStartedSuccess,
  finishDriverTrip,
  resetDriverToIdle,
} = driverSlice.actions;

export default driverSlice.reducer;
