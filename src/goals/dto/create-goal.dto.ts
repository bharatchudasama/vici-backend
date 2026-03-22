import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsDateString,
  IsIn,
  MaxLength,
  MinLength,
} from 'class-validator';

const VALID_DOMAINS = [
  'ENGINEERING', 'ENTREPRENEURSHIP', 'CAREER', 'LEARNING', 'EXAM_PREP',
  'ACADEMIA', 'FITNESS', 'CREATIVE', 'FINANCE', 'PRODUCTIVITY', 'OTHER',
];

export class CreateGoalDto {
  /**
   * The user's stated goal. Domain is inferred by the LLM if not provided.
   */
  @IsString()
  @IsNotEmpty()
  @MinLength(5, { message: 'Goal title is too short — be more specific.' })
  @MaxLength(500)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  /** Optional domain hint from the client — LLM still validates/infers if omitted. */
  @IsOptional()
  @IsString()
  @IsIn(VALID_DOMAINS, { message: 'Invalid domain value' })
  domain?: string;

  /**
   * ISO date string: "2026-08-01". Optional — if omitted, the server will
   * attempt to infer the deadline from the goal title/description, then
   * fall back to 90 days from today.
   */
  @IsOptional()
  @IsDateString(
    {},
    { message: 'target_date must be a valid ISO date (YYYY-MM-DD)' },
  )
  target_date?: string;
}
