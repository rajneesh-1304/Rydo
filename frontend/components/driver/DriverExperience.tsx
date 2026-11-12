"use client";

import React, { useState, useRef, useEffect } from "react";
import { Box, Typography, Switch, IconButton, Alert, Button } from "@mui/material";
import PhoneIcon from "@mui/icons-material/Phone";
import ChatIcon from "@mui/icons-material/Chat";
import NavigationIcon from "@mui/icons-material/Navigation";
import CheckCircleOutlinedIcon from "@mui/icons-material/CheckCircleOutlined";
import CancelOutlinedIcon from "@mui/icons-material/CancelOutlined";
import BoltIcon from "@mui/icons-material/Bolt";
import KeyIcon from "@mui/icons-material/Key";
import LocationOnIcon from "@mui/icons-material/LocationOn";
import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import CloseIcon from "@mui/icons-material/Close";
import SendIcon from "@mui/icons-material/Send";
import MapComponent from "../dashboard/map/Map";
import { useTaxii } from "@/context/TaxiiContext";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { addMessage } from "@/store/slices/chatSlice";
import {
  setDriverGpsStatus,
  updateDriverLiveLocationThunk,
} from "@/store/slices/locationSlice";
import { requestDriverGpsLocation } from "@/hooks/useLiveLocationTracking";
import { socketService } from "@/services/socketService";
import { formatCurrentTime, generateMessageId } from "@/lib/formatters";
import styles from "./DriverExperience.module.scss";

export const DriverExperience: React.FC = () => {
  const {
    driverProfile,
    isDriverOnline,
    setIsDriverOnline,
    driverTodayEarnings,
    driverTripsCompleted,
    hasIncomingRideRequest,
    setHasIncomingRideRequest,
    incomingRideDetails,
    driverTripState,
    setDriverTripState,
    acceptIncomingRequest,
    rejectIncomingRequest,
    verifyDriverOtp,
    finishDriverTrip,
    cancelRide,
    otpError,
    setOtpError,
    currentRideOtp,
    driverLiveLocation,
    bookings,
    driverInfo,
  } = useTaxii();

  const dispatch = useAppDispatch();
  const chatMessages = useAppSelector((state) => state.chat.messages);
  const rideId = useAppSelector((state) => state.ride.rideId);
  const driverGpsStatus = useAppSelector((state) => state.location.driverGpsStatus);

  const [activeTab, setActiveTab] = useState<"dashboard" | "earnings">("dashboard");
  const [showDriverChat, setShowDriverChat] = useState(false);
  const [showDriverCancelModal, setShowDriverCancelModal] = useState(false);
  const [otpInput, setOtpInput] = useState("");
  const [driverChatText, setDriverChatText] = useState("");
  const chatScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [chatMessages, showDriverChat]);

  const handleSendDriverMessage = (customText?: string) => {
    const text = (customText || driverChatText).trim();
    if (!text) return;

    const activeRideId = rideId || incomingRideDetails.rideId || "";
    const msgId = generateMessageId();
    const msg = {
      id: msgId,
      rideId: activeRideId,
      sender: driverProfile.name,
      senderRole: "driver" as const,
      text,
      time: formatCurrentTime(),
    };

    dispatch(addMessage(msg));
    socketService.sendMessage({
      id: msgId,
      rideId: activeRideId,
      senderId: driverProfile.uuid,
      senderName: driverProfile.name,
      senderRole: "driver",
      text,
    });

    setDriverChatText("");
  };

  const handleVerifyAndStartTrip = () => {
    if (!otpInput || otpInput.trim().length !== 4) {
      setOtpError("Please enter the 4-digit code provided by the passenger.");
      return;
    }
    const success = verifyDriverOtp(otpInput.trim());
    if (success) {
      setOtpInput("");
    }
  };

  const handleConfirmDriverCancel = () => {
    setShowDriverCancelModal(false);
    cancelRide();
    setDriverTripState("idle");
  };

  const activeRideId = rideId || incomingRideDetails.rideId;

  return (
    <Box className={styles.pageContainer}>
      <Box className={styles.mainGrid}>
        <Box className={styles.bookingCard}>
          <div>
            <Box className={styles.cardHeader}>
              <div className={styles.headerRow}>
                <div>
                  <Typography className={styles.title}>
                    Captain {driverProfile.name.split(" ")[0]}
                  </Typography>
                  <Typography className={styles.subtitle}>
                    {driverProfile.vehicleDetails} • {driverProfile.vehiclePlate}
                  </Typography>
                </div>

                <div
                  className={`${styles.statusPill} ${
                    isDriverOnline ? styles.statusPillOnline : styles.statusPillOffline
                  }`}
                >
                  <span
                    className={`${styles.statusLabel} ${
                      isDriverOnline ? styles.statusLabelOnline : styles.statusLabelOffline
                    }`}
                  >
                    {isDriverOnline ? "Online" : "Offline"}
                  </span>
                  <Switch
                    checked={isDriverOnline}
                    onChange={(e) => {
                      const nextOnline = e.target.checked;
                      setIsDriverOnline(nextOnline);
                      if (nextOnline) {
                        requestDriverGpsLocation(
                          dispatch,
                          driverProfile.uuid,
                          activeRideId
                        );
                      } else {
                        setHasIncomingRideRequest(false);
                      }
                    }}
                    color="success"
                    size="small"
                  />
                </div>
              </div>
            </Box>

            <div className={styles.tabBar}>
              <button
                type="button"
                className={`${styles.tabBtn} ${
                  activeTab === "dashboard" ? styles.tabBtnActive : ""
                }`}
                onClick={() => setActiveTab("dashboard")}
              >
                Drive Dashboard
              </button>
              <button
                type="button"
                className={`${styles.tabBtn} ${
                  activeTab === "earnings" ? styles.tabBtnActive : ""
                }`}
                onClick={() => setActiveTab("earnings")}
              >
                Earnings & Stats
              </button>
            </div>

            {activeTab === "dashboard" && (
              <>
                {(driverGpsStatus === "denied" ||
                  driverGpsStatus === "unavailable" ||
                  driverGpsStatus === "requesting") && (
                  <Alert
                    severity={driverGpsStatus === "denied" ? "warning" : "info"}
                    sx={{ mb: 1.5, fontSize: "12px", alignItems: "center" }}
                    action={
                      driverGpsStatus !== "requesting" ? (
                        <Button
                          color="inherit"
                          size="small"
                          onClick={() =>
                            requestDriverGpsLocation(
                              dispatch,
                              driverProfile.uuid,
                              activeRideId
                            )
                          }
                          sx={{ fontWeight: 700, textTransform: "none" }}
                        >
                          Enable GPS
                        </Button>
                      ) : undefined
                    }
                  >
                    {driverGpsStatus === "requesting"
                      ? "Requesting your live GPS location..."
                      : driverGpsStatus === "denied"
                      ? "Location permission denied. Allow GPS access so passengers can track your live location."
                      : "Unable to detect live GPS location."}
                  </Alert>
                )}

                <div className={styles.statsRibbon}>
                  <div className={styles.statCol}>
                    <span className={styles.statLabel}>Today&apos;s Earnings</span>
                    <span className={styles.statValue}>₹{driverTodayEarnings}</span>
                  </div>
                  <div className={`${styles.statCol} ${styles.statColBorder}`}>
                    <span className={styles.statLabel}>Trips Done</span>
                    <span className={styles.statValue}>{driverTripsCompleted}</span>
                  </div>
                  <div className={styles.statCol}>
                    <span className={styles.statLabel}>Acceptance</span>
                    <span className={`${styles.statValue} ${styles.statValueSuccess}`}>
                      {driverProfile.acceptanceRate}%
                    </span>
                  </div>
                </div>

                {(driverTripState === "heading_to_pickup" || driverTripState === "at_pickup") && (
                  <div className={styles.pickupStateCard}>
                    <div className={styles.stateCardHeader}>
                      <div className={styles.stateTitleWrap}>
                        <NavigationIcon sx={{ color: "#2563eb", fontSize: 20 }} />
                        <span className={styles.stateTitleBlue}>
                          Visiting Passenger Location
                        </span>
                      </div>
                      <span className={styles.stateFareBlue}>
                        ₹{incomingRideDetails.fare}
                      </span>
                    </div>

                    <div className={styles.liveGpsPulseBadge}>
                      <div className={styles.pulseDot} />
                      <span>Live GPS • Road Route Active ({driverLiveLocation.speed} km/h)</span>
                    </div>

                    <div className={styles.passengerCard}>
                      <div>
                        <div className={styles.passengerName}>
                          {incomingRideDetails.passengerName}
                        </div>
                        <div className={styles.passengerPickupDist}>
                          Pickup: {incomingRideDetails.pickup}
                          {driverInfo.distanceKm > 0
                            ? ` (${driverInfo.distanceKm} km away)`
                            : ""}
                        </div>
                      </div>

                      <div className={styles.actionBtnGroup}>
                        <button
                          type="button"
                          className={styles.roundActionBtn}
                          onClick={() => alert(`Calling passenger: ${incomingRideDetails.passengerPhone}`)}
                          title="Call passenger"
                        >
                          <PhoneIcon sx={{ color: "#0f172a", fontSize: 16 }} />
                        </button>
                        <button
                          type="button"
                          className={styles.roundActionBtn}
                          onClick={() => setShowDriverChat(true)}
                          title="Chat with passenger"
                        >
                          <ChatIcon sx={{ color: "#0f172a", fontSize: 16 }} />
                        </button>
                      </div>
                    </div>

                    <div className={styles.otpVerifyBox}>
                      <div className={styles.otpVerifyTitle}>
                        <KeyIcon fontSize="small" />
                        <span>Enter Passenger 4-Digit OTP</span>
                      </div>
                      <div className={styles.otpVerifySubtitle}>
                        Ask passenger for the OTP shown on their screen to start the drive
                      </div>

                      <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                        <input
                          type="text"
                          maxLength={4}
                          placeholder="4-digit OTP"
                          value={otpInput}
                          onChange={(e) => {
                            setOtpInput(e.target.value);
                            setOtpError("");
                          }}
                          className={styles.otpInput}
                          style={{ flex: 1 }}
                        />
                        {currentRideOtp && (
                          <button
                            type="button"
                            onClick={() => {
                              setOtpInput(currentRideOtp);
                              setOtpError("");
                            }}
                            style={{
                              padding: "8px 12px",
                              borderRadius: "8px",
                              backgroundColor: "#e2e8f0",
                              border: "none",
                              cursor: "pointer",
                              fontSize: "12px",
                              fontWeight: 600,
                              color: "#1e293b",
                              whiteSpace: "nowrap",
                            }}
                          >
                            Fill OTP ({currentRideOtp})
                          </button>
                        )}
                      </div>

                      {otpError && (
                        <div className={styles.otpError}>
                          {otpError}
                        </div>
                      )}

                      <button
                        type="button"
                        className={styles.btnVerifyTrip}
                        onClick={handleVerifyAndStartTrip}
                      >
                        <CheckCircleOutlinedIcon fontSize="small" />
                        Verify OTP & Start Drive
                      </button>
                    </div>

                    <button
                      type="button"
                      className={styles.btnDeclineSecondary}
                      onClick={() => setShowDriverCancelModal(true)}
                    >
                      Cancel / Decline Trip
                    </button>
                  </div>
                )}

                {driverTripState === "in_progress" && (
                  <div className={styles.inProgressCard}>
                    <div className={styles.stateCardHeader}>
                      <div className={styles.stateTitleWrap}>
                        <NavigationIcon sx={{ color: "#059669", fontSize: 20 }} />
                        <span className={styles.stateTitleGreen}>
                          Drive In Progress (OTP Verified)
                        </span>
                      </div>
                      <span className={styles.stateFareGreen}>
                        ₹{incomingRideDetails.fare}
                      </span>
                    </div>

                    <div className={styles.liveGpsPulseBadge}>
                      <div className={styles.pulseDot} />
                      <span>Live GPS Navigation • Road Route Active ({driverLiveLocation.speed} km/h)</span>
                    </div>

                    <div className={styles.destinationBox}>
                      <div className={styles.destinationHeader}>
                        <LocationOnIcon fontSize="small" /> Heading to Destination:
                      </div>
                      <div className={styles.destinationText}>
                        {incomingRideDetails.dropoff}
                      </div>
                      <div className={styles.destinationPassenger}>
                        Passenger: {incomingRideDetails.passengerName}
                      </div>
                    </div>

                    <button
                      type="button"
                      className={styles.btnCompleteTrip}
                      onClick={finishDriverTrip}
                    >
                      <CheckCircleOutlinedIcon fontSize="small" />
                      Complete Ride • Collect ₹{incomingRideDetails.fare}
                    </button>
                  </div>
                )}

                {driverTripState === "idle" && hasIncomingRideRequest && isDriverOnline && (
                  <div className={styles.incomingCard}>
                    <div className={styles.incomingHeader}>
                      <div className={styles.incomingTitleWrap}>
                        <BoltIcon sx={{ color: "#f59e0b" }} />
                        <span className={styles.incomingTitle}>
                          Incoming Ride Request
                        </span>
                      </div>
                      <div className={styles.incomingFareWrap}>
                        <div className={styles.incomingFare}>
                          ₹{incomingRideDetails.fare}
                        </div>
                        <div className={styles.incomingPaymentTag}>
                          CASH / UPI
                        </div>
                      </div>
                    </div>

                    <div className={styles.incomingTripMeta}>
                      {incomingRideDetails.distance} trip • ~{incomingRideDetails.duration} • Passenger: {incomingRideDetails.passengerName} (★ {incomingRideDetails.passengerRating})
                    </div>

                    <div className={styles.routePointsBox}>
                      <div className={styles.pointRow}>
                        <span className={styles.pickupDotLabel}>● Pickup:</span>
                        <span className={styles.pointText}>{incomingRideDetails.pickup}</span>
                      </div>
                      <div className={styles.pointRow}>
                        <span className={styles.dropoffDotLabel}>● Drop:</span>
                        <span className={styles.pointText}>{incomingRideDetails.dropoff}</span>
                      </div>
                    </div>

                    <div className={styles.actionGrid}>
                      <button
                        type="button"
                        className={styles.btnDecline}
                        onClick={rejectIncomingRequest}
                      >
                        <CancelOutlinedIcon fontSize="small" />
                        Decline
                      </button>

                      <button
                        type="button"
                        className={styles.btnAccept}
                        onClick={acceptIncomingRequest}
                      >
                        <CheckCircleOutlinedIcon fontSize="small" />
                        Accept
                      </button>
                    </div>
                  </div>
                )}

                {driverTripState === "idle" && !hasIncomingRideRequest && (
                  <div className={styles.idleBox}>
                    <div className={styles.idleTitle}>
                      {isDriverOnline ? "GPS Radar Active • Waiting for nearby ride requests..." : "You are currently Offline"}
                    </div>
                    <div className={styles.idleSubtitle}>
                      {isDriverOnline
                        ? "You will be alerted instantly when passengers nearby request a ride."
                        : "Turn on the Online switch at top right to start receiving trips."}
                    </div>
                  </div>
                )}
              </>
            )}

            {activeTab === "earnings" && (
              <div className={styles.earningsContainer}>
                <div className={styles.breakdownCard}>
                  <div className={styles.breakdownTitle}>
                    Earnings Breakdown
                  </div>
                  <div className={styles.breakdownRow}>
                    <span>
                      Completed Trip Fares (
                      {driverTripsCompleted ||
                        bookings.filter((b) => b.status === "Completed").length}{" "}
                      trips)
                    </span>
                    <span className={styles.breakdownRowBold}>
                      ₹
                      {driverTodayEarnings +
                        bookings
                          .filter((b) => b.status === "Completed")
                          .reduce((sum, b) => sum + (b.price || 0), 0)}
                    </span>
                  </div>
                  <div className={styles.breakdownTotalRow}>
                    <span>Total Credited</span>
                    <span className={styles.breakdownTotalVal}>
                      ₹
                      {driverTodayEarnings +
                        bookings
                          .filter((b) => b.status === "Completed")
                          .reduce((sum, b) => sum + (b.price || 0), 0)}
                    </span>
                  </div>
                </div>

                <div className={styles.payoutAccountCard}>
                  <div className={styles.payoutTitle}>
                    Driver Account Details
                  </div>
                  <div>Captain: {driverProfile.name}</div>
                  <div>Vehicle: {driverProfile.vehicleDetails} ({driverProfile.vehiclePlate})</div>
                  <div className={styles.payoutActiveBadge}>
                    ✓ Direct UPI settlement active
                  </div>
                </div>
              </div>
            )}
          </div>
        </Box>

        <Box className={styles.mapCard}>
          <MapComponent
            initialCenter={{ lat: driverLiveLocation.lat, lng: driverLiveLocation.lng }}
            zoom={14}
            showSearchOverlay={false}
            showControls={true}
            interactivePins={false}
            pickupCoords={
              driverTripState !== "idle"
                ? incomingRideDetails.pickupCoords
                : undefined
            }
            dropoffCoords={
              driverTripState !== "idle"
                ? incomingRideDetails.dropoffCoords
                : null
            }
            liveDriverCoords={driverLiveLocation}
            onRecenterLocation={(coords) => {
              dispatch(setDriverGpsStatus("granted"));
              dispatch(
                updateDriverLiveLocationThunk({
                  driverId: driverProfile.uuid,
                  rideId: activeRideId || undefined,
                  lat: coords.lat,
                  lng: coords.lng,
                })
              );
            }}
          />
        </Box>
      </Box>

      {showDriverCancelModal && (
        <div
          className={styles.modalOverlay}
          onClick={() => setShowDriverCancelModal(false)}
        >
          <div
            className={styles.cancelModalCard}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={styles.cancelIconWrap}>
              <WarningAmberRoundedIcon fontSize="medium" />
            </div>

            <div>
              <Typography className={styles.cancelTitle}>
                Decline Passenger Trip?
              </Typography>
              <Typography className={styles.cancelDesc}>
                Are you sure you want to cancel heading to passenger {incomingRideDetails.passengerName}? Frequent cancellations may lower your driver acceptance score.
              </Typography>
            </div>

            <div className={styles.modalBtnRow}>
              <button
                type="button"
                className={styles.keepRideBtn}
                onClick={() => setShowDriverCancelModal(false)}
              >
                No, Keep Trip
              </button>
              <button
                type="button"
                className={styles.confirmCancelBtn}
                onClick={handleConfirmDriverCancel}
              >
                Yes, Decline Trip
              </button>
            </div>
          </div>
        </div>
      )}

      {showDriverChat && (
        <div
          className={styles.modalOverlay}
          onClick={() => setShowDriverChat(false)}
        >
          <div
            className={styles.chatModalCard}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={styles.chatHeader}>
              <div>
                <h3 className={styles.chatTitle}>
                  Chat with {incomingRideDetails.passengerName}
                </h3>
                <div className={styles.chatSubtitle}>
                  Live in-ride messaging • Real-time
                </div>
              </div>
              <IconButton size="small" onClick={() => setShowDriverChat(false)} sx={{ color: "#64748b" }}>
                <CloseIcon fontSize="small" />
              </IconButton>
            </div>

            <div className={styles.chatMessagesContainer} ref={chatScrollRef}>
              {chatMessages.map((m) => {
                const isDriver = m.senderRole === "driver";
                return (
                  <div
                    key={m.id}
                    className={`${styles.chatMessageRow} ${
                      isDriver ? styles.chatRowRight : styles.chatRowLeft
                    }`}
                  >
                    <div
                      className={`${styles.chatBubble} ${
                        isDriver ? styles.bubbleDriver : styles.bubbleRider
                      }`}
                    >
                      <div className={styles.chatSenderLabel}>
                        {isDriver ? "You (Driver)" : incomingRideDetails.passengerName} • {m.time}
                      </div>
                      <div className={styles.chatText}>{m.text}</div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className={styles.quickChipsRow}>
              {[
                "I have reached pickup",
                "Traffic ahead, on my way",
                "Please wait 2 mins",
                "Okay, thank you!",
              ].map((chip, idx) => (
                <button
                  key={idx}
                  type="button"
                  className={styles.quickChipBtn}
                  onClick={() => handleSendDriverMessage(chip)}
                >
                  {chip}
                </button>
              ))}
            </div>

            <div className={styles.chatInputRow}>
              <input
                type="text"
                placeholder="Reply to passenger..."
                className={styles.chatInput}
                value={driverChatText}
                onChange={(e) => setDriverChatText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleSendDriverMessage();
                }}
              />
              <button
                type="button"
                className={styles.sendMsgBtn}
                onClick={() => handleSendDriverMessage()}
                disabled={!driverChatText.trim()}
              >
                <SendIcon fontSize="small" />
              </button>
            </div>
          </div>
        </div>
      )}
    </Box>
  );
};

export default DriverExperience;
