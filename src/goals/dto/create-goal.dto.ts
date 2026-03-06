import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsDateString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateGoalDto {
  /**
   * The user's stated goal.
   * Domain is NOT sent here — it is inferred by the LLM.
   * If vague, the API returns 400 with clarified options.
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
