import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import type { AlgorithmName } from '../index';

export class CompressRequestDto {
  @IsIn(['huffman', 'lzw', 'bwt'])
  algorithm: AlgorithmName;

  /** Optional JSON-encoded options: { lzwMaxBits?, bwtBlockSize?, bwtOnly? } */
  @IsOptional()
  @IsString()
  options?: string;
}

export class CodecOptionsDto {
  @IsOptional()
  @IsInt()
  @Min(9)
  @Max(16)
  lzwMaxBits?: number;

  @IsOptional()
  @IsInt()
  @Min(1024)
  @Max(512 * 1024)
  bwtBlockSize?: number;

  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  bwtOnly?: boolean;
}
