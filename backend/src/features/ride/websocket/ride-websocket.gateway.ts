import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
  OnGatewayInit,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import { Logger, OnModuleDestroy, Optional } from '@nestjs/common';
import { Server, Socket } from 'socket.io';
import { RideRepository } from '../../../infrastructure/repositories/ride.repository';
import { DriverRepository } from '../../../infrastructure/repositories/driver.repository';
import { UserRepository } from '../../../infrastructure/repositories/user-repository/user.repository';
import { RideStatus } from '../../../domain/rides/ride-status.enum';

export interface LocationPayload {
  driverId: string;
  rideId?: string;
  lat: number;
  lng: number;
  heading?: number;
  speed?: number;
  timestamp?: number;
}

export interface ChatMessagePayload {
  id?: string;
  rideId: string;
  senderId: string;
  senderName: string;
  senderRole: 'rider' | 'driver';
  text: string;
  timestamp?: string;
}

export interface RideRequestPayload {
  rideId?: string;
  riderId: string;
  riderName: string;
  riderPhone?: string;
  pickupAddress: string;
  pickupCoords: { lat: number; lng: number };
  dropoffAddress: string;
  dropoffCoords: { lat: number; lng: number };
  cabType: 'Bike' | 'Auto' | 'Mini' | 'Sedan';
  fare: number;
  distance?: string;
  duration?: string;
}

export interface AcceptRidePayload {
  rideId: string;
  driverId: string;
  driverName: string;
  driverRating?: number;
  vehicleModel?: string;
  vehiclePlate?: string;
  phone?: string;
  avatar?: string;
  etaMinutes?: number;
  lat?: number;
  lng?: number;
}

export interface ActiveRideState {
  id: string;
  riderId: string;
  riderName: string;
  riderPhone?: string;
  driverId?: string;
  driverName?: string;
  driverPhone?: string;
  vehicleModel?: string;
  vehiclePlate?: string;
  driverRating?: number;
  pickupAddress: string;
  pickupCoords: { lat: number; lng: number };
  dropoffAddress: string;
  dropoffCoords: { lat: number; lng: number };
  fare: number;
  cabType: string;
  status: RideStatus;
  otp: string;
  driverLocation?: { lat: number; lng: number; heading?: number; speed?: number };
  offeredDriverId?: string;
  declinedDriverIds?: string[];
  createdAt: number;
}

@WebSocketGateway({
  cors: {
    origin: true,
    credentials: true,
  },
})
export class RideWebsocketGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect, OnModuleDestroy
{
  private readonly logger = new Logger(RideWebsocketGateway.name);

  @WebSocketServer()
  server: Server;

  private readonly activeRides = new Map<string, ActiveRideState>();
  private readonly driverSockets = new Map<string, string>();
  private readonly riderSockets = new Map<string, string>();
  private readonly onlineDrivers = new Map<
    string,
    { socketId: string; location?: { lat: number; lng: number }; status: string }
  >();
  private readonly chatHistories = new Map<string, ChatMessagePayload[]>();
  private locationRequestInterval: NodeJS.Timeout | null = null;

  constructor(
    @Optional() private readonly rideRepository?: RideRepository,
    @Optional() private readonly driverRepository?: DriverRepository,
    @Optional() private readonly userRepository?: UserRepository,
  ) {}

  afterInit() {
    this.locationRequestInterval = setInterval(() => {
      this.pollLiveLocations();
    }, 5000);
  }

  onModuleDestroy() {
    if (this.locationRequestInterval) {
      clearInterval(this.locationRequestInterval);
    }
  }

  handleConnection(client: Socket) {
    client.emit('connected', {
      status: 'ok',
      socketId: client.id,
      timestamp: Date.now(),
    });
  }

  async handleDisconnect(client: Socket) {
    let disconnectedDriverId: string | null = null;
    for (const [driverId, sockId] of this.driverSockets.entries()) {
      if (sockId === client.id) {
        this.driverSockets.delete(driverId);
        this.onlineDrivers.delete(driverId);
        disconnectedDriverId = driverId;
        break;
      }
    }
    for (const [riderId, sockId] of this.riderSockets.entries()) {
      if (sockId === client.id) {
        this.riderSockets.delete(riderId);
        break;
      }
    }

    if (disconnectedDriverId) {
      if (this.driverRepository) {
        await this.driverRepository
          .update({ uuid: disconnectedDriverId }, { is_online: false })
          .catch(() => {});
        await this.broadcastNearbyDrivers();
      }
      for (const ride of this.activeRides.values()) {
        if (
          ride.status === RideStatus.REQUESTED &&
          ride.offeredDriverId === disconnectedDriverId
        ) {
          ride.declinedDriverIds = Array.from(
            new Set([...(ride.declinedDriverIds || []), disconnectedDriverId]),
          );
          ride.offeredDriverId = undefined;
          await this.offerRideToNextDriverOrCancel(
            ride,
            'Driver went offline. Please book a new ride.',
          );
        }
      }
    }
  }

  private pollLiveLocations() {
    if (!this.server) return;

    for (const [rideId, ride] of this.activeRides.entries()) {
      const isLive =
        ride.status === RideStatus.ACCEPTED ||
        ride.status === RideStatus.ARRIVING ||
        ride.status === RideStatus.IN_PROGRESS;

      if (!isLive) continue;

      if (ride.driverId && this.driverSockets.has(ride.driverId)) {
        const driverSocketId = this.driverSockets.get(ride.driverId);
        this.server.to(driverSocketId!).emit('request-live-location', {
          rideId,
          status: ride.status,
          intervalMs: 5000,
          timestamp: Date.now(),
        });
      }

      if (ride.driverLocation) {
        this.server.to(`ride_${rideId}`).emit('location-updated', {
          driverId: ride.driverId,
          rideId,
          lat: ride.driverLocation.lat,
          lng: ride.driverLocation.lng,
          heading: ride.driverLocation.heading ?? 0,
          speed: ride.driverLocation.speed ?? 35,
          timestamp: Date.now(),
        });
      }
    }
  }

  private calculateDistanceKm(
    lat1: number,
    lng1: number,
    lat2: number,
    lng2: number,
  ): number {
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLng = ((lng2 - lng1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLng / 2) *
        Math.sin(dLng / 2);
    return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
  }

  private emitToRideParticipants(
    rideId: string,
    ride: ActiveRideState | undefined,
    event: string,
    payload: unknown,
  ) {
    this.server.to(`ride_${rideId}`).emit(event, payload);
    const targetedSockets = new Set<string>();
    if (ride?.riderId) {
      const riderSocketId = this.riderSockets.get(ride.riderId);
      if (riderSocketId) targetedSockets.add(riderSocketId);
    }
    if (ride?.driverId) {
      const driverSocketId = this.driverSockets.get(ride.driverId);
      if (driverSocketId) targetedSockets.add(driverSocketId);
    }
    for (const sockId of targetedSockets) {
      const sock = this.server.sockets.sockets.get(sockId);
      if (sock && !sock.rooms.has(`ride_${rideId}`)) {
        sock.emit(event, payload);
      }
    }
  }

  private async broadcastNearbyDrivers() {
    if (!this.driverRepository || !this.server) return;
    const updatedList = await this.driverRepository
      .findNearbyDrivers(30.7333, 76.7794, 50)
      .catch(() => []);
    this.server.emit('nearby-drivers-list', updatedList);
  }

  private isDriverBusy(driverId: string): boolean {
    for (const ride of this.activeRides.values()) {
      if (
        ride.driverId === driverId &&
        (ride.status === RideStatus.ACCEPTED ||
          ride.status === RideStatus.ARRIVING ||
          ride.status === RideStatus.IN_PROGRESS)
      ) {
        return true;
      }
    }
    return false;
  }

  private async findConnectedMatchingDriver(
    pickupCoords: { lat: number; lng: number },
    cabType: string,
    excludedIds: Set<string>,
  ) {
    const requestedCab = (cabType || 'Sedan').trim().toLowerCase();
    const candidates: Array<{
      driverId: string;
      socketId: string;
      driverName: string;
      driverPhone: string;
      vehicleModel: string;
      vehiclePlate: string;
      driverRating: number;
      lat: number;
      lng: number;
      distanceKm: number;
    }> = [];

    for (const [driverId, entry] of this.onlineDrivers.entries()) {
      if (excludedIds.has(driverId)) continue;
      if (this.isDriverBusy(driverId)) continue;
      const socketId = this.driverSockets.get(driverId) || entry.socketId;
      if (!socketId || !this.server.sockets.sockets.has(socketId)) continue;

      const driver = this.driverRepository
        ? await this.driverRepository.findDriver(driverId).catch(() => null)
        : null;
      if (!driver || !driver.is_online) continue;

      const driverCab = (driver.vehicle?.cab_type || 'Sedan')
        .trim()
        .toLowerCase();
      if (driverCab !== requestedCab) continue;

      const lat =
        entry.location?.lat ?? Number(driver.current_latitude || 30.7333);
      const lng =
        entry.location?.lng ?? Number(driver.current_longitude || 76.7794);

      candidates.push({
        driverId,
        socketId,
        driverName: driver.user
          ? `${driver.user.first_name} ${driver.user.last_name}`.trim()
          : 'Captain',
        driverPhone: driver.user?.phone || '',
        vehicleModel: driver.vehicle?.model || '',
        vehiclePlate: driver.vehicle?.plate_number || '',
        driverRating: Number(driver.rating) || 4.85,
        lat,
        lng,
        distanceKm: this.calculateDistanceKm(
          pickupCoords.lat,
          pickupCoords.lng,
          lat,
          lng,
        ),
      });
    }

    candidates.sort((a, b) => a.distanceKm - b.distanceKm);
    return candidates[0] || null;
  }

  private async offerRideToNextDriverOrCancel(
    ride: ActiveRideState,
    declineReason: string,
  ) {
    const excluded = new Set(ride.declinedDriverIds || []);
    const nextMatch = await this.findConnectedMatchingDriver(
      ride.pickupCoords,
      ride.cabType,
      excluded,
    );

    if (nextMatch) {
      ride.offeredDriverId = nextMatch.driverId;
      ride.driverId = nextMatch.driverId;
      ride.driverName = nextMatch.driverName;
      ride.driverPhone = nextMatch.driverPhone;
      ride.vehicleModel = nextMatch.vehicleModel;
      ride.vehiclePlate = nextMatch.vehiclePlate;
      ride.driverRating = nextMatch.driverRating;
      ride.driverLocation = { lat: nextMatch.lat, lng: nextMatch.lng };

      this.server.to(nextMatch.socketId).emit('incoming-ride-request', {
        rideId: ride.id,
        fare: ride.fare,
        distance: '4.8 km',
        duration: '12 min',
        passengerName: ride.riderName,
        passengerRating: 4.9,
        passengerPhone: ride.riderPhone || '',
        pickup: ride.pickupAddress,
        dropoff: ride.dropoffAddress,
        pickupCoords: ride.pickupCoords,
        dropoffCoords: ride.dropoffCoords,
        cabType: ride.cabType,
      });
      return { reassigned: true, driverId: nextMatch.driverId };
    }

    ride.status = RideStatus.CANCELLED;
    ride.offeredDriverId = undefined;
    ride.driverId = undefined;

    if (this.rideRepository) {
      await this.rideRepository
        .update(
          { uuid: ride.id },
          {
            status: RideStatus.CANCELLED,
            driver_id: null,
            cancelled_at: new Date().toISOString(),
          },
        )
        .catch(() => {});
    }

    const payload = {
      rideId: ride.id,
      status: RideStatus.CANCELLED,
      reason: declineReason,
      cancelledBy: 'driver',
    };
    this.emitToRideParticipants(ride.id, ride, 'ride-declined', payload);
    return { reassigned: false };
  }

  @SubscribeMessage('driver-toggle-online')
  async handleDriverToggleOnline(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { driverId: string; isOnline: boolean },
  ) {
    if (this.driverRepository && data?.driverId) {
      await this.driverRepository
        .update({ uuid: data.driverId }, { is_online: !!data.isOnline })
        .catch((err) =>
          this.logger.warn(`Driver online status update failed: ${err.message}`),
        );
    }

    if (data?.driverId) {
      if (data.isOnline) {
        this.onlineDrivers.set(data.driverId, {
          socketId: client.id,
          status: 'online',
        });
      } else {
        this.onlineDrivers.delete(data.driverId);
      }
    }

    this.server.emit('driver-status-changed', {
      driverId: data?.driverId,
      isOnline: !!data?.isOnline,
    });

    if (this.driverRepository) {
      const updatedList = await this.driverRepository
        .findNearbyDrivers(30.7333, 76.7794, 20)
        .catch(() => []);
      this.server.emit('nearby-drivers-list', updatedList);
    }

    return { success: true, isOnline: !!data?.isOnline };
  }

  @SubscribeMessage('get-nearby-drivers')
  async handleGetNearbyDrivers(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    data: { lat: number; lng: number; cabType?: string; radiusKm?: number },
  ) {
    const lat = Number(data?.lat) || 30.7333;
    const lng = Number(data?.lng) || 76.7794;
    const nearbyDrivers = this.driverRepository
      ? await this.driverRepository.findNearbyDrivers(
          lat,
          lng,
          data?.radiusKm || 12,
          data?.cabType,
        )
      : [];

    client.emit('nearby-drivers-list', nearbyDrivers);
    return nearbyDrivers;
  }

  @SubscribeMessage('get-ride-history')
  async handleGetRideHistory(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { riderId?: string; driverId?: string },
  ) {
    if (!this.rideRepository || (!data?.riderId && !data?.driverId)) return [];

    const where = data.driverId
      ? { driver_id: data.driverId }
      : { rider_id: data.riderId };

    const rides = await this.rideRepository.find({
      where,
      relations: {
        rider: true,
        driver: {
          user: true,
          vehicle: true,
        },
      },
      order: { id: 'DESC' },
      take: 20,
    });

    const formatted = rides.map((r) => ({
      id: r.uuid,
      cabType: r.driver?.vehicle?.cab_type || 'Sedan',
      price: Number(r.fare) || 0,
      pickup: r.pickup_address,
      dropoff: r.dropoff_address,
      date: r.created_at
        ? new Date(r.created_at).toLocaleDateString('en-IN', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
          })
        : '',
      time: r.created_at
        ? new Date(r.created_at).toLocaleTimeString('en-IN', {
            hour: '2-digit',
            minute: '2-digit',
          })
        : '',
      paymentMethod: 'UPI',
      status:
        r.status === RideStatus.COMPLETED
          ? 'Completed'
          : r.status === RideStatus.CANCELLED
          ? 'Cancelled'
          : 'In Progress',
      passengerName: r.rider
        ? `${r.rider.first_name} ${r.rider.last_name}`.trim()
        : '',
      driverName: r.driver?.user
        ? `${r.driver.user.first_name} ${r.driver.user.last_name}`.trim()
        : '',
      driverRating: Number(r.driver?.rating) || 4.85,
      vehicleModel: r.driver?.vehicle?.model || '',
      vehicleNumber: r.driver?.vehicle?.plate_number || '',
      otp: r.otp || '',
    }));

    client.emit('ride-history', formatted);
    return formatted;
  }

  @SubscribeMessage('register')
  async handleRegister(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    data: {
      userId: string;
      role: 'rider' | 'driver';
      name?: string;
      isOnline?: boolean;
    },
  ) {
    if (!data?.userId) return;

    if (data.role === 'driver') {
      this.driverSockets.set(data.userId, client.id);
      client.join('drivers_channel');
      const shouldBeOnline = data.isOnline !== false;
      if (shouldBeOnline) {
        const existing = this.onlineDrivers.get(data.userId);
        this.onlineDrivers.set(data.userId, {
          socketId: client.id,
          location: existing?.location,
          status: 'online',
        });
      } else {
        this.onlineDrivers.delete(data.userId);
      }
      if (this.driverRepository) {
        await this.driverRepository
          .update({ uuid: data.userId }, { is_online: shouldBeOnline })
          .catch(() => {});
        await this.broadcastNearbyDrivers();
      }
    } else {
      this.riderSockets.set(data.userId, client.id);
      client.join('riders_channel');
    }

    client.emit('registered', {
      success: true,
      role: data.role,
      userId: data.userId,
    });
  }

  @SubscribeMessage('join-ride')
  handleJoinRide(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { rideId: string },
  ) {
    if (!data?.rideId) return;
    const room = `ride_${data.rideId}`;
    client.join(room);

    const existingRide = this.activeRides.get(data.rideId);
    if (existingRide) {
      client.emit('ride-state-sync', existingRide);
    }

    const chatHistory = this.chatHistories.get(data.rideId) || [];
    client.emit('chat-history', chatHistory);
  }

  @SubscribeMessage('request-ride')
  async handleRequestRide(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: RideRequestPayload,
  ) {
    if (!data?.riderId) {
      return { success: false, message: 'Rider authentication required' };
    }

    const rideId = data.rideId || `BK-${Math.floor(1000 + Math.random() * 9000)}`;
    const existingDbRide = this.rideRepository
      ? await this.rideRepository.findOne({ where: { uuid: rideId } }).catch(() => null)
      : null;

    const riderUser = this.userRepository
      ? await this.userRepository.findByUuid(data.riderId).catch(() => null)
      : null;

    const resolvedRiderName = riderUser
      ? `${riderUser.first_name || ''} ${riderUser.last_name || ''}`.trim() ||
        data.riderName
      : data.riderName;
    const resolvedRiderPhone = riderUser?.phone || data.riderPhone || '';

    this.riderSockets.set(data.riderId, client.id);
    client.join('riders_channel');

    const match = await this.findConnectedMatchingDriver(
      data.pickupCoords,
      data.cabType,
      new Set(),
    );

    if (!match) {
      if (existingDbRide && this.rideRepository) {
        await this.rideRepository
          .update(
            { uuid: rideId },
            {
              status: RideStatus.CANCELLED,
              driver_id: null,
              cancelled_at: new Date().toISOString(),
            },
          )
          .catch(() => {});
      }

      const reason = `No ${data.cabType} driver is currently online. Please try another ride type or check back shortly.`;
      client.emit('no-drivers-available', {
        rideId,
        status: RideStatus.CANCELLED,
        reason,
      });
      return { success: false, rideId, message: reason };
    }

    const otp =
      existingDbRide?.otp || Math.floor(1000 + Math.random() * 9000).toString();

    const rideState: ActiveRideState = {
      id: rideId,
      riderId: data.riderId,
      riderName: resolvedRiderName,
      riderPhone: resolvedRiderPhone,
      driverId: match.driverId,
      driverName: match.driverName,
      driverPhone: match.driverPhone,
      vehicleModel: match.vehicleModel,
      vehiclePlate: match.vehiclePlate,
      driverRating: match.driverRating,
      pickupAddress: data.pickupAddress,
      pickupCoords: data.pickupCoords,
      dropoffAddress: data.dropoffAddress,
      dropoffCoords: data.dropoffCoords,
      fare: data.fare,
      cabType: data.cabType,
      status: RideStatus.REQUESTED,
      otp,
      driverLocation: { lat: match.lat, lng: match.lng },
      offeredDriverId: match.driverId,
      declinedDriverIds: [],
      createdAt: Date.now(),
    };

    this.activeRides.set(rideId, rideState);
    client.join(`ride_${rideId}`);

    if (!existingDbRide && this.rideRepository) {
      await this.rideRepository
        .save({
          uuid: rideId,
          rider_id: data.riderId,
          driver_id: match.driverId,
          pickup_address: data.pickupAddress,
          pickup_latitude: String(data.pickupCoords.lat),
          pickup_longitude: String(data.pickupCoords.lng),
          dropoff_address: data.dropoffAddress,
          dropoff_latitude: String(data.dropoffCoords.lat),
          dropoff_longitude: String(data.dropoffCoords.lng),
          distance: data.distance || '4.5',
          fare: String(data.fare),
          status: RideStatus.REQUESTED,
          otp,
        })
        .catch((err) =>
          this.logger.warn(`Ride persistence failed: ${err.message}`),
        );
    }

    client.emit('ride-created', {
      rideId,
      status: RideStatus.REQUESTED,
      otp,
      message: 'Searching for nearby drivers...',
    });

    this.server.to(match.socketId).emit('incoming-ride-request', {
      rideId,
      fare: data.fare,
      distance: data.distance || '4.8 km',
      duration: data.duration || '12 min',
      passengerName: resolvedRiderName,
      passengerRating: 4.9,
      passengerPhone: resolvedRiderPhone,
      pickup: data.pickupAddress,
      dropoff: data.dropoffAddress,
      pickupCoords: data.pickupCoords,
      dropoffCoords: data.dropoffCoords,
      cabType: data.cabType,
    });

    return { success: true, rideId, otp };
  }

  @SubscribeMessage('fast-match')
  async handleFastMatch(@MessageBody() data: { rideId: string }) {
    const ride = this.activeRides.get(data?.rideId);
    if (!ride || ride.status !== RideStatus.REQUESTED) {
      return { success: false, message: 'Ride is no longer active' };
    }

    const match = await this.findConnectedMatchingDriver(
      ride.pickupCoords,
      ride.cabType,
      new Set(ride.declinedDriverIds || []),
    );

    if (!match) {
      await this.offerRideToNextDriverOrCancel(
        ride,
        `No ${ride.cabType} driver is currently online. Please book a new ride.`,
      );
      return { success: false, message: 'No matching online driver available' };
    }

    ride.offeredDriverId = match.driverId;
    this.server.to(match.socketId).emit('incoming-ride-request', {
      rideId: ride.id,
      fare: ride.fare,
      distance: '4.8 km',
      duration: '12 min',
      passengerName: ride.riderName,
      passengerRating: 4.9,
      passengerPhone: ride.riderPhone || '',
      pickup: ride.pickupAddress,
      dropoff: ride.dropoffAddress,
      pickupCoords: ride.pickupCoords,
      dropoffCoords: ride.dropoffCoords,
      cabType: ride.cabType,
    });

    return { success: true, driverId: match.driverId };
  }

  @SubscribeMessage('decline-ride')
  async handleDeclineRide(
    @MessageBody() data: { rideId: string; driverId: string; reason?: string },
  ) {
    const ride = this.activeRides.get(data?.rideId);
    if (!ride || ride.status !== RideStatus.REQUESTED) {
      return { success: false, message: 'Ride is no longer pending' };
    }

    ride.declinedDriverIds = Array.from(
      new Set([...(ride.declinedDriverIds || []), data.driverId].filter(Boolean)),
    );
    ride.offeredDriverId = undefined;

    const result = await this.offerRideToNextDriverOrCancel(
      ride,
      data.reason || 'Driver declined your ride. Please book a new ride.',
    );

    return { success: true, ...result };
  }

  public async dispatchDriverAcceptance(
    data: AcceptRidePayload,
    client?: Socket,
  ) {
    let ride = this.activeRides.get(data.rideId);
    if (ride && ride.status !== RideStatus.REQUESTED) {
      return { success: false, message: 'Ride is no longer available' };
    }

    if (!ride) {
      const dbRide = this.rideRepository
        ? await this.rideRepository.findOne({ where: { uuid: data.rideId } }).catch(() => null)
        : null;
      if (
        dbRide &&
        (dbRide.status === RideStatus.CANCELLED ||
          dbRide.status === RideStatus.COMPLETED)
      ) {
        return { success: false, message: 'Ride is no longer available' };
      }

      ride = {
        id: data.rideId,
        riderId: dbRide?.rider_id || '',
        riderName: 'Passenger',
        pickupAddress: dbRide?.pickup_address || '',
        pickupCoords: {
          lat: Number(dbRide?.pickup_latitude) || 30.7333,
          lng: Number(dbRide?.pickup_longitude) || 76.7794,
        },
        dropoffAddress: dbRide?.dropoff_address || '',
        dropoffCoords: {
          lat: Number(dbRide?.dropoff_latitude) || 30.7055,
          lng: Number(dbRide?.dropoff_longitude) || 76.8013,
        },
        fare: Number(dbRide?.fare) || 0,
        cabType: 'Sedan',
        status: RideStatus.ACCEPTED,
        otp: dbRide?.otp || Math.floor(1000 + Math.random() * 9000).toString(),
        createdAt: Date.now(),
      };
      this.activeRides.set(data.rideId, ride);
    }

    let driverLat = data.lat ?? ride.driverLocation?.lat;
    let driverLng = data.lng ?? ride.driverLocation?.lng;

    if ((driverLat === undefined || driverLng === undefined) && this.driverRepository && data.driverId) {
      const dbDriver = await this.driverRepository.findDriver(data.driverId).catch(() => null);
      if (dbDriver?.current_latitude && dbDriver?.current_longitude) {
        driverLat = Number(dbDriver.current_latitude);
        driverLng = Number(dbDriver.current_longitude);
      }
    }

    ride.status = RideStatus.ACCEPTED;
    ride.driverId = data.driverId;
    ride.driverName = data.driverName;
    ride.driverPhone = data.phone || '';
    ride.driverRating = data.driverRating || 4.85;
    ride.vehicleModel = data.vehicleModel || '';
    ride.vehiclePlate = data.vehiclePlate || '';
    if (driverLat !== undefined && driverLng !== undefined) {
      ride.driverLocation = { lat: driverLat, lng: driverLng };
    }

    if (client) {
      client.join(`ride_${data.rideId}`);
    }

    if (this.rideRepository) {
      await this.rideRepository
        .update(
          { uuid: data.rideId },
          {
            driver_id: data.driverId,
            status: RideStatus.ACCEPTED,
            accepted_at: new Date().toISOString(),
          },
        )
        .catch(() => {});
    }

    const payload = {
      rideId: data.rideId,
      status: RideStatus.ACCEPTED,
      driver: {
        driverId: ride.driverId,
        name: ride.driverName,
        rating: ride.driverRating,
        rides: 124,
        vehicleModel: ride.vehicleModel,
        vehiclePlate: ride.vehiclePlate,
        avatar: data.avatar || '/amit-driver.jpg',
        phone: ride.driverPhone,
        etaMinutes: data.etaMinutes || 3,
        distanceKm: 1.2,
        lat: ride.driverLocation?.lat,
        lng: ride.driverLocation?.lng,
      },
      otp: ride.otp,
    };

    this.emitToRideParticipants(data.rideId, ride, 'ride-accepted', payload);

    return { success: true, otp: ride.otp, driver: payload.driver };
  }

  @SubscribeMessage('accept-ride')
  async handleAcceptRide(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: AcceptRidePayload,
  ) {
    return this.dispatchDriverAcceptance(data, client);
  }

  @SubscribeMessage('update-location')
  async handleUpdateLocation(@MessageBody() data: LocationPayload) {
    if (!data?.lat || !data?.lng) return;

    if (data.driverId && this.onlineDrivers.has(data.driverId)) {
      const current = this.onlineDrivers.get(data.driverId)!;
      current.location = { lat: data.lat, lng: data.lng };
    }

    if (data.rideId && this.activeRides.has(data.rideId)) {
      const ride = this.activeRides.get(data.rideId)!;
      ride.driverLocation = {
        lat: data.lat,
        lng: data.lng,
        heading: data.heading,
        speed: data.speed,
      };

      this.emitToRideParticipants(data.rideId, ride, 'location-updated', {
        driverId: data.driverId,
        rideId: data.rideId,
        lat: data.lat,
        lng: data.lng,
        heading: data.heading ?? 0,
        speed: data.speed ?? 30,
        timestamp: data.timestamp || Date.now(),
      });
    }

    if (data.driverId && this.driverRepository) {
      await this.driverRepository
        .update(
          { uuid: data.driverId },
          {
            current_latitude: String(data.lat),
            current_longitude: String(data.lng),
          },
        )
        .catch(() => {});
    }

    return { success: true, timestamp: Date.now() };
  }

  @SubscribeMessage('verify-otp')
  async handleVerifyOtp(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { rideId: string; otp: string; driverId?: string },
  ) {
    const ride = this.activeRides.get(data.rideId);
    const dbRide =
      !ride && this.rideRepository
        ? await this.rideRepository.findOne({ where: { uuid: data.rideId } }).catch(() => null)
        : null;

    const expectedOtp = ride?.otp || dbRide?.otp;

    if (expectedOtp && data.otp?.trim() === expectedOtp.trim()) {
      if (ride) {
        ride.status = RideStatus.IN_PROGRESS;
      }

      if (this.rideRepository) {
        await this.rideRepository
          .update(
            { uuid: data.rideId },
            {
              status: RideStatus.IN_PROGRESS,
              started_at: new Date().toISOString(),
            },
          )
          .catch(() => {});
      }

      const response = {
        success: true,
        rideId: data.rideId,
        status: RideStatus.IN_PROGRESS,
        message: 'OTP verified successfully',
      };

      this.emitToRideParticipants(data.rideId, ride, 'trip-started', response);

      return response;
    }

    const errorResponse = {
      success: false,
      message: 'Invalid OTP code',
    };
    client.emit('otp-error', errorResponse);
    return errorResponse;
  }

  @SubscribeMessage('send-message')
  handleSendMessage(@MessageBody() data: ChatMessagePayload) {
    const message: ChatMessagePayload = {
      id: data.id || `MSG-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      rideId: data.rideId,
      senderId: data.senderId,
      senderName: data.senderName,
      senderRole: data.senderRole,
      text: data.text,
      timestamp: new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      }),
    };

    if (!this.chatHistories.has(data.rideId)) {
      this.chatHistories.set(data.rideId, []);
    }
    this.chatHistories.get(data.rideId)!.push(message);

    const ride = this.activeRides.get(data.rideId);
    this.emitToRideParticipants(data.rideId, ride, 'receive-message', message);

    return { success: true, message };
  }

  @SubscribeMessage('complete-trip')
  async handleCompleteTrip(
    @MessageBody() data: { rideId: string; fare?: number; driverId?: string },
  ) {
    const ride = this.activeRides.get(data.rideId);
    if (ride) {
      ride.status = RideStatus.COMPLETED;
    }

    if (this.rideRepository) {
      await this.rideRepository
        .update(
          { uuid: data.rideId },
          {
            status: RideStatus.COMPLETED,
            completed_at: new Date().toISOString(),
          },
        )
        .catch(() => {});
    }

    if (this.driverRepository && data.driverId) {
      await this.driverRepository
        .increment({ uuid: data.driverId }, 'total_rides', 1)
        .catch(() => {});
    }

    const payload = {
      rideId: data.rideId,
      status: RideStatus.COMPLETED,
      fare: data.fare || ride?.fare || 0,
      timestamp: Date.now(),
    };

    this.emitToRideParticipants(data.rideId, ride, 'trip-completed', payload);

    return { success: true };
  }

  @SubscribeMessage('cancel-ride')
  async handleCancelRide(
    @MessageBody()
    data: { rideId: string; reason?: string; cancelledBy?: 'rider' | 'driver' },
  ) {
    const ride = this.activeRides.get(data.rideId);
    if (ride) {
      ride.status = RideStatus.CANCELLED;
    }

    if (this.rideRepository) {
      await this.rideRepository
        .update(
          { uuid: data.rideId },
          {
            status: RideStatus.CANCELLED,
            cancelled_at: new Date().toISOString(),
          },
        )
        .catch(() => {});
    }

    const payload = {
      rideId: data.rideId,
      status: RideStatus.CANCELLED,
      reason: data.reason || 'Cancelled by user',
      cancelledBy: data.cancelledBy || 'rider',
    };

    this.emitToRideParticipants(data.rideId, ride, 'ride-cancelled', payload);

    return { success: true };
  }
}
