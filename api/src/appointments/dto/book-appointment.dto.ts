import {
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';

export class BookAppointmentDto {
  @IsUUID()
  sessionId: string;

  @IsString()
  @Matches(/^\d{2}:\d{2}(:\d{2})?$/, {
    message: 'slotTime must be in HH:MM or HH:MM:SS format',
  })
  slotTime: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  patientPhone?: string;
}
