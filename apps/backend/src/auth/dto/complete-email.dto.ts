import { IsEmail, IsString, MaxLength } from 'class-validator';

export class CompleteEmailDto {
  @IsString()
  @MaxLength(200)
  code: string;

  @IsEmail({}, { message: 'Email không hợp lệ' })
  @MaxLength(254)
  email: string;
}
