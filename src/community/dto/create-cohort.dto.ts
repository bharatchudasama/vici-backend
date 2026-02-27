import { IsString, IsOptional, IsIn, IsBoolean, IsInt, Min, Max, MinLength, MaxLength } from 'class-validator';

export class CreateCohortDto {
  @IsString()
  @MinLength(3)
  @MaxLength(100)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  purpose?: string;

  @IsOptional()
  @IsString()
  domain?: string;

  @IsOptional()
  @IsIn(['open', 'request', 'invite'])
  join_mode?: 'open' | 'request' | 'invite';

  @IsOptional()
  @IsBoolean()
  is_private?: boolean;

  @IsOptional()
  @IsInt()
  @Min(2)
  @Max(100000)
  max_members?: number;
}

export class JoinByCodeDto {
  @IsString()
  @MinLength(1)
  invite_code!: string;
}

export class PostMessageDto {
  @IsString()
  @MinLength(1)
  @MaxLength(10000)
  content!: string;
}

export class JoinRequestDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  message?: string;
}
