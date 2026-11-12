"use client";

import React, { useState, useEffect } from "react";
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
import { signInWithPopup } from "firebase/auth";
import { auth, provider } from "@/config/firebase";
import { useAppDispatch } from "@/store/hooks";
import {
  loginUserThunk,
  updateRiderProfile,
  updateDriverProfile,
} from "@/store/slices/userSlice";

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
  const [authError, setAuthError] = useState<string | null>(null);
  const [googleUser, setGoogleUser] = useState<GoogleProfile>(() =>
    getDefaultProfile(isCaptain)
  );

  useEffect(() => {
    setGoogleUser(getDefaultProfile(isCaptain));
  }, [isCaptain]);

  const authenticateWithBff = async (payload: {
    email: string;
    first_name: string;
    last_name: string;
    phone?: string;
    gender?: string;
    dob?: string;
    image?: string;
    firebase_uid: string;
    role: "rider" | "driver";
    vehicle?: any;
  }) => {
    await dispatch(loginUserThunk(payload)).unwrap();
    setActiveModal("none");
    router.push("/dashboard");
  };

  const handleGoogleSignInClick = async () => {
    setIsAuthenticating(true);
    setAuthError(null);

    try {
      const result = await signInWithPopup(auth, provider);
      const user = result.user;
      const firstName =
        user.displayName?.split(" ")[0] || (isCaptain ? "Amit" : "Rajneesh");
      const lastName =
        user.displayName?.split(" ").slice(1).join(" ") ||
        (isCaptain ? "Kumar" : "Sharma");
      const email =
        user.email ||
        (isCaptain ? "captain.amit@taxii.in" : "rider.rajneesh@taxii.in");
      const avatar = user.photoURL || "/amit-driver.jpg";

      setGoogleUser({
        email,
        first_name: firstName,
        last_name: lastName,
        avatar,
        google_id: user.uid,
      });

      await authenticateWithBff({
        email,
        first_name: firstName,
        last_name: lastName,
        image: avatar,
        firebase_uid: user.uid,
        role: isCaptain ? "driver" : "rider",
      });
    } catch {
      setAuthError(
        `Google sign-in unavailable. Click 'Instant Login as ${
          isCaptain ? "Captain" : "Rider"
        }' below to continue.`
      );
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
    } catch (err: any) {
      setAuthError(err.message || "Failed to log in");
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
    } catch (err: any) {
      setAuthError(err.message || "Failed to save rider profile");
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
      });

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
    } catch (err: any) {
      setAuthError(err.message || "Failed to save driver profile");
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
            <Alert severity="info" sx={{ mb: 2, fontSize: "13px" }}>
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
