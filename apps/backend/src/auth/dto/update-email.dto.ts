import { IsEmail, IsOptional, IsString, MaxLength } from 'class-validator';

export class UpdateEmailDto {
  @IsEmail({}, { message: 'Email không hợp lệ' })
  email: string;

  /** Bắt buộc khi đổi email thật; bỏ trống chỉ được với email giả của OAuth. */
  @IsOptional()
  @IsString()
  @MaxLength(128)
  currentPassword?: string;
}
