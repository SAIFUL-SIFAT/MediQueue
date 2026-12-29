import { IsInt, IsNotEmpty, IsString, Max, MaxLength, Min } from 'class-validator';

export class DelaySessionDto {
  @IsInt()
  @Min(1)
  @Max(240)
  delayMinutes: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason: string;

  @IsInt()
  @Min(1)
  version: number;
}
