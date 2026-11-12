import { Coordinates } from "@/components/dashboard/map/types";

export function calculateDistanceKm(
  a: Coordinates,
  b: Coordinates | null,
  fallbackKm = 4.5
): number {
  if (!b) return fallbackKm;
  const earthRadiusKm = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(a.lat)) *
      Math.cos(toRad(b.lat)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return (
    earthRadiusKm * (2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)))
  );
}

