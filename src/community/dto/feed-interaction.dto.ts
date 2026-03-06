import {
  IsString,
  IsIn,
  IsOptional,
  MinLength,
  MaxLength,
} from 'class-validator';

export class ReactToPostDto {
  @IsString()
  @IsIn(['like', 'fire', 'insightful', 'mindblown'])
  emoji!: string;
}

export class CreateCommentDto {
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  content!: string;

  @IsOptional()
  @IsString()
  parent_id?: string;
}
