import { NextRequest, NextResponse } from "next/server";
import { setAuthCookies, signAccessToken, signRefreshToken } from "@/lib/jwt";
import { getErrorMessage } from "@/lib/errors";

const BACKEND_URL =
  process.env.BACKEND_URL ||
  process.env.NEXT_PUBLIC_BACKEND_URL ||
  "http://localhost:8080";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      email,
      first_name,
      last_name,
      phone,
      gender,
      dob,
      image,
      firebase_uid,
      role = "rider",
      vehicle,
    } = body;

    const isDriver =
      role.toLowerCase() === "driver" || role.toUpperCase() === "DRIVER";

    const endpoint = isDriver
      ? `${BACKEND_URL}/drivers`
      : `${BACKEND_URL}/users`;

    const requestBody = isDriver
      ? {
        email: email || "amit.kumar@taxii.in",
        first_name: first_name || "Amit",
        last_name: last_name || "Kumar",
        ...(phone ? { phone } : {}),
        ...(gender ? { gender } : {}),
        ...(dob ? { dob } : {}),
        image: image || "/amit-driver.jpg",
        role: "DRIVER",
        firebase_uid: firebase_uid || `fb-${Date.now()}`,
        ...(vehicle ? { vehicle } : {}),
      }
      : {
        email: email || "rajneesh@taxii.in",
        first_name: first_name || "Rajneesh",
        last_name: last_name || "Kumar",
        ...(phone ? { phone } : {}),
        ...(gender ? { gender } : {}),
        ...(dob ? { dob } : {}),
        image: image || "/amit-driver.jpg",
        role: "USER",
        firebase_uid: firebase_uid || `fb-${Date.now()}`,
      };

    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(requestBody),
    });

    const json = await res.json().catch(() => null);
    if (!res.ok) {
      return NextResponse.json(
        {
          success: false,
          message:
            (Array.isArray(json?.message)
              ? json.message[0]
              : json?.message) || "Authentication failed",
        },
        { status: res.status }
      );
    }

    const backendData = json?.data;
    const profileSource = backendData?.user || backendData;

    const uuid =
      backendData?.uuid || (isDriver ? "d-amit-124" : "u-rajneesh-38");
    const resolvedEmail = profileSource?.email || requestBody.email;
    const name =
      profileSource?.first_name || profileSource?.last_name
        ? `${profileSource.first_name || ""} ${profileSource.last_name || ""}`.trim()
        : `${first_name || ""} ${last_name || ""}`.trim() ||
        (isDriver ? "Amit Kumar" : "Rajneesh Kumar");

    const tokenPayload = {
      uuid,
      email: resolvedEmail,
      role: (isDriver ? "driver" : "rider") as "driver" | "rider",
      name,
    };

    const accessToken = signAccessToken(tokenPayload);
    const refreshToken = signRefreshToken(tokenPayload);

    const response = NextResponse.json({
      success: true,
      message: "Authentication successful",
      user: {
        uuid,
        name,
        email: tokenPayload.email,
        phone: phone || profileSource?.phone || "",
        avatar: image || profileSource?.image || "/amit-driver.jpg",
        role: tokenPayload.role,
        rating: backendData?.rating ? Number(backendData.rating) : undefined,
        totalRides: backendData?.total_rides ?? undefined,
        vehicle: backendData?.vehicle,
        backendData,
      },
    });

    setAuthCookies(response, accessToken, refreshToken);
    return response;
  } catch (err: unknown) {
    const message = getErrorMessage(err, "Login failed");
    const causeCode =
      err && typeof err === "object" && "cause" in err
        ? (err as { cause?: { code?: string } }).cause?.code
        : undefined;
    const isConnectionError =
      causeCode === "ECONNREFUSED" ||
      message.toLowerCase().includes("fetch failed");
    return NextResponse.json(
      {
        success: false,
        message: isConnectionError
          ? `Unable to reach backend server (${BACKEND_URL})`
          : message,
      },
      { status: isConnectionError ? 503 : 500 }
    );
  }
}
