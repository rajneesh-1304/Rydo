import { Injectable, NotFoundException } from '@nestjs/common';
import { RideRepository } from '../../../infrastructure/repositories/ride.repository';
import { DriverRepository } from '../../../infrastructure/repositories/driver.repository';
import { CompleteRideCommand } from './complete-ride.command';
import { RideStatus } from '../../../domain/rides/ride-status.enum';

@Injectable()
export class CompleteRideHandler {
  constructor(
    private readonly rideRepository: RideRepository,
    private readonly driverRepository: DriverRepository,
  ) {}

  public async handle(command: CompleteRideCommand) {
    const ride = await this.rideRepository.findRide(command.rideUuid);
    if (!ride) {
      throw new NotFoundException(
        `Ride not found with identifier '${command.rideUuid}'`,
      );
    }

    if (ride.status !== RideStatus.COMPLETED) {
      ride.status = RideStatus.COMPLETED;
      ride.completed_at = new Date().toISOString();
      await this.rideRepository.saveRide(ride);

      if (ride.driver_id) {
        await this.driverRepository
          .increment({ uuid: ride.driver_id }, 'total_rides', 1)
          .catch(() => {});
      }
    }

    return ride;
  }
}

