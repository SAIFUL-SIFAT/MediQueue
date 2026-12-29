import { IsInt, IsNotEmpty, IsString, MaxLength, Min } from 'class-validator';

export class CancelSessionDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason: string;

  @IsInt()
  @Min(1)
  version: number;
}
