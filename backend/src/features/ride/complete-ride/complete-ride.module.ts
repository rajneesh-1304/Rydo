import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Rides } from '../../../domain/rides/rides.entity';
import { Driver } from '../../../domain/driver/driver';
import { RideRepository } from '../../../infrastructure/repositories/ride.repository';
import { DriverRepository } from '../../../infrastructure/repositories/driver.repository';
import { CompleteRideController } from './complete-ride.controller';
import { CompleteRideHandler } from './complete-ride.service';

@Module({
  imports: [TypeOrmModule.forFeature([Rides, Driver])],
  controllers: [CompleteRideController],
  providers: [RideRepository, DriverRepository, CompleteRideHandler],
  exports: [CompleteRideHandler],
})
export class CompleteRideModule {}

