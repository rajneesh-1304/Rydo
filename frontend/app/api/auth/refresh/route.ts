import { NextRequest, NextResponse } from "next/server";
import { setAccessCookie, signAccessToken, verifyRefreshToken } from "@/lib/jwt";
import { getErrorMessage } from "@/lib/errors";

export async function POST(req: NextRequest) {
  try {
    const refreshToken = req.cookies.get("refresh-token")?.value;

    if (!refreshToken) {
      return NextResponse.json(
        { success: false, message: "No refresh token provided" },
        { status: 401 }
      );
    }

    const payload = verifyRefreshToken(refreshToken);
    if (!payload) {
      return NextResponse.json(
        { success: false, message: "Invalid or expired refresh token" },
        { status: 401 }
      );
    }

    const newAccessToken = signAccessToken({
      uuid: payload.uuid,
      email: payload.email,
      role: payload.role,
      name: payload.name,
    });

    const response = NextResponse.json({
      success: true,
      message: "Access token refreshed successfully",
    });

    setAccessCookie(response, newAccessToken);
    return response;
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, message: getErrorMessage(err, "Refresh token failed") },
      { status: 500 }
    );
  }
}
