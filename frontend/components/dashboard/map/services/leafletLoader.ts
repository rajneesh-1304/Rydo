import type * as Leaflet from "leaflet";

export const loadLeaflet = async (): Promise<typeof Leaflet> => {
  if (typeof window === "undefined") {
    throw new Error("Leaflet can only be loaded on the client");
  }

  const leafletModule = await import("leaflet");
  return (leafletModule.default || leafletModule) as typeof Leaflet;
};
