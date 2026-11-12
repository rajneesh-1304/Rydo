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

  handleDisconnect(client: Socket) {
    for (const [driverId, sockId] of this.driverSockets.entries()) {
      if (sockId === client.id) {
        this.driverSockets.delete(driverId);
        this.onlineDrivers.delete(driverId);
        break;
      }
    }
    for (const [riderId, sockId] of this.riderSockets.entries()) {
      if (sockId === client.id) {
        this.riderSockets.delete(riderId);
        break;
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

  private async resolveNearestDriverProfile(
    lat: number,
    lng: number,
    cabType?: string,
  ) {
    const closestDriver = this.driverRepository
      ? await this.driverRepository.findNearestDriver(lat, lng, cabType)
      : null;

    const driverLat = closestDriver?.current_latitude
      ? Number(closestDriver.current_latitude)
      : 30.7425;
    const driverLng = closestDriver?.current_longitude
      ? Number(closestDriver.current_longitude)
      : 76.7675;

    return {
      driverId: closestDriver?.uuid || 'd-amit-124',
      driverName: closestDriver?.user
        ? `${closestDriver.user.first_name} ${closestDriver.user.last_name}`
        : 'Captain',
      driverPhone: closestDriver?.user?.phone || '+91 98123 45678',
      vehicleModel: closestDriver?.vehicle?.model || 'Maruti Suzuki Swift',
      vehiclePlate: closestDriver?.vehicle?.plate_number || 'PB 01 AB 1234',
      driverRating: Number(closestDriver?.rating) || 4.85,
      lat: driverLat,
      lng: driverLng,
    };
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
  handleRegister(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    data: { userId: string; role: 'rider' | 'driver'; name?: string },
  ) {
    if (!data?.userId) return;

    if (data.role === 'driver') {
      this.driverSockets.set(data.userId, client.id);
      this.onlineDrivers.set(data.userId, {
        socketId: client.id,
        status: 'online',
      });
      client.join('drivers_channel');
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
    const rideId = data.rideId || `BK-${Math.floor(1000 + Math.random() * 9000)}`;
    const existingDbRide = this.rideRepository
      ? await this.rideRepository.findOne({ where: { uuid: rideId } }).catch(() => null)
      : null;

    const otp =
      existingDbRide?.otp || Math.floor(1000 + Math.random() * 9000).toString();

    const driverInfo = await this.resolveNearestDriverProfile(
      data.pickupCoords.lat,
      data.pickupCoords.lng,
      data.cabType,
    );

    const dbRiderId = data.riderId || 'u-rajneesh-38';

    const rideState: ActiveRideState = {
      id: rideId,
      riderId: dbRiderId,
      riderName: data.riderName,
      riderPhone: data.riderPhone || '+91 98765 12340',
      driverId: driverInfo.driverId,
      driverName: driverInfo.driverName,
      driverPhone: driverInfo.driverPhone,
      vehicleModel: driverInfo.vehicleModel,
      vehiclePlate: driverInfo.vehiclePlate,
      driverRating: driverInfo.driverRating,
      pickupAddress: data.pickupAddress,
      pickupCoords: data.pickupCoords,
      dropoffAddress: data.dropoffAddress,
      dropoffCoords: data.dropoffCoords,
      fare: data.fare,
      cabType: data.cabType,
      status: RideStatus.REQUESTED,
      otp,
      driverLocation: { lat: driverInfo.lat, lng: driverInfo.lng },
      createdAt: Date.now(),
    };

    this.activeRides.set(rideId, rideState);
    client.join(`ride_${rideId}`);

    if (!existingDbRide && this.rideRepository) {
      if (this.userRepository) {
        const riderUser = await this.userRepository
          .findByUuid(dbRiderId)
          .catch(() => null);
        if (!riderUser) {
          const newUser = this.userRepository.create({
            uuid: dbRiderId,
            first_name: data.riderName?.split(' ')[0] || 'Rider',
            last_name: data.riderName?.split(' ').slice(1).join(' ') || 'User',
            email: `${dbRiderId}@taxii.in`,
            phone: data.riderPhone || '+91 98765 12340',
            is_verified: true,
          });
          await this.userRepository.saveUser(newUser).catch(() => {});
        }
      }

      await this.rideRepository
        .save({
          uuid: rideId,
          rider_id: dbRiderId,
          driver_id: driverInfo.driverId,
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

    const incomingData = {
      rideId,
      fare: data.fare,
      distance: data.distance || '4.8 km',
      duration: data.duration || '12 min',
      passengerName: data.riderName,
      passengerRating: 4.9,
      passengerPhone: data.riderPhone || '+91 98765 12340',
      pickup: data.pickupAddress,
      dropoff: data.dropoffAddress,
      pickupCoords: data.pickupCoords,
      dropoffCoords: data.dropoffCoords,
      cabType: data.cabType,
    };

    this.server.to('drivers_channel').emit('incoming-ride-request', incomingData);
    this.server.emit('incoming-ride-request', incomingData);

    setTimeout(async () => {
      const current = this.activeRides.get(rideId);
      if (current && current.status === RideStatus.REQUESTED) {
        await this.dispatchDriverAcceptance({
          rideId,
          driverId: driverInfo.driverId,
          driverName: driverInfo.driverName,
          driverRating: driverInfo.driverRating,
          vehicleModel: driverInfo.vehicleModel,
          vehiclePlate: driverInfo.vehiclePlate,
          phone: driverInfo.driverPhone,
          avatar: '/amit-driver.jpg',
          etaMinutes: 3,
          lat: driverInfo.lat,
          lng: driverInfo.lng,
        });
      }
    }, 2800);

    return { success: true, rideId, otp };
  }

  @SubscribeMessage('fast-match')
  async handleFastMatch(@MessageBody() data: { rideId: string }) {
    const ride = this.activeRides.get(data?.rideId);
    if (!ride) return { success: false, message: 'Ride not found' };

    const driverInfo = await this.resolveNearestDriverProfile(
      ride.pickupCoords.lat,
      ride.pickupCoords.lng,
      ride.cabType,
    );

    return this.dispatchDriverAcceptance({
      rideId: data.rideId,
      driverId: driverInfo.driverId,
      driverName: driverInfo.driverName,
      driverRating: driverInfo.driverRating,
      vehicleModel: driverInfo.vehicleModel,
      vehiclePlate: driverInfo.vehiclePlate,
      phone: driverInfo.driverPhone,
      avatar: '/amit-driver.jpg',
      etaMinutes: 3,
      lat: driverInfo.lat,
      lng: driverInfo.lng,
    });
  }

  public async dispatchDriverAcceptance(
    data: AcceptRidePayload,
    client?: Socket,
  ) {
    let ride = this.activeRides.get(data.rideId);
    if (!ride) {
      const dbRide = this.rideRepository
        ? await this.rideRepository.findOne({ where: { uuid: data.rideId } }).catch(() => null)
        : null;

      ride = {
        id: data.rideId,
        riderId: dbRide?.rider_id || 'u-rajneesh-38',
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

    this.server.to(`ride_${data.rideId}`).emit('ride-accepted', payload);
    this.server.emit('ride-accepted', payload);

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

    if (data.rideId && this.activeRides.has(data.rideId)) {
      const ride = this.activeRides.get(data.rideId)!;
      ride.driverLocation = {
        lat: data.lat,
        lng: data.lng,
        heading: data.heading,
        speed: data.speed,
      };

      this.server.to(`ride_${data.rideId}`).emit('location-updated', {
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

      this.server.to(`ride_${data.rideId}`).emit('trip-started', response);
      this.server.emit('trip-started', response);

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

    this.server.to(`ride_${data.rideId}`).emit('receive-message', message);
    this.server.emit('receive-message', message);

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

    this.server.to(`ride_${data.rideId}`).emit('trip-completed', payload);
    this.server.emit('trip-completed', payload);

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

    this.server.to(`ride_${data.rideId}`).emit('ride-cancelled', payload);
    this.server.emit('ride-cancelled', payload);

    return { success: true };
  }
}
