import { createSlice, createAsyncThunk, PayloadAction } from "@reduxjs/toolkit";
import { Coordinates, NearbyCab } from "@/components/dashboard/map/types";
import { socketService } from "@/services/socketService";

export interface DriverLiveLocation {
  lat: number;
  lng: number;
  heading: number;
  speed: number;
  timestamp: number;
}

export interface LocationState {
  driverLiveLocation: DriverLiveLocation;
  nearbyDrivers: NearbyCab[];
  isLoadingDrivers: boolean;
  routeProgressRatio: number;
  error: string | null;
}

const DEFAULT_CENTER: Coordinates = { lat: 30.7333, lng: 76.7794 };
const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:5001";

export const fetchNearbyDriversThunk = createAsyncThunk(
  "location/fetchNearbyDrivers",
  async (
    coords: { lat: number; lng: number; cabType?: string },
    { rejectWithValue }
  ) => {
    try {
      const params = new URLSearchParams({
        lat: String(coords.lat),
        lng: String(coords.lng),
      });
      if (coords.cabType && coords.cabType !== "All") {
        params.append("cabType", coords.cabType);
      }

      const res = await fetch(
        `${BACKEND_URL}/drivers/nearby?${params.toString()}`
      );
      if (!res.ok) {
        throw new Error("Failed to fetch nearby drivers");
      }

      const json = await res.json();
      const list = json?.data || [];

      return list.map(
        (d: any, idx: number): NearbyCab => ({
          id: d.id || d.driverId || idx + 1,
          lat: Number(d.lat),
          lng: Number(d.lng),
          type: d.type || "Sedan",
          eta: d.eta || "3 min",
        })
      );
    } catch (err: any) {
      return rejectWithValue(err.message || "Failed to fetch nearby drivers");
    }
  }
);

export const updateDriverLiveLocationThunk = createAsyncThunk(
  "location/updateDriverLiveLocation",
  async (
    payload: {
      driverId: string;
      rideId?: string;
      lat: number;
      lng: number;
      heading?: number;
      speed?: number;
    },
    { dispatch }
  ) => {
    dispatch(
      setDriverLiveLocation({
        lat: payload.lat,
        lng: payload.lng,
        heading: payload.heading ?? 0,
        speed: payload.speed ?? 30,
      })
    );

    socketService.sendLocation(payload);

    await fetch(`${BACKEND_URL}/drivers/${payload.driverId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        current_latitude: String(payload.lat),
        current_longitude: String(payload.lng),
      }),
    }).catch(() => {});

    return payload;
  }
);

const initialState: LocationState = {
  driverLiveLocation: {
    lat: DEFAULT_CENTER.lat,
    lng: DEFAULT_CENTER.lng,
    heading: 0,
    speed: 0,
    timestamp: Date.now(),
  },
  nearbyDrivers: [],
  isLoadingDrivers: false,
  routeProgressRatio: 0,
  error: null,
};

export const locationSlice = createSlice({
  name: "location",
  initialState,
  reducers: {
    setDriverLiveLocation: (
      state,
      action: PayloadAction<Partial<DriverLiveLocation>>
    ) => {
      state.driverLiveLocation = {
        ...state.driverLiveLocation,
        ...action.payload,
        timestamp: Date.now(),
      };
    },
    setNearbyDrivers: (state, action: PayloadAction<NearbyCab[]>) => {
      state.nearbyDrivers = action.payload;
    },
    setRouteProgressRatio: (state, action: PayloadAction<number>) => {
      state.routeProgressRatio = Math.min(1, Math.max(0, action.payload));
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchNearbyDriversThunk.pending, (state) => {
        state.isLoadingDrivers = true;
        state.error = null;
      })
      .addCase(fetchNearbyDriversThunk.fulfilled, (state, action) => {
        state.isLoadingDrivers = false;
        state.nearbyDrivers = action.payload;
      })
      .addCase(fetchNearbyDriversThunk.rejected, (state, action) => {
        state.isLoadingDrivers = false;
        state.error = (action.payload as string) || "Failed to load drivers";
      });
  },
});

export const {
  setDriverLiveLocation,
  setNearbyDrivers,
  setRouteProgressRatio,
} = locationSlice.actions;

export default locationSlice.reducer;
