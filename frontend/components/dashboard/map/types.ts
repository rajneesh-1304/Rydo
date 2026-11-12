export interface Coordinates {
  lat: number;
  lng: number;
}

export interface LiveDriverCoords extends Coordinates {
  heading?: number;
  label?: string;
}

export interface MapLocation extends Coordinates {
  address?: string;
}

export interface RouteInfo {
  distanceKm: number;
  durationMins: number;
  coordinates?: [number, number][];
}

export interface NearbyCab {
  id: number | string;
  lat: number;
  lng: number;
  type: string;
  eta: string;
}

export interface MapProps {
  initialCenter?: Coordinates;
  zoom?: number;
  height?: string | number;
  showSearchOverlay?: boolean;
  showControls?: boolean;
  interactivePins?: boolean;
  nearbyCabs?: NearbyCab[];
  pickupCoords?: Coordinates;
  dropoffCoords?: Coordinates | null;
  onMapClickCoords?: (coords: Coordinates) => void;
  onPickupChange?: (coords: Coordinates) => void;
  onDropoffChange?: (coords: Coordinates | null) => void;
  onRouteChange?: (route: RouteInfo | null) => void;
  onRecenterLocation?: (coords: Coordinates) => void;
  drawRouteDirectly?: [number, number][] | null;
  liveDriverCoords?: LiveDriverCoords | null;
}
