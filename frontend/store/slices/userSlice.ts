import { createSlice, createAsyncThunk, PayloadAction } from "@reduxjs/toolkit";
import { getErrorMessage } from "@/lib/errors";

export interface VehicleDetails {
  model: string;
  plate_number: string;
  color: string;
  license_number: string;
  license_expiration_date: string;
  insurance_number: string;
  insurance_expiration_date: string;
  car_image?: string;
  cab_type?: string;
}

export interface AuthUserPayload {
  uuid: string;
  name: string;
  email: string;
  phone?: string;
  avatar?: string;
  role: "rider" | "driver";
  rating?: number;
  totalRides?: number;
  vehicle?: VehicleDetails;
  backendData?: { vehicle?: VehicleDetails };
}

export interface RiderProfile {
  uuid: string;
  name: string;
  first_name?: string;
  last_name?: string;
  gender?: string;
  dob?: string;
  image?: string;
  role?: string;
  phone: string;
  email: string;
  rating: number;
  totalRides: number;
  completionRate: number;
  avatar: string;
  walletBalance: number;
  savedPlaces: Array<{ label: string; address: string }>;
}

export interface DriverProfile {
  uuid: string;
  name: string;
  first_name?: string;
  last_name?: string;
  gender?: string;
  dob?: string;
  image?: string;
  role?: string;
  phone: string;
  email: string;
  rating: number;
  totalRides: number;
  completionRate: number;
  acceptanceRate: number;
  avatar: string;
  vehicleDetails: string;
  vehiclePlate: string;
  licenseNumber: string;
  totalEarnings: number;
  vehicle?: VehicleDetails;
}

export interface UserState {
  appMode: "rider" | "driver";
  authRole: "rider" | "driver" | null;
  isLoggedIn: boolean;
  isAuthChecked: boolean;
  isLoadingUser: boolean;
  authError: string | null;
  riderProfile: RiderProfile;
  driverProfile: DriverProfile;
}

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:8080";

export const loginUserThunk = createAsyncThunk(
  "user/login",
  async (
    payload: {
      email: string;
      first_name?: string;
      last_name?: string;
      phone?: string;
      gender?: string;
      dob?: string;
      image?: string;
      firebase_uid?: string;
      role?: "rider" | "driver";
      vehicle?: VehicleDetails;
    },
    { rejectWithValue }
  ) => {
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        throw new Error(errJson?.message || "Login failed");
      }

      return (await res.json()) as { user: AuthUserPayload };
    } catch (err: unknown) {
      return rejectWithValue(getErrorMessage(err, "Authentication error"));
    }
  }
);

export const fetchCurrentUserThunk = createAsyncThunk(
  "user/fetchCurrent",
  async (_, { rejectWithValue }) => {
    try {
      const res = await fetch("/api/auth/me");
      if (!res.ok) {
        throw new Error("No active session");
      }
      const json = (await res.json()) as { user: AuthUserPayload };
      return json.user;
    } catch (err: unknown) {
      return rejectWithValue(getErrorMessage(err, "Session expired"));
    }
  }
);

export const logoutUserThunk = createAsyncThunk(
  "user/logout",
  async (_, { rejectWithValue }) => {
    try {
      const res = await fetch("/api/auth/logout", { method: "POST" });
      if (!res.ok) throw new Error("Logout failed");
      return true;
    } catch (err: unknown) {
      return rejectWithValue(getErrorMessage(err, "Logout error"));
    }
  }
);

export const updateRiderProfileThunk = createAsyncThunk(
  "user/updateRiderProfile",
  async (
    payload: { uuid: string; data: Partial<RiderProfile> },
    { rejectWithValue }
  ) => {
    try {
      const res = await fetch(`${BACKEND_URL}/users/${payload.uuid}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload.data),
      });
      if (!res.ok) throw new Error("Failed to update rider profile");
      const json = await res.json();
      return json.data;
    } catch (err: unknown) {
      return rejectWithValue(
        getErrorMessage(err, "Failed to update rider profile")
      );
    }
  }
);

export const updateDriverProfileThunk = createAsyncThunk(
  "user/updateDriverProfile",
  async (
    payload: { uuid: string; data: Partial<DriverProfile> },
    { rejectWithValue }
  ) => {
    try {
      const res = await fetch(`${BACKEND_URL}/drivers/${payload.uuid}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload.data),
      });
      if (!res.ok) throw new Error("Failed to update driver profile");
      const json = await res.json();
      return json.data;
    } catch (err: unknown) {
      return rejectWithValue(
        getErrorMessage(err, "Failed to update driver profile")
      );
    }
  }
);

const emptyRiderProfile: RiderProfile = {
  uuid: "",
  name: "",
  first_name: "",
  last_name: "",
  gender: "",
  role: "Rider",
  phone: "",
  email: "",
  rating: 4.9,
  totalRides: 0,
  completionRate: 100,
  avatar: "/amit-driver.jpg",
  walletBalance: 0,
  savedPlaces: [],
};

const emptyDriverProfile: DriverProfile = {
  uuid: "",
  name: "",
  first_name: "",
  last_name: "",
  gender: "",
  role: "Driver",
  phone: "",
  email: "",
  rating: 4.85,
  totalRides: 0,
  completionRate: 98,
  acceptanceRate: 96,
  avatar: "/amit-driver.jpg",
  vehicleDetails: "",
  vehiclePlate: "",
  licenseNumber: "",
  totalEarnings: 0,
  vehicle: undefined,
};

const initialState: UserState = {
  appMode: "rider",
  authRole: null,
  isLoggedIn: false,
  isAuthChecked: false,
  isLoadingUser: false,
  authError: null,
  riderProfile: { ...emptyRiderProfile },
  driverProfile: { ...emptyDriverProfile },
};

function applyAuthenticatedUser(state: UserState, user: AuthUserPayload) {
  state.isLoggedIn = true;
  if (user.role === "driver") {
    const v = user.vehicle || user.backendData?.vehicle;
    const isSameDriver = Boolean(
      user.email && user.email === state.driverProfile.email
    );
    state.authRole = "driver";
    state.appMode = "driver";
    state.driverProfile = {
      ...state.driverProfile,
      uuid: user.uuid || state.driverProfile.uuid,
      name: user.name || state.driverProfile.name,
      email: user.email || state.driverProfile.email,
      phone: user.phone ?? (isSameDriver ? state.driverProfile.phone : ""),
      avatar: user.avatar || state.driverProfile.avatar,
      rating: user.rating ?? state.driverProfile.rating,
      totalRides: user.totalRides ?? state.driverProfile.totalRides,
      vehicle: v || (isSameDriver ? state.driverProfile.vehicle : undefined),
      vehicleDetails: v
        ? `${v.model}${v.color ? ` (${v.color})` : ""}`
        : isSameDriver
          ? state.driverProfile.vehicleDetails
          : "Vehicle Not Assigned",
      vehiclePlate:
        v?.plate_number || (isSameDriver ? state.driverProfile.vehiclePlate : "N/A"),
      licenseNumber:
        v?.license_number ||
        (isSameDriver ? state.driverProfile.licenseNumber : "Pending"),
    };
    return;
  }

  state.authRole = "rider";
  state.appMode = "rider";
  state.riderProfile = {
    ...state.riderProfile,
    uuid: user.uuid || state.riderProfile.uuid,
    name: user.name || state.riderProfile.name,
    email: user.email || state.riderProfile.email,
    phone: user.phone ?? state.riderProfile.phone,
    avatar: user.avatar || state.riderProfile.avatar,
    rating: user.rating ?? state.riderProfile.rating,
  };
}

export const userSlice = createSlice({
  name: "user",
  initialState,
  reducers: {
    setAppMode: (state, action: PayloadAction<"rider" | "driver">) => {
      if (state.isLoggedIn && state.authRole && action.payload !== state.authRole) {
        return;
      }
      state.appMode = action.payload;
    },
    setIsLoggedIn: (state, action: PayloadAction<boolean>) => {
      state.isLoggedIn = action.payload;
    },
    updateRiderProfile: (
      state,
      action: PayloadAction<Partial<RiderProfile>>
    ) => {
      const updatedName =
        action.payload.first_name && action.payload.last_name
          ? `${action.payload.first_name} ${action.payload.last_name}`
          : action.payload.name || state.riderProfile.name;
      state.riderProfile = {
        ...state.riderProfile,
        ...action.payload,
        name: updatedName,
      };
    },
    updateDriverProfile: (
      state,
      action: PayloadAction<Partial<DriverProfile>>
    ) => {
      const updatedName =
        action.payload.first_name && action.payload.last_name
          ? `${action.payload.first_name} ${action.payload.last_name}`
          : action.payload.name || state.driverProfile.name;
      const vehicleDetailsStr = action.payload.vehicle
        ? `${action.payload.vehicle.model} (${action.payload.vehicle.color})`
        : state.driverProfile.vehicleDetails;
      const vehiclePlateStr = action.payload.vehicle
        ? action.payload.vehicle.plate_number
        : state.driverProfile.vehiclePlate;
      const licenseNumStr = action.payload.vehicle
        ? action.payload.vehicle.license_number
        : state.driverProfile.licenseNumber;

      state.driverProfile = {
        ...state.driverProfile,
        ...action.payload,
        name: updatedName,
        vehicleDetails: vehicleDetailsStr,
        vehiclePlate: vehiclePlateStr,
        licenseNumber: licenseNumStr,
      };
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(loginUserThunk.pending, (state) => {
        state.isLoadingUser = true;
        state.authError = null;
      })
      .addCase(loginUserThunk.fulfilled, (state, action) => {
        state.isLoadingUser = false;
        state.isAuthChecked = true;
        applyAuthenticatedUser(state, action.payload.user);
      })
      .addCase(loginUserThunk.rejected, (state, action) => {
        state.isLoadingUser = false;
        state.authError = (action.payload as string) || "Login failed";
      })
      .addCase(fetchCurrentUserThunk.pending, (state) => {
        state.isLoadingUser = true;
      })
      .addCase(fetchCurrentUserThunk.fulfilled, (state, action) => {
        state.isLoadingUser = false;
        state.isAuthChecked = true;
        applyAuthenticatedUser(state, action.payload);
      })
      .addCase(fetchCurrentUserThunk.rejected, (state) => {
        state.isLoadingUser = false;
        state.isAuthChecked = true;
        state.isLoggedIn = false;
        state.authRole = null;
      })
      .addCase(logoutUserThunk.fulfilled, (state) => {
        state.appMode = "rider";
        state.authRole = null;
        state.isLoggedIn = false;
        state.isAuthChecked = true;
        state.riderProfile = { ...emptyRiderProfile };
        state.driverProfile = { ...emptyDriverProfile };
      });
  },
});

export const {
  setAppMode,
  setIsLoggedIn,
  updateRiderProfile,
  updateDriverProfile,
} = userSlice.actions;

export default userSlice.reducer;
