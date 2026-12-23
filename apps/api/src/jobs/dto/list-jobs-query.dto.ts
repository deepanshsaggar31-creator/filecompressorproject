import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import type { AlgorithmName } from '../../compression';

export class ListJobsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @IsOptional()
  @IsIn(['huffman', 'lzw', 'bwt'])
  algorithm?: AlgorithmName;

  @IsOptional()
  @IsIn(['compress', 'decompress'])
  operation?: 'compress' | 'decompress';
}
