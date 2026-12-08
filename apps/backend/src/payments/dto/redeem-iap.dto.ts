import { IsNotEmpty, IsString, Matches } from 'class-validator';

// Phải là class: body khai kiểu inline thì ValidationPipe bỏ qua, object lọt
// thẳng vào where của Prisma thành bộ lọc.
export class RedeemAppleIapDto {
    @IsString()
    @IsNotEmpty()
    productId: string;

    @IsString()
    @Matches(/^\d+$/, { message: 'transactionId không hợp lệ' })
    transactionId: string;

    @IsString()
    @IsNotEmpty()
    receipt: string;
}

export class RedeemGooglePlayDto {
    @IsString()
    @IsNotEmpty()
    productId: string;

    @IsString()
    @IsNotEmpty()
    purchaseToken: string;
}
