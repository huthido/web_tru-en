import { IsString, IsOptional, IsInt, IsPositive, MaxLength, IsIn } from 'class-validator';

export class CreateArtPostDto {
  /** Bỏ trống = bài chỉ có chữ (khi đó bắt buộc có caption). */
  @IsOptional()
  @IsString()
  imageUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  caption?: string;

  @IsOptional()
  @IsInt()
  @IsPositive()
  width?: number;

  @IsOptional()
  @IsInt()
  @IsPositive()
  height?: number;

  /** Tự gắn nhãn 18+ (ẩn với người chưa bật xem nội dung người lớn). */
  @IsOptional()
  @IsIn(['ALL', 'MATURE'])
  maturity?: 'ALL' | 'MATURE';
}
