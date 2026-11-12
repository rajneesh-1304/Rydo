import { Controller, HttpStatus, Param, Patch, Res } from '@nestjs/common';
import type { Response } from 'express';
import { CompleteRideHandler } from './complete-ride.service';
import { CompleteRideCommand } from './complete-ride.command';

@Controller('rides')
export class CompleteRideController {
  constructor(private readonly handler: CompleteRideHandler) {}

  @Patch(':uuid/complete')
  async handle(
    @Param('uuid') uuid: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const command = new CompleteRideCommand(uuid);
    const ride = await this.handler.handle(command);
    return res.status(HttpStatus.OK).json({
      statusCode: HttpStatus.OK,
      message: 'Ride completed successfully',
      data: ride,
    });
  }
}

