import {
  Injectable,
  UnauthorizedException,
  ConflictException,
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
  Logger,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../email/email.service';
import { AppleSignInStrategy } from './strategies/apple.strategy';
import { Prisma } from '@prisma/client';
import { Cron } from '@nestjs/schedule';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { SetPasswordDto } from './dto/set-password.dto';
import { JwtPayload, TokenResponseDto } from './dto/auth-response.dto';

/** Đổi khi Điều khoản/Chính sách thay đổi nội dung quan trọng. */
const TERMS_VERSION = process.env.TERMS_VERSION || '2026-12';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private configService: ConfigService,
    private emailService: EmailService,
    private appleSignIn: AppleSignInStrategy,
  ) { }

  async register(registerDto: RegisterDto): Promise<{
    success: boolean;
    message: string;
    requiresVerification?: boolean;
    email?: string;
    accessToken?: string;
    refreshToken?: string;
    user?: any;
  }> {
    const { email, username, password, confirmPassword, displayName, acceptTerms } = registerDto;

    // Get settings to check email verification requirement
    const settings = await this.prisma.settings.findFirst();
    const requireEmailVerification = settings?.requireEmailVerification ?? false;

    // Validate password confirmation
    if (password !== confirmPassword) {
      throw new BadRequestException('Mật khẩu xác nhận không khớp');
    }

    // Check if email and username exist in parallel (optimization)
    const [existingEmail, existingUsername] = await Promise.all([
      this.prisma.user.findUnique({ where: { email } }),
      this.prisma.user.findUnique({ where: { username } }),
    ]);

    if (existingEmail) {
      throw new ConflictException('Email đã được sử dụng');
    }

    if (existingUsername) {
      throw new ConflictException('Username đã được sử dụng');
    }

    // Hash password with bcrypt (salt rounds = 12 for better security)
    const hashedPassword = await bcrypt.hash(password, 12);

    // Generate avatar placeholder if not provided (for local registration)
    const avatarPlaceholder = this.generateAvatarPlaceholder(username, displayName || username);

    // 🔥 NEW: Check if email verification is required
    // emailVerified LUÔN false lúc đăng ký: chưa ai chứng minh email là của người đăng ký (chặn đăng ký
    // trước bằng email người khác). isActive vẫn theo cấu hình: không bắt xác minh thì vào dùng được ngay.
    const emailVerified = false;
    const isActive = !requireEmailVerification;

    const user = await this.prisma.user.create({
      data: {
        email,
        username,
        password: hashedPassword,
        displayName: displayName || username,
        avatar: avatarPlaceholder,
        provider: 'local',
        emailVerified,
        isActive,
        role: 'USER',
        ...(acceptTerms === true && { termsAcceptedAt: new Date(), termsVersion: TERMS_VERSION }),
      } as Prisma.UserUncheckedCreateInput,
      select: {
        id: true,
        email: true,
        username: true,
        displayName: true,
        avatar: true,
        role: true,
      },
    });

    if (acceptTerms === true) {
      await this.prisma.consentLog
        .create({ data: { userId: user.id, type: 'TERMS', granted: true, version: TERMS_VERSION, source: 'register' } })
        .catch((e: any) => this.logger.error(`Không ghi được nhật ký đồng ý điều khoản (${user.id}): ${e?.message}`));
    }

    if (requireEmailVerification) {
      // 🔥 Email verification required: Send email and return verification message
      this.logger.log(`User registered: ${user.email} (${user.id}) - Pending email verification`);
      await this.sendEmailVerification(user.id, user.email, user.displayName || user.username);

      return {
        success: true,
        message: 'Đăng ký thành công! Vui lòng kiểm tra email để xác thực tài khoản.',
        requiresVerification: true,
        email: user.email,
      };
    } else {
      // 🔥 Email verification NOT required: Auto-login user
      this.logger.log(`User registered: ${user.email} (${user.id}) - Auto-activated (no email verification required)`);

      // Không chặn đăng ký nếu gửi thư lỗi: người dùng xác minh sau bằng nút "Gửi lại" ở trang Tài khoản.
      try {
        await this.sendEmailVerification(user.id, user.email, user.displayName || user.username);
      } catch (err: any) {
        this.logger.warn(`Không gửi được thư xác minh cho user mới ${user.id}: ${err?.message}`);
      }

      // Generate tokens for immediate login
      const tokens = await this.generateTokens(
        {
          id: user.id,
          email: user.email,
          username: user.username,
          role: user.role,
        },
        false // Don't remember by default
      );

      return {
        success: true,
        message: 'Đăng ký thành công! Hãy mở thư để xác minh email.',
        ...tokens,
        user: {
          id: user.id,
          email: user.email,
          username: user.username,
          displayName: user.displayName || user.username,
          avatar: user.avatar || this.generateAvatarPlaceholder(user.username, user.displayName || user.username),
          role: user.role,
        },
      };
    }
  }

  /** Ghi nhật ký đăng nhập (IP/thiết bị) vào login_attempts. Lỗi ghi KHÔNG được chặn đăng nhập. */
  private async recordLoginAttempt(
    identifier: string,
    successful: boolean,
    meta?: { ip?: string; userAgent?: string },
    type?: string,
  ): Promise<void> {
    try {
      await this.prisma.loginAttempt.create({
        data: {
          identifier: identifier.trim().slice(0, 200),
          type: type ?? (identifier.includes('@') ? 'email' : 'username'),
          successful,
          ipAddress: meta?.ip?.slice(0, 64),
          userAgent: meta?.userAgent?.slice(0, 300),
        },
      });
    } catch (e) {
      this.logger.warn(`Không ghi được login_attempts: ${(e as Error).message}`);
    }
  }

  /** Dọn nhật ký đăng nhập cũ hơn 90 ngày (03:30 mỗi ngày). */
  @Cron('30 3 * * *')
  async purgeOldLoginAttempts(): Promise<void> {
    const cutoff = new Date(Date.now() - 90 * 24 * 3600 * 1000);
    try {
      const r = await this.prisma.loginAttempt.deleteMany({ where: { createdAt: { lt: cutoff } } });
      if (r.count > 0) this.logger.log(`Đã dọn ${r.count} bản ghi login_attempts cũ`);
    } catch (e) {
      this.logger.warn(`Dọn login_attempts lỗi: ${(e as Error).message}`);
    }
  }

  async login(
    loginDto: LoginDto,
    meta?: { ip?: string; userAgent?: string },
  ): Promise<TokenResponseDto> {
    const { emailOrUsername, password, rememberMe } = loginDto;

    const user = await this.validateUser(emailOrUsername, password);
    await this.recordLoginAttempt(emailOrUsername, !!user, meta);
    if (!user) {
      // Log failed attempt
      this.logger.warn(`Failed login attempt: ${emailOrUsername}`);
      // Don't reveal whether email/username exists or password is wrong for security
      throw new UnauthorizedException('Email/username hoặc mật khẩu không đúng');
    }

    // Log successful login
    this.logger.log(`User logged in: ${user.email} (${user.id})`);

    // Generate tokens with remember me flag
    const tokens = await this.generateTokens(user, rememberMe ?? false);

    return {
      ...tokens,
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        displayName: user.displayName || user.username,
        avatar: user.avatar || this.generateAvatarPlaceholder(user.username, user.displayName || user.username),
        role: user.role,
      },
    };
  }

  async validateUser(
    emailOrUsername: string,
    password: string
  ): Promise<{
    id: string;
    email: string;
    username: string;
    role: string;
    displayName?: string | null;
    avatar?: string | null;
  } | null> {
    // Normalize input (trim and lowercase for email, trim only for username)
    const normalizedInput = emailOrUsername.trim();
    const isEmail = normalizedInput.includes('@');

    // Find user by email or username using OR condition
    const user = await this.prisma.user.findFirst({
      where: {
        OR: [
          {
            email: {
              equals: isEmail ? normalizedInput.toLowerCase() : normalizedInput,
              mode: 'insensitive',
            },
          },
          {
            username: {
              equals: normalizedInput,
            },
          },
        ],
      },
    });

    if (!user) {
      return null;
    }

    if (!user.password) {
      // User exists but has no password (OAuth user)
      return null;
    }

    // 🔥 NEW: Check if email is verified (only if email verification is required)
    const settings = await this.prisma.settings.findFirst();
    const requireEmailVerification = settings?.requireEmailVerification ?? false;

    if (requireEmailVerification && !user.emailVerified) {
      throw new UnauthorizedException(
        'Tài khoản chưa được xác thực. Vui lòng kiểm tra email để xác thực tài khoản.'
      );
    }

    // Soft-deleted accounts (Apple §5.1.1(v) self-delete) — reject explicitly
    // trước check isActive để báo lỗi rõ hơn.
    if ((user as any).deletedAt) {
      throw new UnauthorizedException('Tài khoản này đã bị xoá. Vui lòng đăng ký tài khoản mới.');
    }

    // 🔥 CHECK: Account must be active
    if (!user.isActive) {
      throw new UnauthorizedException('Tài khoản đã bị khóa hoặc chưa được kích hoạt');
    }

    // Verify password (trim password input to handle whitespace issues)
    const trimmedPassword = password.trim();
    const isPasswordValid = await bcrypt.compare(trimmedPassword, user.password);
    if (!isPasswordValid) {
      return null;
    }

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { password: _, ...result } = user;
    return result;
  }

  async validateOAuthUser(oauthUser: {
    provider: string;
    providerId: string;
    email: string;
    displayName?: string;
    avatar?: string;
    username?: string;
    accessToken?: string;
    needsEmail?: boolean;
    /** Nhà cung cấp xác nhận chủ email thật sự sở hữu địa chỉ này (Google: emails[0].verified; Apple: email_verified). */
    emailVerified?: boolean;
  }): Promise<{ user: any; needsVerification?: boolean; email?: string }> {
    // Get settings to check email verification requirement
    const settings = await this.prisma.settings.findFirst();
    const requireEmailVerification = settings?.requireEmailVerification ?? false;

    // 🔥 STEP 1: Find existing user by provider and providerId
    // Danh tính nằm ở bảng user_identities; cột provider/providerId cũ vẫn được dò để tương thích.
    let user = await this.prisma.user.findFirst({
      where: {
        OR: [
          { identities: { some: { provider: oauthUser.provider, providerId: oauthUser.providerId } } },
          { provider: oauthUser.provider, providerId: oauthUser.providerId },
        ],
      } as Prisma.UserWhereInput,
    });

    if (user) {
      // 🔥 CASE 1: User đã tồn tại với provider này

      // Check if user can login (based on email verification requirement)
      const canLogin = requireEmailVerification
        ? (user.isActive && user.emailVerified)
        : user.isActive;

      if (canLogin) {
        // ✅ User có thể đăng nhập → Cho đăng nhập ngay
        this.logger.log(`OAuth user logged in: ${user.email} (${user.id}) - Active`);

        // Chỉ điền avatar/displayName từ OAuth khi user CHƯA có —
        // không ghi đè tên/ảnh user đã tự đặt trong hồ sơ
        const updateData: any = {};
        if (oauthUser.avatar && !user.avatar) {
          updateData.avatar = oauthUser.avatar;
        }
        if (oauthUser.displayName && !user.displayName) {
          updateData.displayName = oauthUser.displayName;
        }

        if (Object.keys(updateData).length > 0) {
          user = await this.prisma.user.update({
            where: { id: user.id },
            data: updateData,
          });
        }

        const { password: _, ...result } = user;
        return { user: result };
      } else {
        // Đã xác minh email mà vẫn không đăng nhập được = bị admin khoá: không tự mở khoá, không gửi thư.
        if ((user as any).bannedAt) {
          this.logger.warn(`OAuth refused: tài khoản bị khoá ${user.email} (${user.id})`);
          return { conflict: 'account_disabled', email: user.email } as any;
        }
        // ⚠️ User chưa active hoặc chưa verify → Gửi lại email verification (nếu required)
        if (requireEmailVerification) {
          this.logger.warn(`OAuth user not verified: ${user.email} (${user.id}) - Resending verification`);
          await this.sendEmailVerification(user.id, user.email, user.displayName || user.username);
        } else {
          // If email verification not required, activate account
          user = await this.prisma.user.update({
            where: { id: user.id },
            data: {
              isActive: true,
              // chỉ coi là đã xác minh khi nhà cung cấp xác nhận email (Facebook thì không)
              emailVerified: oauthUser.emailVerified === true,
            },
          });
          this.logger.log(`OAuth user activated: ${user.email} (${user.id}) - No verification required`);
        }

        const { password: _, ...result } = user;
        return { user: result, needsVerification: requireEmailVerification, email: user.email };
      }
    } else {
      // 🔥 STEP 2: Check if email exists (link account)
      const existingUser = await this.prisma.user.findUnique({
        where: { email: oauthUser.email },
      });

      if (existingUser) {
        // 🔥 CASE 2: Email đã tồn tại nhưng chưa link với OAuth này

        const canLogin = requireEmailVerification
          ? (existingUser.isActive && existingUser.emailVerified)
          : existingUser.isActive;

        if (canLogin) {
          // 🔒 Security: refuse to silently link an OAuth identity onto a
          // local (password-based) account — prevents account takeover when
          // an attacker controls an OAuth identity sharing the victim's email.
          // Tài khoản mật khẩu CHƯA xác minh email không được chặn chủ email thật: nhà cung cấp OAuth
          // xác nhận email thì đi tiếp vào nhánh tiếp quản bên dưới (gỡ mật khẩu của người đăng ký trước).
          const isLocalAccount =
            existingUser.password !== null &&
            (!existingUser.provider || existingUser.provider === 'local') &&
            existingUser.emailVerified;
          if (isLocalAccount) {
            this.logger.warn(
              `OAuth link refused: ${oauthUser.email} is a local account (${oauthUser.provider})`,
            );
            return { conflict: 'local_account_exists', email: oauthUser.email } as any;
          }

          // 🔒 Danh tính OAuth khác chỉ được gắn theo email khi nhà cung cấp xác nhận chủ email
          // (Facebook có thể trả email chưa xác nhận → không gắn vào tài khoản Google/Apple có sẵn).
          if (existingUser.emailVerified && oauthUser.emailVerified !== true) {
            this.logger.warn(
              `OAuth link refused: ${oauthUser.provider} không xác nhận email ${oauthUser.email} của tài khoản đã có`,
            );
            return { conflict: 'provider_email_unconfirmed', email: oauthUser.email } as any;
          }

          // 🔒 Email của tài khoản này chưa ai chứng minh (vd. người dùng Facebook/Zalo tự điền
          // email người khác). Nhà cung cấp OAuth vừa xác nhận chủ email thật → chủ thật nhận lại
          // tài khoản: bỏ mật khẩu/phiên của người điền trước, đánh dấu đã xác minh.
          const takeOver = !existingUser.emailVerified;
          if (takeOver) {
            // Chỉ tiếp quản khi nhà cung cấp THỰC SỰ xác nhận email (Facebook cho phép email chưa
            // xác nhận, Zalo không có email) — nếu không thì ai đó có thể dựng tài khoản OAuth
            // mang email nạn nhân để lấy lại tài khoản của người điền trước, hoặc ngược lại.
            if (oauthUser.emailVerified !== true) {
              this.logger.warn(
                `OAuth link refused: ${oauthUser.email} chưa xác minh và ${oauthUser.provider} không xác nhận email`,
              );
              return { conflict: 'email_unverified', email: oauthUser.email } as any;
            }
            await this.revokeUntrustedCredentials(existingUser.id);
          }

          // ✅ User có thể đăng nhập → Link OAuth account
          user = await this.prisma.user.update({
            where: { id: existingUser.id },
            data: {
              ...this.identityLinkData(existingUser, oauthUser, takeOver),
              avatar: existingUser.avatar || oauthUser.avatar,
              displayName: existingUser.displayName || oauthUser.displayName,
              ...(takeOver ? { password: null, zaloId: null, emailVerified: true } : {}),
            } as Prisma.UserUncheckedUpdateInput,
          });

          this.logger.log(`OAuth linked to existing active user: ${user.email} (${user.id})`);
          const { password: _, ...result } = user;
          return { user: result };
        } else {
          // ⚠️ User tồn tại nhưng chưa active → Gửi lại email (nếu required) hoặc activate
          this.logger.warn(`Existing user not verified: ${existingUser.email} - ${requireEmailVerification ? 'Resending verification' : 'Activating'}`);

          // Tài khoản đã xác minh email mà vẫn không đăng nhập được = bị admin khoá:
          // OAuth không được tự mở khoá.
          if ((existingUser as any).bannedAt) {
            this.logger.warn(`OAuth refused: tài khoản bị khoá ${existingUser.email}`);
            return { conflict: 'account_disabled', email: oauthUser.email } as any;
          }

          // Link OAuth data
          const updateData: any = {
            ...this.identityLinkData(existingUser, oauthUser, !existingUser.emailVerified),
            avatar: existingUser.avatar || oauthUser.avatar,
            displayName: existingUser.displayName || oauthUser.displayName,
          };

          if (!requireEmailVerification) {
            updateData.isActive = true;
            updateData.emailVerified = oauthUser.emailVerified === true;
          }

          // Email chưa được xác minh nên mật khẩu/phiên đang có là của người chưa chứng minh sở hữu
          // email (đăng ký trước hoặc tự điền email) — bỏ đi, chủ email thật dùng OAuth để vào.
          // Chỉ khi email chưa xác minh: tài khoản đã xác minh nhưng bị khoá thì giữ nguyên mật khẩu.
          if (!existingUser.emailVerified) {
            if (oauthUser.emailVerified !== true) {
              this.logger.warn(
                `OAuth link refused: ${oauthUser.email} chưa xác minh và ${oauthUser.provider} không xác nhận email`,
              );
              return { conflict: 'email_unverified', email: oauthUser.email } as any;
            }
            await this.revokeUntrustedCredentials(existingUser.id);
            updateData.password = null;
            updateData.zaloId = null;
          }

          user = await this.prisma.user.update({
            where: { id: existingUser.id },
            data: updateData as Prisma.UserUncheckedUpdateInput,
          });

          if (requireEmailVerification) {
            await this.sendEmailVerification(user.id, user.email, user.displayName || user.username);
          }

          const { password: _, ...result } = user;
          return { user: result, needsVerification: requireEmailVerification, email: user.email };
        }
      } else {
        // 🔥 CASE 3: User hoàn toàn mới → Tạo mới
        let username = oauthUser.username;
        if (!username) {
          if (oauthUser.email.includes('@facebook.placeholder')) {
            const baseName = oauthUser.displayName?.toLowerCase().replace(/[^a-z0-9]/g, '_') ||
              `fb_${oauthUser.providerId}`;
            username = `${baseName}_${Math.floor(Math.random() * 10000)}`;
          } else {
            username = this.generateUsernameFromEmail(oauthUser.email);
          }
        }

        const avatar = oauthUser.avatar || this.generateAvatarPlaceholder(username, oauthUser.displayName || username);

        // 🔥 NEW: Set emailVerified and isActive based on requireEmailVerification
        // emailVerified CHỈ true khi nhà cung cấp xác nhận email (Google/Apple); Facebook không xác nhận
        // → để false, người dùng xác minh bằng thư. Chặn việc dựng sẵn tài khoản "đã xác minh" mang email người khác.
        const emailVerified = !requireEmailVerification && oauthUser.emailVerified === true;
        const isActive = !requireEmailVerification;

        // Create new user
        user = await this.prisma.user.create({
          data: {
            email: oauthUser.email,
            username,
            displayName: oauthUser.displayName || username,
            avatar,
            provider: oauthUser.provider,
            providerId: oauthUser.providerId,
            identities: { create: { provider: oauthUser.provider, providerId: oauthUser.providerId } },
            emailVerified,
            isActive,
            role: 'USER',
            password: null,
            // Trang đăng nhập có dòng "tiếp tục = đồng ý" (không có ô tích) → ghi thêm hậu tố :notice.
            termsAcceptedAt: new Date(),
            termsVersion: `${TERMS_VERSION}:notice`,
          } as unknown as Prisma.UserUncheckedCreateInput,
        });

        const newUserId = user.id;
        await this.prisma.consentLog
          .create({ data: { userId: newUserId, type: 'TERMS', granted: true, version: `${TERMS_VERSION}:notice`, source: 'oauth' } })
          .catch((e: any) => this.logger.error(`Không ghi được nhật ký đồng ý điều khoản (${newUserId}): ${e?.message}`));

        if (requireEmailVerification) {
          this.logger.log(`New OAuth user created: ${user.email} (${user.id}) - Pending verification`);
          await this.sendEmailVerification(user.id, user.email, user.displayName || user.username);
        } else {
          this.logger.log(`New OAuth user created: ${user.email} (${user.id}) - Auto-activated (no verification required)`);
          // Đăng nhập được ngay nhưng email chưa được nhà cung cấp xác nhận → gửi thư để người dùng tự xác minh.
          if (!emailVerified && !/@(facebook|zalo)\.placeholder$/i.test(user.email)) {
            try {
              await this.sendEmailVerification(user.id, user.email, user.displayName || user.username);
            } catch (err: any) {
              this.logger.warn(`Không gửi được thư xác minh cho user OAuth mới ${user.id}: ${err?.message}`);
            }
          }
        }

        const { password: _, ...result } = user;
        return { user: result, needsVerification: requireEmailVerification, email: user.email };
      }
    }
  }

  /**
   * Dữ liệu gắn danh tính OAuth vào tài khoản có sẵn: thêm một dòng user_identities (không ghi đè
   * danh tính cũ). Cột provider/providerId chỉ đổi khi tài khoản chưa có nhà cung cấp OAuth nào
   * hoặc đang bị tiếp quản.
   */
  private identityLinkData(
    existing: { provider: string | null },
    oauthUser: { provider: string; providerId: string },
    takeOver: boolean,
  ) {
    const hasOAuthPrimary = !!existing.provider && existing.provider !== 'local';
    return {
      ...(hasOAuthPrimary && !takeOver
        ? {}
        : { provider: oauthUser.provider, providerId: oauthUser.providerId }),
      identities: {
        connectOrCreate: {
          where: { provider_providerId: { provider: oauthUser.provider, providerId: oauthUser.providerId } },
          create: { provider: oauthUser.provider, providerId: oauthUser.providerId },
        },
      },
    };
  }

  private generateUsernameFromEmail(email: string): string {
    const baseUsername = email.split('@')[0];
    const randomSuffix = Math.floor(Math.random() * 10000);
    return `${baseUsername}_${randomSuffix}`;
  }

  /**
   * Sign in with Apple — verify the identityToken issued by Apple to the
   * mobile app (expo-apple-authentication), then delegate to validateOAuthUser
   * for the find-or-create + token generation. `fullName` is only delivered
   * by Apple on the user's FIRST sign-in; mobile MUST persist it locally and
   * forward it here so we capture displayName before Apple stops sending it.
   */
  async verifyAppleSignIn(input: {
    identityToken: string;
    fullName?: { givenName?: string; familyName?: string };
  }, meta?: { ip?: string; userAgent?: string }): Promise<TokenResponseDto> {
    const claims = await this.appleSignIn.verifyIdentityToken(input.identityToken);

    // Email may be missing (Apple only sends on first auth; user may have
    // re-installed). Synthesize a stable placeholder so validateOAuthUser
    // can still upsert. Real email is captured the first time.
    const email = claims.email || `apple-${claims.sub}@privaterelay.appleid.com`;
    const displayName = [input.fullName?.givenName, input.fullName?.familyName]
      .filter(Boolean)
      .join(' ')
      .trim() || undefined;

    const appleResult: any = await this.validateOAuthUser({
      provider: 'apple',
      providerId: claims.sub,
      email,
      displayName,
      // chỉ tin khi Apple trả email thật (không phải địa chỉ relay tự dựng ở trên)
      emailVerified: !!claims.email && claims.emailVerified === true,
    });
    if (appleResult?.conflict) {
      throw new ConflictException(
        appleResult.conflict === 'local_account_exists'
          ? 'Email này đã có tài khoản đăng ký bằng mật khẩu, hãy đăng nhập bằng email và mật khẩu'
          : appleResult.conflict === 'account_disabled'
            ? 'Tài khoản này đang bị khoá, vui lòng liên hệ quản trị viên'
            : appleResult.conflict === 'provider_email_unconfirmed'
              ? 'Email này đã có tài khoản nhưng Apple không xác nhận bạn là chủ email, hãy đăng nhập bằng cách đã dùng trước đó'
              : 'Email này gắn với một tài khoản chưa xác minh, hãy đăng nhập bằng cách đã dùng trước đó',
      );
    }
    const { user } = appleResult;

    await this.recordLoginAttempt(user.email, true, meta, 'apple');
    const tokens = await this.generateTokens(user, false);
    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        displayName: user.displayName,
        avatar: user.avatar,
        role: user.role,
      },
    };
  }

  async updateEmail(userId: string, newEmail: string) {
    // Check if email is already taken
    const existingUser = await this.prisma.user.findUnique({
      where: { email: newEmail },
    });

    if (existingUser && existingUser.id !== userId) {
      throw new ConflictException('Email đã được sử dụng');
    }

    // Check if current email is a placeholder
    const currentUser = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!currentUser) {
      throw new UnauthorizedException('User không tồn tại');
    }

    // Update email
    const updatedUser = await this.prisma.user.update({
      where: { id: userId },
      data: { email: newEmail, emailVerified: false },
      select: {
        id: true,
        email: true,
        username: true,
        displayName: true,
        avatar: true,
        role: true,
      },
    });

    // Email vừa điền chưa ai chứng minh là của mình → bắt xác minh (chống nhận trước email của người khác)
    try {
      await this.sendEmailVerification(userId, newEmail, currentUser.displayName || currentUser.username);
    } catch (err: any) {
      this.logger.error(`updateEmail: không gửi được thư xác minh cho user ${userId}: ${err?.message}`);
    }

    return {
      success: true,
      message: 'Cập nhật email thành công',
      data: {
        user: updatedUser,
      },
      timestamp: new Date().toISOString(),
    };
  }

  /** Huỷ mọi phiên refresh và link đặt lại mật khẩu đang có của một tài khoản. */
  private async revokeUntrustedCredentials(userId: string) {
    // Access token (JWT, sống tối đa 1 giờ) không tra DB được → ghi mốc thu hồi để
    // JwtStrategy từ chối token cấp trước mốc này. TTL dài hơn tuổi thọ token.
    // Access token (JWT) không tra DB theo từng token → ghi mốc thu hồi, JwtStrategy so với iat.
    await this.prisma.user.update({ where: { id: userId }, data: { tokensRevokedAt: new Date() } });
    // Người điền email trước có thể đã liên kết nhà cung cấp OAuth của họ → gỡ hết,
    // danh tính của chủ email thật sẽ được thêm lại ngay sau đó.
    const removedIdentities: { provider: string }[] = await (this.prisma as any).userIdentity.findMany({
      where: { userId },
      select: { provider: true },
    });
    await (this.prisma as any).userIdentity.deleteMany({ where: { userId } });
    await Promise.all([
      (this.prisma as any).userPushToken.deleteMany({ where: { userId } }),
      (this.prisma as any).webPushSubscription.deleteMany({ where: { userId } }),
    ]);
    const [refresh, reset, codes] = await Promise.all([
      (this.prisma as any).refreshToken.deleteMany({ where: { userId } }),
      (this.prisma as any).passwordResetToken.deleteMany({ where: { userId } }),
      (this.prisma as any).oAuthCode.deleteMany({ where: { userId } }),
    ]);
    this.logger.warn(
      `Thu hồi thông tin đăng nhập chưa tin cậy của user ${userId}: ${refresh.count} refresh token, ${reset.count} link đặt lại, ${codes.count} mã OAuth; mật khẩu và liên kết Zalo bị gỡ; ${removedIdentities.length} danh tính OAuth bị gỡ (${removedIdentities.map((i) => i.provider).join(', ') || 'không'})`,
    );
  }

  /**
   * Đổi email qua API công khai (cần đăng nhập). Khác `updateEmail` (nội bộ, dùng
   * cho bước bổ sung email sau OAuth) ở chỗ có chốt chặn chiếm tài khoản:
   * - Email giả của OAuth (`@facebook.placeholder`, `@zalo.placeholder`): cho điền
   *   email lần đầu như cũ (người dùng chưa có email thật để đặt lại mật khẩu).
   * - Email thật: bắt buộc mật khẩu hiện tại; tài khoản không có mật khẩu (chỉ OAuth)
   *   không đổi được ở đây. Email mới phải xác minh lại, mọi phiên refresh bị huỷ.
   */
  async changeEmail(userId: string, newEmail: string, currentPassword?: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new UnauthorizedException('User không tồn tại');
    }

    const isPlaceholder = /@(facebook|zalo)\.placeholder$/i.test(user.email || '');
    if (isPlaceholder) {
      return this.updateEmail(userId, newEmail);
    }

    // Tài khoản tạo bằng OAuth (kể cả sau này đã đặt mật khẩu) không đổi email ở đây:
    // set-password không đòi xác minh nên không thể coi mật khẩu đó là bằng chứng chủ tài khoản.
    if (!user.password || (user.provider && user.provider !== 'local')) {
      throw new ForbiddenException(
        'Tài khoản đăng nhập bằng mạng xã hội không đổi được email tại đây',
      );
    }
    if (!currentPassword) {
      throw new BadRequestException('Vui lòng nhập mật khẩu hiện tại');
    }
    const ok = await bcrypt.compare(currentPassword, user.password);
    if (!ok) {
      throw new UnauthorizedException('Mật khẩu hiện tại không đúng');
    }
    if (newEmail.trim().toLowerCase() === (user.email || '').toLowerCase()) {
      throw new BadRequestException('Email mới trùng email hiện tại');
    }

    const existing = await this.prisma.user.findUnique({ where: { email: newEmail } });
    if (existing && existing.id !== userId) {
      throw new ConflictException('Email đã được sử dụng');
    }

    // Cùng một giao dịch: đổi email + huỷ phiên refresh + huỷ link đặt lại mật khẩu
    // đã gửi tới email cũ (nếu không, kẻ đọc được hộp thư cũ vẫn chiếm được tài khoản).
    const updatedUser = await this.prisma.$transaction(async (tx) => {
      const u = await tx.user.update({
        where: { id: userId },
        data: { email: newEmail, emailVerified: false },
        select: {
          id: true,
          email: true,
          username: true,
          displayName: true,
          avatar: true,
          role: true,
        },
      });
      await (tx as any).refreshToken.deleteMany({ where: { userId } });
      await (tx as any).passwordResetToken.deleteMany({ where: { userId } });
      return u;
    });

    // Gửi đồng bộ (strict) để lỗi SMTP lộ ra và báo đúng cho người dùng.
    let mailed = true;
    try {
      await this.sendEmailVerification(userId, newEmail, user.displayName || user.username, true);
    } catch (err: any) {
      mailed = false;
      this.logger.error(`changeEmail: không gửi được thư xác minh cho user ${userId}: ${err?.message}`);
    }

    return {
      success: true,
      message: mailed
        ? 'Đã đổi email. Thư xác minh đang được gửi tới email mới; nếu chưa thấy sau vài phút, hãy dùng "Gửi lại email xác minh".'
        : 'Đã đổi email nhưng chưa gửi được thư xác minh. Hãy dùng "Gửi lại email xác minh".',
      data: { user: updatedUser },
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Generate avatar placeholder URL for users who register with email/password
   * Uses UI Avatars service to create a simple avatar from name/username
   */
  private generateAvatarPlaceholder(name: string, displayName?: string): string {
    // Use displayName or name for avatar generation
    const avatarName = displayName || name;
    // Remove special characters and encode for URL
    const cleanName = avatarName.replace(/[^a-zA-Z0-9\s]/g, '').trim();
    // Use first letter of each word, max 2 letters
    const initials = cleanName
      .split(' ')
      .map((word) => word.charAt(0).toUpperCase())
      .slice(0, 2)
      .join('') || cleanName.charAt(0).toUpperCase();

    // Generate avatar using UI Avatars service
    // Format: https://ui-avatars.com/api/?name=Name&size=200&background=random&color=fff&bold=true
    const colors = [
      '0ea5e9', // blue
      '8b5cf6', // purple
      'ec4899', // pink
      'f59e0b', // amber
      '10b981', // green
      'ef4444', // red
      '6366f1', // indigo
      '14b8a6', // teal
    ];
    const randomColor = colors[Math.floor(Math.random() * colors.length)];

    return `https://ui-avatars.com/api/?name=${encodeURIComponent(initials)}&size=200&background=${randomColor}&color=fff&bold=true&format=png`;
  }

  async generateTokens(
    user: {
      id: string;
      email: string;
      username: string;
      role: string;
    },
    rememberMe: boolean = false
  ): Promise<{ accessToken: string; refreshToken: string }> {
    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      username: user.username,
      role: user.role,
    };

    // 🔥 FIXED: Access token expires in 1 hour (down from 7 days)
    const accessToken = this.jwtService.sign(payload, {
      secret: this.configService.get<string>('JWT_SECRET'),
      expiresIn: '1h', // 1 hour for better security
    });

    // 🔥 FIXED: Refresh token expires based on rememberMe
    // - rememberMe = true: 30 days
    // - rememberMe = false: 7 days
    const refreshTokenExpiry = rememberMe ? '30d' : '7d';
    const refreshToken = this.jwtService.sign(payload, {
      secret: this.configService.get<string>('JWT_REFRESH_SECRET'),
      expiresIn: refreshTokenExpiry,
    });

    // 🔥 FIXED: Store refresh token in database
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + (rememberMe ? 30 : 7));

    // Create a hash of refresh token for storage (don't store plain token)
    const tokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');

    try {
      await (this.prisma as any).refreshToken.create({
        data: {
          userId: user.id,
          token: tokenHash,
          expiresAt,
        },
      });

      this.logger.log(`Refresh token created for user: ${user.id} (expires: ${expiresAt.toISOString()})`);
    } catch (error) {
      this.logger.error(`Failed to store refresh token: ${error.message}`);
      // Continue anyway - token will still work but won't be in DB
    }

    return { accessToken, refreshToken };
  }

  async refreshToken(refreshToken: string): Promise<{ accessToken: string }> {
    try {
      const payload = this.jwtService.verify(refreshToken, {
        secret: this.configService.get<string>('JWT_REFRESH_SECRET'),
      });

      // 🔥 FIXED: Validate refresh token exists in database
      const tokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');
      const storedToken = await (this.prisma as any).refreshToken.findUnique({
        where: { token: tokenHash },
        include: { user: true },
      });

      if (!storedToken) {
        this.logger.warn(`Refresh token not found in database: ${payload.sub}`);
        throw new UnauthorizedException('Refresh token không hợp lệ');
      }

      // Check if token is expired
      if (storedToken.expiresAt < new Date()) {
        this.logger.warn(`Expired refresh token used: ${payload.sub}`);
        // Clean up expired token
        await (this.prisma as any).refreshToken.delete({ where: { id: storedToken.id } });
        throw new UnauthorizedException('Refresh token đã hết hạn');
      }

      const user = storedToken.user;

      if (!user || !user.isActive) {
        this.logger.warn(`Refresh token for inactive/deleted user: ${payload.sub}`);
        throw new UnauthorizedException('User không tồn tại hoặc đã bị khóa');
      }

      const newPayload: JwtPayload = {
        sub: user.id,
        email: user.email,
        username: user.username,
        role: user.role,
      };

      const accessToken = this.jwtService.sign(newPayload, {
        secret: this.configService.get<string>('JWT_SECRET'),
        expiresIn: '1h',
      });

      this.logger.log(`Access token refreshed for user: ${user.id}`);

      return { accessToken };
    } catch (error) {
      this.logger.error(`Refresh token error: ${error.message}`);
      // Chỉ lỗi xác thực mới là 401 (client sẽ xoá phiên). Lỗi hạ tầng (DB/PgBouncer đang khởi động lại
      // lúc deploy) phải là 5xx để client giữ phiên và thử lại, không đăng xuất oan.
      if (error instanceof UnauthorizedException) throw error;
      if (['JsonWebTokenError', 'TokenExpiredError', 'NotBeforeError'].includes(error?.name)) {
        throw new UnauthorizedException('Refresh token không hợp lệ');
      }
      throw new ServiceUnavailableException('Hệ thống đang bận, vui lòng thử lại sau.');
    }
  }

  async changePassword(userId: string, changePasswordDto: ChangePasswordDto): Promise<void> {
    const { currentPassword, newPassword, confirmNewPassword } = changePasswordDto;

    if (newPassword !== confirmNewPassword) {
      throw new BadRequestException('Mật khẩu mới xác nhận không khớp');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user || !user.password) {
      throw new UnauthorizedException('User không tồn tại hoặc không có mật khẩu');
    }

    const isCurrentPasswordValid = await bcrypt.compare(currentPassword, user.password);
    if (!isCurrentPasswordValid) {
      throw new UnauthorizedException('Mật khẩu hiện tại không đúng');
    }

    const hashedNewPassword = await bcrypt.hash(newPassword, 10);

    await this.prisma.user.update({
      where: { id: userId },
      data: { password: hashedNewPassword },
    });
  }

  /**
   * Tạo mật khẩu lần đầu cho tài khoản OAuth chưa có mật khẩu.
   * Không đòi currentPassword nhưng CHỈ cho phép khi password == null —
   * tài khoản đã có mật khẩu phải đi qua changePassword (chống chiếm
   * session rồi lén thay mật khẩu).
   */
  async setPassword(userId: string, dto: SetPasswordDto): Promise<void> {
    if (dto.newPassword !== dto.confirmNewPassword) {
      throw new BadRequestException('Mật khẩu xác nhận không khớp');
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new UnauthorizedException('User không tồn tại');
    }
    if (user.password) {
      throw new BadRequestException(
        'Tài khoản đã có mật khẩu — dùng chức năng đổi mật khẩu.',
      );
    }

    const hashedPassword = await bcrypt.hash(dto.newPassword, 10);
    await this.prisma.user.update({
      where: { id: userId },
      data: { password: hashedPassword },
    });

    this.logger.log(`User ${userId} đã tạo mật khẩu lần đầu (OAuth account)`);
  }

  /** Tài khoản đã có mật khẩu chưa — cho UI quyết định hiện Tạo/Đổi mật khẩu. */
  async isZaloLinked(userId: string): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { zaloId: true, provider: true },
    });
    return !!user?.zaloId || user?.provider === 'zalo';
  }

  /**
   * Gắn id Zalo vào tài khoản. Từ chối nếu id đó đã thuộc tài khoản khác
   * (không tự gộp dữ liệu hai tài khoản).
   */
  async linkZalo(userId: string, zaloId: string): Promise<'linked' | 'conflict'> {
    const owner = await this.prisma.user.findFirst({
      where: { OR: [{ zaloId }, { provider: 'zalo', providerId: zaloId }] },
      select: { id: true },
    });
    if (owner && owner.id !== userId) return 'conflict';
    await this.prisma.user.update({ where: { id: userId }, data: { zaloId } });
    return 'linked';
  }

  /** Tìm tài khoản đã liên kết Zalo (null nếu chưa có). */
  async findByZaloId(zaloId: string) {
    return this.prisma.user.findFirst({
      // provider='zalo': tài khoản tạo bằng Zalo trước khi bỏ đăng ký qua Zalo — vẫn cho vào
      where: {
        isActive: true,
        OR: [{ zaloId }, { provider: 'zalo', providerId: zaloId }],
      },
      select: { id: true },
    });
  }

  async hasPassword(userId: string): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { password: true },
    });
    return !!user?.password;
  }

  // ===== Password Reset (quên mật khẩu) =====
  async forgotPassword(email: string): Promise<{ success: boolean; message: string }> {
    // Luôn trả cùng một thông điệp — không tiết lộ email nào có đăng ký.
    const genericMessage =
      'Nếu email tồn tại trong hệ thống, chúng tôi đã gửi hướng dẫn đặt lại mật khẩu.';

    const normalizedEmail = email.trim();
    const user = await this.prisma.user.findFirst({
      where: { email: { equals: normalizedEmail, mode: 'insensitive' } },
    });

    if (!user) {
      this.logger.warn(`Forgot-password cho email không tồn tại: ${normalizedEmail}`);
      return { success: true, message: genericMessage };
    }

    try {
      const token = crypto.randomBytes(32).toString('hex');
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 giờ

      // Xoá token cũ của user này (chỉ giữ token mới nhất)
      await (this.prisma as any).passwordResetToken.deleteMany({
        where: { userId: user.id },
      });

      await (this.prisma as any).passwordResetToken.create({
        data: { userId: user.id, token, expiresAt },
      });

      await this.emailService.sendPasswordResetEmail(
        user.email,
        token,
        user.displayName || user.username,
      );

      this.logger.log(`Password reset email sent to: ${user.email}`);
    } catch (error) {
      // Vẫn trả generic message — không lộ lỗi nội bộ cho client.
      this.logger.error(`Failed to send password reset email: ${error.message}`);
    }

    return { success: true, message: genericMessage };
  }

  async resetPassword(
    token: string,
    newPassword: string,
    confirmNewPassword: string,
  ): Promise<{ success: boolean; message: string }> {
    if (newPassword !== confirmNewPassword) {
      throw new BadRequestException('Mật khẩu xác nhận không khớp');
    }

    const resetToken = await (this.prisma as any).passwordResetToken.findUnique({
      where: { token },
    });

    if (!resetToken) {
      throw new BadRequestException('Token không hợp lệ hoặc đã được sử dụng');
    }

    if (resetToken.expiresAt < new Date()) {
      await (this.prisma as any).passwordResetToken.delete({ where: { id: resetToken.id } });
      throw new BadRequestException('Token đã hết hạn. Vui lòng yêu cầu đặt lại mật khẩu mới');
    }

    const hashedPassword = await bcrypt.hash(newPassword, 12);

    await this.prisma.user.update({
      where: { id: resetToken.userId },
      data: { password: hashedPassword },
    });

    // Xoá token đã dùng (one-time use)
    await (this.prisma as any).passwordResetToken.delete({ where: { id: resetToken.id } });

    // Vô hiệu hoá mọi phiên cũ — buộc đăng nhập lại bằng mật khẩu mới.
    try {
      await (this.prisma as any).refreshToken.deleteMany({
        where: { userId: resetToken.userId },
      });
    } catch (error) {
      this.logger.error(`Failed to revoke refresh tokens after reset: ${error.message}`);
    }

    this.logger.log(`Password reset thành công cho user: ${resetToken.userId}`);

    return {
      success: true,
      message: 'Đặt lại mật khẩu thành công. Vui lòng đăng nhập bằng mật khẩu mới.',
    };
  }

  async logout(userId: string): Promise<void> {
    // 🔥 FIXED: Invalidate all refresh tokens for this user
    try {
      const result = await (this.prisma as any).refreshToken.deleteMany({
        where: { userId },
      });
      this.logger.log(`Logged out user ${userId} - deleted ${result.count} refresh tokens`);
    } catch (error) {
      this.logger.error(`Failed to delete refresh tokens on logout: ${error.message}`);
    }
  }

  // Create one-time code for OAuth (iOS Safari compatible)
  async createOneTimeCode(userId: string): Promise<string> {
    // Generate random code
    const code = crypto.randomBytes(32).toString('hex');

    // Store code with 10 minutes expiration (increased from 5 for slow connections)
    await (this.prisma as any).oAuthCode.create({
      data: {
        code,
        userId,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000), // 10 minutes
      },
    });

    return code;
  }

  // 🔥 UPDATED: Email Verification Methods
  async sendEmailVerification(userId: string, email: string, userName: string, strict = false): Promise<void> {
    // Generate verification token
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

    try {
      // Delete old tokens for this user
      await (this.prisma as any).emailVerificationToken.deleteMany({
        where: { userId },
      });

      // Store token in database
      await (this.prisma as any).emailVerificationToken.create({
        data: {
          userId,
          token,
          expiresAt,
        },
      });
    } catch (error: any) {
      this.logger.error(`Failed to store email verification token: ${error.message}`, error.stack);
      throw strict
        ? new ServiceUnavailableException('Hệ thống đang bận, vui lòng thử lại sau.')
        : new BadRequestException('Không thể gửi email xác thực');
    }

    try {
      // Send email
      await this.emailService.sendVerificationEmail(email, token, userName, strict);
      this.logger.log(`Email verification sent to: ${email}`);
    } catch (error: any) {
      this.logger.error(`Failed to send email verification: ${error.message}`);
      // strict = người dùng đang chờ thư: báo rõ là hệ thống gửi thư đang lỗi (503), khác lỗi dữ liệu
      throw strict
        ? new ServiceUnavailableException('Chưa gửi được thư xác minh, vui lòng thử lại sau hoặc liên hệ hỗ trợ.')
        : new BadRequestException('Không thể gửi email xác thực');
    }
  }

  async verifyEmail(token: string): Promise<{
    success: boolean;
    message: string;
    accessToken: string;
    refreshToken: string;
    user: any;
  }> {
    try {
      // Find token
      const verificationToken = await (this.prisma as any).emailVerificationToken.findUnique({
        where: { token },
        include: { user: true },
      });

      if (!verificationToken) {
        throw new BadRequestException('Token không hợp lệ hoặc đã hết hạn');
      }

      // Check if expired
      if (verificationToken.expiresAt < new Date()) {
        await (this.prisma as any).emailVerificationToken.delete({ where: { id: verificationToken.id } });
        throw new BadRequestException('Token đã hết hạn. Vui lòng yêu cầu gửi lại email xác thực');
      }

      // Link xác minh cấp trước lúc bị khoá không được dùng để mở khoá tài khoản.
      const current = await this.prisma.user.findUnique({
        where: { id: verificationToken.userId },
        select: { bannedAt: true },
      });
      if (current?.bannedAt) {
        throw new ForbiddenException('Tài khoản này đang bị khoá, vui lòng liên hệ quản trị viên');
      }

      // 🔥 UPDATE: Activate user account
      const user = await this.prisma.user.update({
        where: { id: verificationToken.userId },
        data: {
          emailVerified: true,
          isActive: true, // 🔥 Activate account
        },
        select: {
          id: true,
          email: true,
          username: true,
          displayName: true,
          avatar: true,
          role: true,
        },
      });

      // Delete used token
      await (this.prisma as any).emailVerificationToken.delete({ where: { id: verificationToken.id } });

      this.logger.log(`Email verified and account activated: ${user.email} (${user.id})`);

      // 🔥 NEW: Send welcome email
      await this.emailService.sendWelcomeEmail(user.email, user.displayName || user.username);

      // 🔥 NEW: Auto-login user by generating tokens
      const tokens = await this.generateTokens(
        {
          id: user.id,
          email: user.email,
          username: user.username,
          role: user.role,
        },
        false // Don't remember by default
      );

      return {
        success: true,
        message: 'Xác thực email thành công! Tài khoản của bạn đã được kích hoạt.',
        ...tokens,
        user: {
          id: user.id,
          email: user.email,
          username: user.username,
          displayName: user.displayName || user.username,
          avatar: user.avatar || this.generateAvatarPlaceholder(user.username, user.displayName || user.username),
          role: user.role,
        },
      };
    } catch (error) {
      this.logger.error(`Email verification failed: ${error.message}`);
      throw error;
    }
  }

  async resendEmailVerification(userId: string): Promise<void> {
    let user;
    try {
      user = await this.prisma.user.findUnique({ where: { id: userId } });
    } catch (err: any) {
      this.logger.error(`resendEmailVerification: lỗi DB đọc user ${userId}: ${err.message}`, err.stack);
      throw new ServiceUnavailableException('Hệ thống đang bận, vui lòng thử lại sau.');
    }

    if (!user) {
      throw new BadRequestException('User không tồn tại');
    }

    if ((user as any).bannedAt) {
      throw new ForbiddenException('Tài khoản này đang bị khoá, vui lòng liên hệ quản trị viên');
    }
    if (user.emailVerified) {
      throw new BadRequestException('Email đã được xác thực');
    }

    // Delete old tokens
    try {
      await (this.prisma as any).emailVerificationToken.deleteMany({ where: { userId } });
    } catch (err: any) {
      this.logger.error(`resendEmailVerification: lỗi DB xoá token cũ của ${userId}: ${err.message}`, err.stack);
      throw new ServiceUnavailableException('Hệ thống đang bận, vui lòng thử lại sau.');
    }

    // Send new verification (strict: báo lỗi SMTP thật cho người đang đăng nhập)
    await this.sendEmailVerification(userId, user.email, user.displayName || user.username, true);
  }

  async resendVerificationSafe(email: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.emailVerified || (user as any).bannedAt) return;
    await this.sendEmailVerification(user.id, user.email, user.displayName || user.username);
  }

  // Exchange one-time code for tokens
  async exchangeCode(code: string, meta?: { ip?: string; userAgent?: string }): Promise<{ accessToken: string; refreshToken: string }> {
    // Find and validate code
    const oauthCode = await (this.prisma as any).oAuthCode.findUnique({
      where: { code },
      include: { user: true },
    });

    if (!oauthCode) {
      throw new UnauthorizedException('Invalid or expired code');
    }

    if (oauthCode.expiresAt < new Date()) {
      // Clean up expired code
      await (this.prisma as any).oAuthCode.delete({ where: { code } });
      throw new UnauthorizedException('Code has expired');
    }

    // 🔥 FIXED: Don't check isActive here - OAuth users can login even if not verified
    // They will be prompted to verify email after login
    // if (!oauthCode.user.isActive) {
    //   throw new UnauthorizedException('User account is inactive');
    // }

    // Generate tokens
    const tokens = await this.generateTokens({
      id: oauthCode.user.id,
      email: oauthCode.user.email,
      username: oauthCode.user.username,
      role: oauthCode.user.role,
    });

    // Delete used code (one-time use)
    await (this.prisma as any).oAuthCode.delete({ where: { code } });

    // Google / Facebook / Zalo đều kết thúc ở bước đổi mã này
    await this.recordLoginAttempt(oauthCode.user.email || oauthCode.user.username, true, meta, 'oauth');

    return tokens;
  }

  // Complete email with code (for Facebook OAuth users without email)
  async completeEmailWithCode(code: string, email: string): Promise<{ accessToken: string; refreshToken: string }> {
    // Find and validate code
    const oauthCode = await (this.prisma as any).oAuthCode.findUnique({
      where: { code },
      include: { user: true },
    });

    if (!oauthCode) {
      throw new UnauthorizedException('Invalid or expired code');
    }

    if (oauthCode.expiresAt < new Date()) {
      await (this.prisma as any).oAuthCode.delete({ where: { code } });
      throw new UnauthorizedException('Code has expired');
    }

    // 🔥 FIXED: Don't check isActive - allow OAuth users to complete email even if not verified
    // if (!oauthCode.user.isActive) {
    //   throw new UnauthorizedException('User account is inactive');
    // }

    // Chỉ dành cho tài khoản chưa có email thật (Facebook/Zalo). Nếu không, mã OAuth một lần
    // có thể bị dùng để đổi email của tài khoản đã có email + mật khẩu.
    if (!/@(facebook|zalo)\.placeholder$/i.test(oauthCode.user.email || '')) {
      throw new ForbiddenException('Tài khoản này đã có email, không thể bổ sung lại');
    }
    await this.updateEmail(oauthCode.user.id, email);

    // Generate tokens with new email
    const tokens = await this.generateTokens({
      id: oauthCode.user.id,
      email: email,
      username: oauthCode.user.username,
      role: oauthCode.user.role,
    });

    // Delete used code (one-time use)
    await (this.prisma as any).oAuthCode.delete({ where: { code } });

    return tokens;
  }
}
