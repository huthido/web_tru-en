import { IsString, IsOptional, IsBoolean, IsEmail, IsUrl, ValidateIf, IsInt, Min, Max, IsArray, ValidateNested, IsIn, ArrayMaxSize } from 'class-validator';
import { Type } from 'class-transformer';

/** Một slide banner footer: ảnh + link bấm vào (tuỳ chọn). */
export class FooterBannerSlideDto {
  @ValidateIf((o) => o.image !== '' && o.image != null)
  @IsUrl()
  image: string;

  @IsOptional()
  @ValidateIf((o) => o.link !== '' && o.link != null)
  @IsUrl()
  link?: string;
}

/** Một mức giá gói giọng đọc AI: `months` tháng (30 ngày/tháng) giá `coins` yêu. */
export class TtsSubscriptionPlanDto {
  @IsInt()
  @Min(1)
  @Max(36)
  months: number;

  @IsInt()
  @Min(0)
  coins: number;
}

/** Một nhiệm vụ ngày: loại + số lần cần làm + yêu thưởng. */
export class DailyMissionDto {
  @IsIn(['read', 'listen', 'comment', 'follow', 'rate', 'favorite', 'art'])
  key: 'read' | 'listen' | 'comment' | 'follow' | 'rate' | 'favorite' | 'art';

  @IsInt()
  @Min(1)
  @Max(100)
  target: number;

  @IsInt()
  @Min(0)
  @Max(10000)
  reward: number;
}

export class UpdateSettingsDto {
  @IsOptional()
  @IsString()
  siteName?: string;

  @IsOptional()
  @IsString()
  siteDescription?: string;

  @IsOptional()
  @ValidateIf((o) => o.siteLogo !== '' && o.siteLogo != null)
  @IsUrl()
  siteLogo?: string;

  @IsOptional()
  @ValidateIf((o) => o.siteFavicon !== '' && o.siteFavicon != null)
  @IsUrl()
  siteFavicon?: string;

  @IsOptional()
  @ValidateIf((o) => o.siteEmail !== '' && o.siteEmail != null)
  @IsEmail()
  siteEmail?: string;

  @IsOptional()
  @IsString()
  sitePhone?: string;

  @IsOptional()
  @IsString()
  siteAddress?: string;

  @IsOptional()
  @ValidateIf((o) => o.siteFacebook !== '' && o.siteFacebook != null)
  @IsUrl()
  siteFacebook?: string;

  @IsOptional()
  @ValidateIf((o) => o.siteTwitter !== '' && o.siteTwitter != null)
  @IsUrl()
  siteTwitter?: string;

  @IsOptional()
  @ValidateIf((o) => o.siteYoutube !== '' && o.siteYoutube != null)
  @IsUrl()
  siteYoutube?: string;

  @IsOptional()
  @ValidateIf((o) => o.siteInstagram !== '' && o.siteInstagram != null)
  @IsUrl()
  siteInstagram?: string;

  @IsOptional()
  @ValidateIf((o) => o.siteX !== '' && o.siteX != null)
  @IsUrl()
  siteX?: string;

  @IsOptional()
  @ValidateIf((o) => o.siteTikTok !== '' && o.siteTikTok != null)
  @IsUrl()
  siteTikTok?: string;

  @IsOptional()
  @ValidateIf((o) => o.siteLinkedIn !== '' && o.siteLinkedIn != null)
  @IsUrl()
  siteLinkedIn?: string;

  @IsOptional()
  @ValidateIf((o) => o.siteThreads !== '' && o.siteThreads != null)
  @IsUrl()
  siteThreads?: string;

  @IsOptional()
  @IsBoolean()
  maintenanceMode?: boolean;

  @IsOptional()
  @IsString()
  maintenanceMessage?: string;

  // --- Footer / Banner: thay hẳn footer bằng 1 ảnh banner khi bật ---
  @IsOptional()
  @IsBoolean()
  footerBannerEnabled?: boolean;

  @IsOptional()
  @ValidateIf((o) => o.footerBannerImage !== '' && o.footerBannerImage != null)
  @IsUrl()
  footerBannerImage?: string;

  @IsOptional()
  @ValidateIf((o) => o.footerBannerLink !== '' && o.footerBannerLink != null)
  @IsUrl()
  footerBannerLink?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => FooterBannerSlideDto)
  footerBannerSlides?: FooterBannerSlideDto[];

  @IsOptional()
  @IsBoolean()
  allowRegistration?: boolean;

  @IsOptional()
  @IsBoolean()
  requireEmailVerification?: boolean;

  // Donation rev-share — % the platform keeps. 0 = author keeps 100%.
  // Capped at 50 to prevent admin from accidentally locking out authors.
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(50)
  donationPlatformFeePercent?: number;

  // Chapter / VIP-story sale rev-share — separate from donation fee so admin
  // can tune them independently. Same bounds.
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(50)
  chapterSaleFeePercent?: number;

  // Phí % nền tảng khi mua VẬT PHẨM của truyện. Cùng biên với các phí khác.
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(50)
  itemSaleFeePercent?: number;

  // Spec mục 2 — bật/tắt chuyển yêu giữa user.
  @IsOptional()
  @IsBoolean()
  allowCoinTransfer?: boolean;

  // Cho phép độc giả tải xuống file audio chương (audio tác giả + audio AI).
  @IsOptional()
  @IsBoolean()
  chapterAudioDownloadEnabled?: boolean;

  // Chống copy nội dung chương trên trang đọc (chặn mềm phía client).
  @IsOptional()
  @IsBoolean()
  copyProtectionEnabled?: boolean;

  // ─── Auto-scroll sync: đồng bộ cuộn + highlight khi nghe audio ───
  // Master toggle — bật/tắt toàn bộ tính năng.
  @IsOptional()
  @IsBoolean()
  audioScrollSyncEnabled?: boolean;

  // Bật auto-scroll cho audio do tác giả tải lên.
  @IsOptional()
  @IsBoolean()
  audioScrollSyncAuthorAudio?: boolean;

  // Bật auto-scroll cho Web Speech API (giọng đọc thiết bị).
  @IsOptional()
  @IsBoolean()
  audioScrollSyncWebSpeech?: boolean;

  // Spec mục 17 — số yêu tối thiểu được rút.
  @IsOptional()
  @IsInt()
  @Min(0)
  minWithdrawalCoins?: number;

  // Giọng đọc AI: tự sinh audio khi chương xuất bản (mặc định tắt).
  @IsOptional()
  @IsBoolean()
  ttsAutoGenerateOnPublish?: boolean;

  // Giọng đọc AI: bảng giá gói tháng [{months, coins}] tác giả mua để tự tạo
  // audio không giới hạn chương (mảng rỗng = miễn phí cho mọi tác giả).
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TtsSubscriptionPlanDto)
  ttsSubscriptionPlans?: TtsSubscriptionPlanDto[];

  // --- Thưởng giữ chân (yêu thưởng: chỉ mua chương, không ra tiền) ---
  @IsOptional()
  @IsBoolean()
  rewardsEnabled?: boolean;

  // Yêu thưởng theo ngày trong chuỗi điểm danh (ngày 1..n, lặp lại).
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(31)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(10000, { each: true })
  checkinRewards?: number[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => DailyMissionDto)
  dailyMissions?: DailyMissionDto[];

  @IsOptional()
  @IsBoolean()
  referralEnabled?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  referralRewardReferrer?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  referralRewardReferee?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  referralMonthlyCap?: number;

  // --- Cấu hình quảng cáo (3rd-party) ---
  @IsOptional()
  @IsBoolean()
  adsEnabled?: boolean;

  @IsOptional()
  @IsString()
  googleAdsensePublisherId?: string;

  @IsOptional()
  @IsString()
  admobAndroidAppId?: string;

  @IsOptional()
  @IsString()
  admobIosAppId?: string;

  @IsOptional()
  @IsString()
  fanPlacementId?: string;

  @IsOptional()
  @IsString()
  adsTxtContent?: string;

  @IsOptional()
  @IsBoolean()
  consentRequired?: boolean;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  allowedImageDomains?: string[];

  // --- Hình thức thanh toán: hiện cổng VNPay ở Cửa hàng ---
  @IsOptional()
  @IsBoolean()
  vnpayPaymentEnabled?: boolean;

  // --- Thanh toán thủ công (chuyển khoản, admin xác nhận tay) ---
  @IsOptional()
  @IsBoolean()
  manualPaymentEnabled?: boolean;

  @IsOptional()
  @IsString()
  manualPaymentBankBin?: string;

  @IsOptional()
  @IsString()
  manualPaymentBankName?: string;

  @IsOptional()
  @IsString()
  manualPaymentAccountNumber?: string;

  @IsOptional()
  @IsString()
  manualPaymentAccountHolder?: string;

  @IsOptional()
  @IsString()
  manualPaymentInstructions?: string;

  // --- Email giữ chân (mặc định tắt) ---
  @IsOptional()
  @IsBoolean()
  emailDigestEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  authorWeeklyReportEnabled?: boolean;

  // --- Quảng bá truyện ---
  @IsOptional()
  @IsBoolean()
  storyPromotionEnabled?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000000)
  storyPromotionPricePerDay?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(200)
  storyPromotionMaxActive?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(30)
  storyPromotionFreeDays?: number;
}
