import { NextRequest, NextResponse } from "next/server";
import {
  setAccessCookie,
  signAccessToken,
  verifyAccessToken,
  verifyRefreshToken,
} from "@/lib/jwt";
import { getErrorMessage } from "@/lib/errors";

interface BackendUserRecord {
  email?: string;
  first_name?: string;
  last_name?: string;
  phone?: string;
  image?: string;
  rating?: number | string;
  total_rides?: number;
  is_online?: boolean;
  vehicle?: Record<string, unknown>;
  user?: {
    email?: string;
    first_name?: string;
    last_name?: string;
    phone?: string;
    image?: string;
  };
}

const BACKEND_URL =
  process.env.BACKEND_URL ||
  process.env.NEXT_PUBLIC_BACKEND_URL ||
  "http://localhost:8080";

export async function GET(req: NextRequest) {
  try {
    const accessToken = req.cookies.get("access-token")?.value;
    const refreshToken = req.cookies.get("refresh-token")?.value;

    let payload = accessToken ? verifyAccessToken(accessToken) : null;
    let newAccessToken = "";

    if (!payload && refreshToken) {
      const refreshPayload = verifyRefreshToken(refreshToken);
      if (refreshPayload) {
        payload = refreshPayload;
        newAccessToken = signAccessToken({
          uuid: refreshPayload.uuid,
          email: refreshPayload.email,
          role: refreshPayload.role,
          name: refreshPayload.name,
        });
      }
    }

    if (!payload) {
      return NextResponse.json(
        { success: false, message: "Unauthorized" },
        { status: 401 }
      );
    }

    const isDriver = payload.role === "driver" || payload.role === "DRIVER";
    let realData: BackendUserRecord | null = null;

    try {
      const endpoint = isDriver
        ? `${BACKEND_URL}/drivers/${payload.uuid}`
        : `${BACKEND_URL}/users/${payload.uuid}`;

      const res = await fetch(endpoint);
      if (res.ok) {
        const json = await res.json();
        realData = json?.data;
      }
    } catch {
      realData = null;
    }

    const profileSource = realData?.user || realData;
    const response = NextResponse.json({
      success: true,
      user: {
        uuid: payload.uuid,
        email: profileSource?.email || payload.email,
        role: isDriver ? "driver" : "rider",
        name:
          profileSource?.first_name && profileSource?.last_name
            ? `${profileSource.first_name} ${profileSource.last_name}`
            : payload.name || (isDriver ? "Captain" : "Rider"),
        phone: profileSource?.phone || "",
        avatar: profileSource?.image || "/amit-driver.jpg",
        rating: realData?.rating ? Number(realData.rating) : 4.85,
        totalRides: realData?.total_rides || 0,
        isOnline: realData?.is_online ?? true,
        vehicle: realData?.vehicle,
        backendData: realData,
      },
    });

    if (newAccessToken) {
      setAccessCookie(response, newAccessToken);
    }

    return response;
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, message: getErrorMessage(err, "Failed to fetch profile") },
      { status: 500 }
    );
  }
}
