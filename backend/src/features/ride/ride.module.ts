import { Module } from '@nestjs/common';
import { RequestRideModule } from './request-ride/request-ride.module';
import { AcceptRideModule } from './accept-ride/accept-ride.module';
import { CancelRideModule } from './cancel-ride/cancel-ride.module';
import { CompleteRideModule } from './complete-ride/complete-ride.module';
import { GetRideModule } from './get-ride/get-ride.module';
import { RideWebsocketModule } from './websocket/ride-websocket.module';

@Module({
  imports: [
    RequestRideModule,
    AcceptRideModule,
    CancelRideModule,
    CompleteRideModule,
    GetRideModule,
    RideWebsocketModule,
  ],
  exports: [
    RequestRideModule,
    AcceptRideModule,
    CancelRideModule,
    CompleteRideModule,
    GetRideModule,
    RideWebsocketModule,
  ],
})
export class RideFeatureModule {}
