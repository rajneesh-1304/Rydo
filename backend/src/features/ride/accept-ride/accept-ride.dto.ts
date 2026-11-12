import { IsNotEmpty, IsString } from 'class-validator';

export class AcceptRideDto {
  @IsString()
  @IsNotEmpty()
  driver_id: string;
}

