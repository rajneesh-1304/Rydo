import { NextRequest, NextResponse } from "next/server";
import { setAuthCookies, signAccessToken, signRefreshToken } from "@/lib/jwt";

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:5001";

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
          phone: phone || "+91 98123 45678",
          gender: gender || "Male",
          dob: dob || "1992-06-15",
          image: image || "/amit-driver.jpg",
          role: "DRIVER",
          firebase_uid: firebase_uid || `fb-${Date.now()}`,
          vehicle: vehicle || {
            model: "Maruti Suzuki Swift",
            plate_number: "PB 01 AB 1234",
            color: "White",
            license_number: "DL-0420190012345",
            license_expiration_date: "2029-12-31",
            insurance_number: "INS-9921827",
            insurance_expiration_date: "2027-05-15",
            cab_type: "Sedan",
          },
        }
      : {
          email: email || "rajneesh@taxii.in",
          first_name: first_name || "Rajneesh",
          last_name: last_name || "Kumar",
          phone: phone || "+91 98765 12340",
          gender: gender || "Male",
          dob: dob || "1998-04-12",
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

    const uuid =
      backendData?.uuid || (isDriver ? "d-amit-124" : "u-rajneesh-38");
    const name =
      `${first_name || ""} ${last_name || ""}`.trim() ||
      (isDriver ? "Amit Kumar" : "Rajneesh Kumar");

    const tokenPayload = {
      uuid,
      email: requestBody.email,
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
        phone: phone || backendData?.phone,
        avatar: image || backendData?.image || "/amit-driver.jpg",
        role: tokenPayload.role,
        backendData,
      },
    });

    setAuthCookies(response, accessToken, refreshToken);
    return response;
  } catch (err: any) {
    return NextResponse.json(
      { success: false, message: err?.message || "Login failed" },
      { status: 500 }
    );
  }
}
