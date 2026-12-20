import { Type } from 'class-transformer';
import {
  IsString,
  IsOptional,
  IsInt,
  IsObject,
  IsUrl,
  IsIn,
  MinLength,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class ContactInfoDto {
  @IsOptional()
  @IsString()
  @MaxLength(50)
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  zalo?: string; // số điện thoại hoặc link zalo.me — sanitized on render

  @IsOptional()
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  @MaxLength(500)
  facebook?: string;
}

export class CreatePaintingDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsString()
  imageUrl: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  price?: number;

  /** Tự gắn nhãn 18+ (ẩn với người chưa bật xem nội dung người lớn). */
  @IsOptional()
  @IsIn(['ALL', 'MATURE'])
  maturity?: 'ALL' | 'MATURE';

  // ValidateNested + Type là bắt buộc: thiếu chúng thì class-validator không
  // đệ xuống ContactInfoDto — @IsUrl/@MaxLength bên trong sẽ không chạy và
  // whitelist cũng không lọc key lạ trong object JSON.
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => ContactInfoDto)
  contactInfo?: ContactInfoDto;
}
