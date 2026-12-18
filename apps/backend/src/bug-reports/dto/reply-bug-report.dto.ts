import { IsString, MaxLength, MinLength } from 'class-validator';

/** Một tin trả lời trong cuộc trao đổi của góp ý / báo lỗi. */
export class ReplyBugReportDto {
  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  content!: string;
}
