import { Controller, Get, HttpStatus, Param, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { GetRideHandler } from './get-ride.service';
import { GetRideQuery } from './get-ride.query';

@Controller('rides')
export class GetRideController {
  constructor(private readonly handler: GetRideHandler) {}

  @Get()
  async getRides(
    @Query('riderId') riderId: string,
    @Query('driverId') driverId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    let rides;
    if (riderId) {
      rides = await this.handler.getRidesByRider(riderId);
    } else if (driverId) {
      rides = await this.handler.getRidesByDriver(driverId);
    } else {
      rides = await this.handler.getAllRides();
    }
    return res.status(HttpStatus.OK).json({
      statusCode: HttpStatus.OK,
      message: 'Rides retrieved successfully',
      data: rides,
    });
  }

  @Get(':uuid')
  async handle(
    @Param('uuid') uuid: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const query = new GetRideQuery(uuid);
    const ride = await this.handler.handle(query);
    return res.status(HttpStatus.OK).json({
      statusCode: HttpStatus.OK,
      message: 'Ride information retrieved successfully',
      data: ride,
    });
  }
}
