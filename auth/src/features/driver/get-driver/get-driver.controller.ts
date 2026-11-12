import { Controller, Get, HttpStatus, Param, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { DriverGetHandler } from './get-driver.service';
import { DriverGetQuery } from './get-driver.query';

@Controller('drivers')
export class DriverGetController {
  constructor(private readonly handler: DriverGetHandler) { }

  @Get('nearby')
  async getNearby(
    @Query('lat') latStr: string,
    @Query('lng') lngStr: string,
    @Query('cabType') cabType: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const lat = Number(latStr) || 30.7333;
    const lng = Number(lngStr) || 76.7794;
    const drivers = await this.handler.getNearby(lat, lng, 15, cabType);
    return res.status(HttpStatus.OK).json({
      statusCode: HttpStatus.OK,
      message: 'Nearby drivers retrieved successfully',
      data: drivers,
    });
  }

  @Get(':uuid')
  async getOne(
    @Param('uuid') uuid: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const query = new DriverGetQuery(uuid);
    const driver = await this.handler.handle(query);
    return res.status(HttpStatus.OK).json({
      statusCode: HttpStatus.OK,
      message: 'Driver information retrieved successfully',
      data: driver,
    });
  }
}
