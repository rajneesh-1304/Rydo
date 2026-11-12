"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  Box,
  Typography,
  Button,
  CircularProgress,
  Alert,
} from "@mui/material";
import DirectionsCarFilledIcon from "@mui/icons-material/DirectionsCarFilled";
import PersonIcon from "@mui/icons-material/Person";
import VerifiedUserIcon from "@mui/icons-material/VerifiedUser";
import FlashOnIcon from "@mui/icons-material/FlashOn";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { AuthRole } from "../Login";
import {
  UserOnboardingFormData,
  DriverPersonalFormData,
  DriverVehicleFormData,
} from "./body.schema";
import { UserModal } from "../modals/UserModal";
import { DriverModal } from "../modals/DriverModal";
import styles from "./body.module.scss";
import {
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  User as FirebaseUser,
} from "firebase/auth";
import { getFirebaseAuth, provider } from "@/config/firebase";
import { useAppDispatch } from "@/store/hooks";
import {
  loginUserThunk,
  updateRiderProfile,
  updateDriverProfile,
  VehicleDetails,
} from "@/store/slices/userSlice";
import { getErrorMessage } from "@/lib/errors";

type Props = {
  role: AuthRole;
  setRole: (role: AuthRole) => void;
};

interface GoogleProfile {
  email: string;
  first_name: string;
  last_name: string;
  avatar: string;
  google_id: string;
}

const getDefaultProfile = (isCaptain: boolean): GoogleProfile => ({
  email: isCaptain ? "amit.kumar@taxii.in" : "rajneesh@taxii.in",
  first_name: isCaptain ? "Amit" : "Rajneesh",
  last_name: "Kumar",
  avatar: "/amit-driver.jpg",
  google_id: isCaptain ? "d-amit-124" : "u-rajneesh-38",
});

const PENDING_ROLE_KEY = "taxii_pending_auth_role";

const getFirebaseErrorCode = (err: unknown): string => {
  if (
    err &&
    typeof err === "object" &&
    "code" in err &&
    typeof (err as { code?: unknown }).code === "string"
  ) {
    return (err as { code: string }).code;
  }
  return "";
};

const inferCabType = (model?: string) => {
  if (!model) return "Sedan";
  if (model.includes("Auto")) return "Auto";
  if (model.includes("Activa")) return "Bike";
  if (model.includes("i10")) return "Mini";
  return "Sedan";
};

const HeaderBody: React.FC<Props> = ({ role, setRole }) => {
  const router = useRouter();
  const dispatch = useAppDispatch();

  const isCaptain = role === "captain";

  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [activeModal, setActiveModal] = useState<
    "none" | "user_profile" | "driver_step1" | "driver_step2"
  >("none");
  const [savedDriverPersonal, setSavedDriverPersonal] =
    useState<DriverPersonalFormData | null>(null);
  const [authErrorState, setAuthErrorState] = useState<{
    role: AuthRole;
    message: string;
  } | null>(null);
  const [customGoogleUser, setCustomGoogleUser] = useState<{
    role: AuthRole;
    profile: GoogleProfile;
  } | null>(null);

  const authError = authErrorState?.role === role ? authErrorState.message : null;
  const setAuthError = useCallback(
    (message: string | null) => {
      setAuthErrorState(message ? { role, message } : null);
    },
    [role]
  );

  const googleUser =
    customGoogleUser?.role === role
      ? customGoogleUser.profile
      : getDefaultProfile(isCaptain);

  const authenticateWithBff = useCallback(
    async (payload: {
      email: string;
      first_name: string;
      last_name: string;
      phone?: string;
      gender?: string;
      dob?: string;
      image?: string;
      firebase_uid: string;
      role: "rider" | "driver";
      vehicle?: VehicleDetails;
    }) => {
      await dispatch(loginUserThunk(payload)).unwrap();
      setActiveModal("none");
      router.push("/dashboard");
    },
    [dispatch, router]
  );

  const completeFirebaseSignIn = useCallback(
    async (
      user: FirebaseUser,
      overrideRole?: "rider" | "driver",
      targetPortal?: AuthRole
    ) => {
      const resolvedRole = overrideRole || (isCaptain ? "driver" : "rider");
      const captainTarget = resolvedRole === "driver";
      const portal: AuthRole =
        targetPortal || (captainTarget ? "captain" : "user");
      const parts = (user.displayName || "").trim().split(/\s+/);
      const firstName = parts[0] || (captainTarget ? "Amit" : "Rajneesh");
      const lastName = parts.slice(1).join(" ") || "Kumar";
      const email =
        user.email || (captainTarget ? "amit.kumar@taxii.in" : "rajneesh@taxii.in");
      const avatar = user.photoURL || "/amit-driver.jpg";

      setCustomGoogleUser({
        role: portal,
        profile: {
          email,
          first_name: firstName,
          last_name: lastName,
          avatar,
          google_id: user.uid,
        },
      });

      await authenticateWithBff({
        email,
        first_name: firstName,
        last_name: lastName,
        image: avatar,
        firebase_uid: user.uid,
        role: resolvedRole,
      });
    },
    [isCaptain, authenticateWithBff]
  );

  useEffect(() => {
    if (!process.env.NEXT_PUBLIC_FIREBASE_API_KEY) return;
    let active = true;
    const auth = getFirebaseAuth();
    getRedirectResult(auth)
      .then(async (result) => {
        if (!active || !result?.user) return;
        const pendingPortal = sessionStorage.getItem(PENDING_ROLE_KEY) as AuthRole | null;
        sessionStorage.removeItem(PENDING_ROLE_KEY);
        if (pendingPortal === "captain" || pendingPortal === "user") {
          setRole(pendingPortal);
        }
        const resolvedRole = pendingPortal === "captain" ? "driver" : "rider";
        setIsAuthenticating(true);
        await completeFirebaseSignIn(
          result.user,
          resolvedRole,
          pendingPortal || "user"
        );
      })
      .catch((err: unknown) => {
        sessionStorage.removeItem(PENDING_ROLE_KEY);
        if (!active) return;
        setAuthError(getErrorMessage(err, "Google sign-in redirect failed."));
        setIsAuthenticating(false);
      });
    return () => {
      active = false;
    };
  }, [completeFirebaseSignIn, setRole, setAuthError]);

  const handleGoogleSignInClick = async () => {
    setIsAuthenticating(true);
    setAuthError(null);
    const auth = getFirebaseAuth();

    try {
      const result = await signInWithPopup(auth, provider);
      await completeFirebaseSignIn(result.user);
    } catch (err: unknown) {
      const code = getFirebaseErrorCode(err);
      if (
        code === "auth/popup-blocked" ||
        code === "auth/operation-not-supported-in-this-environment"
      ) {
        try {
          sessionStorage.setItem(PENDING_ROLE_KEY, role);
          await signInWithRedirect(auth, provider);
          return;
        } catch (redirectErr: unknown) {
          sessionStorage.removeItem(PENDING_ROLE_KEY);
          setAuthError(
            getErrorMessage(redirectErr, "Google redirect sign-in failed.")
          );
        }
      } else if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
        setAuthError("Google sign-in popup was closed before completing.");
      } else if (code === "auth/unauthorized-domain") {
        setAuthError(
          `Domain '${window.location.hostname}' is not authorized in Firebase Authentication settings.`
        );
      } else {
        setAuthError(getErrorMessage(err, "Google sign-in failed."));
      }
      setIsAuthenticating(false);
    }
  };

  const handleContinueDirectly = async () => {
    setIsAuthenticating(true);
    setAuthError(null);

    try {
      await authenticateWithBff({
        email: googleUser.email,
        first_name: googleUser.first_name,
        last_name: googleUser.last_name,
        image: googleUser.avatar,
        firebase_uid: googleUser.google_id,
        role: isCaptain ? "driver" : "rider",
      });
    } catch (err: unknown) {
      setAuthError(getErrorMessage(err, "Failed to log in"));
      setIsAuthenticating(false);
    }
  };

  const onUserSubmit = async (data: UserOnboardingFormData) => {
    setIsAuthenticating(true);
    try {
      dispatch(
        updateRiderProfile({
          name: `${data.first_name} ${data.last_name}`,
          first_name: data.first_name,
          last_name: data.last_name,
          phone: data.phone,
          gender: data.gender,
          dob: data.dob,
          avatar: data.image || googleUser.avatar,
          email: googleUser.email,
        })
      );

      await authenticateWithBff({
        email: googleUser.email,
        first_name: data.first_name,
        last_name: data.last_name,
        phone: data.phone,
        gender: data.gender,
        dob: data.dob,
        image: data.image || googleUser.avatar,
        role: "rider",
        firebase_uid: googleUser.google_id,
      });
    } catch (err: unknown) {
      setAuthError(getErrorMessage(err, "Failed to save rider profile"));
      setIsAuthenticating(false);
    }
  };

  const onDriverStep1Submit = (data: DriverPersonalFormData) => {
    setSavedDriverPersonal(data);
    setActiveModal("driver_step2");
  };

  const onDriverStep2Submit = async (vehicleData: DriverVehicleFormData) => {
    const personal = savedDriverPersonal;
    if (!personal) return;

    setIsAuthenticating(true);
    try {
      dispatch(
        updateDriverProfile({
          name: `${personal.first_name} ${personal.last_name}`,
          first_name: personal.first_name,
          last_name: personal.last_name,
          phone: personal.phone,
          gender: personal.gender,
          dob: personal.dob,
          avatar: personal.image || googleUser.avatar,
          email: googleUser.email,
          vehicleDetails: `${vehicleData.model} (${vehicleData.color})`,
          vehiclePlate: vehicleData.plate_number,
          licenseNumber: vehicleData.license_number,
        })
      );

      await authenticateWithBff({
        email: googleUser.email,
        first_name: personal.first_name,
        last_name: personal.last_name,
        phone: personal.phone,
        gender: personal.gender,
        dob: personal.dob,
        image: personal.image || googleUser.avatar,
        role: "driver",
        firebase_uid: googleUser.google_id,
        vehicle: {
          model: vehicleData.model,
          plate_number: vehicleData.plate_number,
          color: vehicleData.color,
          license_number: vehicleData.license_number,
          license_expiration_date: vehicleData.license_expiration_date,
          insurance_number: vehicleData.insurance_number,
          insurance_expiration_date: vehicleData.insurance_expiration_date,
          car_image: vehicleData.car_image,
          cab_type: inferCabType(vehicleData.model),
        },
      });
    } catch (err: unknown) {
      setAuthError(getErrorMessage(err, "Failed to save driver profile"));
      setIsAuthenticating(false);
    }
  };

  return (
    <Box className={styles.container}>
      <Box className={styles.splitCard}>
        <Box className={styles.heroBanner}>
          <Box className={styles.brandRow}>
            <Typography component="span" className={styles.brandName}>
              Taxii
            </Typography>
            <Typography component="span" className={styles.brandRole}>
              {isCaptain ? "Captain (Driver)" : "Rider (Passenger)"}
            </Typography>
          </Box>

          <Box className={styles.heroContent}>
            <Typography component="h1" className={styles.heroTitle}>
              {isCaptain
                ? "Drive with Taxii.\nEarn on your terms."
                : "Ride with Taxii.\nFast, safe & reliable."}
            </Typography>
            <Typography component="p" className={styles.heroSubtitle}>
              {isCaptain
                ? "Sign in with Google to manage your driver earnings, active trips, and vehicle fleet."
                : "Sign in with Google to instantly book cabs, track nearby drivers, and ride with ease."}
            </Typography>
          </Box>

          <Box className={styles.heroImageContainer}>
            <Image
              src="/driver-hero.jpg"
              alt="Taxii illustration"
              width={420}
              height={250}
              className={styles.heroImage}
              priority
            />
          </Box>
        </Box>

        <Box className={styles.formArea}>
          <Box className={styles.roleSelector}>
            <Button
              type="button"
              className={`${styles.roleBtn} ${!isCaptain ? styles.roleBtnActive : ""}`}
              onClick={() => setRole("user")}
            >
              <PersonIcon fontSize="small" />
              <span>Rider Portal</span>
            </Button>
            <Button
              type="button"
              className={`${styles.roleBtn} ${isCaptain ? styles.roleBtnActive : ""}`}
              onClick={() => setRole("captain")}
            >
              <DirectionsCarFilledIcon fontSize="small" />
              <span>Driver Portal</span>
            </Button>
          </Box>

          <Box className={styles.formHeader}>
            <Typography component="h2" className={styles.title}>
              {isCaptain ? "Sign in to Driver Portal" : "Sign in to Rider Portal"}
            </Typography>
            <Typography component="p" className={styles.subtitle}>
              {isCaptain
                ? "Sign in with your verified account to access your captain console."
                : "Sign in with your verified account to book rides across the city."}
            </Typography>
          </Box>

          {authError && (
            <Alert severity="error" sx={{ mb: 2, fontSize: "13px" }}>
              {authError}
            </Alert>
          )}

          <Button
            type="button"
            className={styles.googleBtnLarge}
            onClick={handleGoogleSignInClick}
            disabled={isAuthenticating}
          >
            {isAuthenticating ? (
              <CircularProgress size={20} color="inherit" />
            ) : (
              <Image
                src="/google.svg"
                alt="Google"
                width={20}
                height={20}
              />
            )}
            <Typography component="span" className={styles.googleBtnText}>
              {isAuthenticating ? "Connecting..." : "Sign in with Google"}
            </Typography>
          </Button>

          <Button
            type="button"
            variant="outlined"
            onClick={handleContinueDirectly}
            disabled={isAuthenticating}
            sx={{
              mt: 1.5,
              py: 1.2,
              borderRadius: "12px",
              borderColor: "#10b981",
              color: "#059669",
              fontWeight: 600,
              textTransform: "none",
              display: "flex",
              alignItems: "center",
              gap: 1,
              "&:hover": {
                borderColor: "#059669",
                backgroundColor: "rgba(16, 185, 129, 0.08)",
              },
            }}
          >
            <FlashOnIcon fontSize="small" />
            <span>
              {isCaptain
                ? "Instant Login as Captain (Amit)"
                : "Instant Login as Rider (Rajneesh)"}
            </span>
          </Button>

          <Box className={styles.trustRow}>
            <VerifiedUserIcon fontSize="small" className={styles.trustIcon} />
            <Typography component="span" variant="caption">
              Fast, secure authentication. Verified with PostgreSQL & BFF Tokens.
            </Typography>
          </Box>
        </Box>
      </Box>

      <UserModal
        isOpen={activeModal === "user_profile"}
        onClose={() => setActiveModal("none")}
        onSubmit={onUserSubmit}
        googleMockUser={googleUser}
        isLoading={isAuthenticating}
      />

      <DriverModal
        isOpen={activeModal === "driver_step1" || activeModal === "driver_step2"}
        step={activeModal === "driver_step2" ? "driver_step2" : "driver_step1"}
        onClose={() => setActiveModal("none")}
        onStep1Submit={onDriverStep1Submit}
        onStep2Submit={onDriverStep2Submit}
        onBackToStep1={() => setActiveModal("driver_step1")}
        googleMockUser={googleUser}
        isLoading={isAuthenticating}
      />
    </Box>
  );
};

export default HeaderBody;
