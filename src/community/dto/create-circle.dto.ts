import {
  IsString,
  IsOptional,
  IsArray,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateCircleDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  name?: string;

  @IsArray()
  @IsUUID('4', { each: true })
  member_ids!: string[];
}

export class SendMessageDto {
  @IsString()
  @MinLength(1)
  @MaxLength(10000)
  content!: string;
}

export class AddMemberDto {
  @IsUUID('4')
  user_id!: string;
}
