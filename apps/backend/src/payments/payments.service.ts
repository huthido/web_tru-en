import { Injectable, BadRequestException, NotFoundException, ServiceUnavailableException, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { WalletService } from '../wallet/wallet.service';
import { NotificationsService } from '../notifications/notifications.service';
import { VnpayProvider } from './providers/vnpay.provider';
import { AppleIapProvider } from './providers/apple-iap.provider';
import { appleAccountToken } from './apple-account-token';
import { GooglePlayProvider } from './providers/google-play.provider';
import { PaymentProvider, PaymentStatus, TransactionType, NotificationType, UserRole } from '@prisma/client';
import { randomUUID } from 'crypto';

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private prisma: PrismaService,
    private wallet: WalletService,
    private notifications: NotificationsService,
    private vnpay: VnpayProvider,
    private appleIap: AppleIapProvider,
    private googlePlay: GooglePlayProvider,
  ) {}

  /**
   * List coin packages on sale — used by the public shop page. Only active
   * packages, cheapest first. Behind the global JWT guard (must be logged in
   * to buy anyway).
   */
  async listActiveCoinPackages() {
    return this.prisma.coinPackage.findMany({
      where: { isActive: true },
      orderBy: { priceVND: 'asc' },
    });
  }

  /**
   * Create a pending Payment row + VNPay payment URL for the user to redirect to.
   */
  async createCoinPackagePayment(opts: {
    userId: string;
    packageId: string;
    provider: PaymentProvider;
    ipAddr: string;
    bankCode?: string;
  }) {
    const pkg = await this.prisma.coinPackage.findUnique({
      where: { id: opts.packageId },
    });
    if (!pkg || !pkg.isActive) {
      throw new NotFoundException('Coin package not found or inactive');
    }
    // Admin ẩn cổng VNPay trong Cài đặt → chặn cả API (không chỉ ẩn nút).
    if (opts.provider === PaymentProvider.VNPAY) {
      const settings = await this.prisma.settings.findFirst({
        select: { vnpayPaymentEnabled: true },
      });
      if (settings && !settings.vnpayPaymentEnabled) {
        throw new BadRequestException('Cổng VNPay hiện đang tắt, vui lòng chọn hình thức thanh toán khác');
      }
    }

    // Internal txnRef must be ≤100 chars (VNPay limit ~100). cuid + timestamp suffix.
    const txnRef = `${Date.now()}-${randomUUID().slice(0, 8)}`;

    const payment = await this.prisma.payment.create({
      data: {
        userId: opts.userId,
        packageId: pkg.id,
        provider: opts.provider,
        amount: pkg.priceVND,
        coinAmount: pkg.coinAmount,
        status: PaymentStatus.PENDING,
        txnRef,
      },
    });

    let payUrl: string;
    try {
      if (opts.provider === PaymentProvider.VNPAY) {
        payUrl = this.vnpay.buildPaymentUrl({
          txnRef,
          amountVND: pkg.priceVND,
          orderInfo: `Nap ${pkg.coinAmount} coin (${pkg.name}) - user ${opts.userId.slice(0, 8)}`,
          ipAddr: opts.ipAddr,
          bankCode: opts.bankCode,
        });
      } else {
        throw new BadRequestException(`Provider ${opts.provider} chưa được hỗ trợ`);
      }
    } catch (err) {
      // Provider fail (vd VNPay env chưa cấu hình) — xoá Payment PENDING orphan
      // để không tích rác trong DB. catch lỗi delete để giữ error gốc bubble lên.
      await this.prisma.payment
        .delete({ where: { id: payment.id } })
        .catch(() => undefined);
      throw err;
    }

    return { payment, payUrl };
  }

  /**
   * Handle VNPay IPN (server-to-server). Idempotent: safe to call multiple times.
   * Returns the response body VNPay expects.
   */
  async handleVnpayIpn(params: Record<string, string>) {
    const result = this.vnpay.verifyCallback(params);

    if (!result.valid) {
      this.logger.warn(`VNPay IPN invalid signature: ${JSON.stringify(params)}`);
      return { RspCode: '97', Message: 'Invalid signature' };
    }
    if (!result.txnRef) {
      return { RspCode: '01', Message: 'Order not found' };
    }

    const payment = await this.prisma.payment.findUnique({
      where: { txnRef: result.txnRef },
    });
    if (!payment) {
      return { RspCode: '01', Message: 'Order not found' };
    }

    // Idempotency — if already completed, just confirm.
    if (payment.status === PaymentStatus.COMPLETED) {
      return { RspCode: '02', Message: 'Order already confirmed' };
    }

    if (result.amountVND !== payment.amount) {
      await this.prisma.payment.update({
        where: { id: payment.id },
        data: { status: PaymentStatus.FAILED, providerData: params as any },
      });
      return { RspCode: '04', Message: 'Invalid amount' };
    }

    if (!result.success) {
      await this.prisma.payment.update({
        where: { id: payment.id },
        data: {
          status: PaymentStatus.FAILED,
          providerTxn: result.providerTxn,
          providerData: params as any,
        },
      });
      return { RspCode: '00', Message: 'Confirm Success' }; // VNPay wants 00 even for failure ack
    }

    // SUCCESS — credit wallet and mark COMPLETED in a single transaction.
    // VNPay retries IPN, so two calls can race past the COMPLETED check above.
    // The conditional updateMany (status != COMPLETED) is the atomic guard:
    // only the request that actually flips the row (count === 1) credits yêu,
    // the loser skips crediting → không cộng yêu 2 lần cho một lần nạp.
    const credited = await this.prisma.$transaction(async (tx) => {
      const flip = await tx.payment.updateMany({
        where: { id: payment.id, status: { not: PaymentStatus.COMPLETED } },
        data: {
          status: PaymentStatus.COMPLETED,
          paidAt: new Date(),
          providerTxn: result.providerTxn,
          providerData: params as any,
        },
      });

      if (flip.count !== 1) {
        // Một IPN đồng thời đã hoàn tất trước — không credit lần nữa.
        return false;
      }

      // VNPay top-up is a real-money purchase → credits the purchased bucket
      // (spendable but not withdrawable). Same path will be used by future
      // Apple IAP / Google Play webhooks for Apple §3.1.1 compliance.
      const wallet = await this.wallet.creditPurchasedExternal(
        tx,
        payment.userId,
        payment.coinAmount,
      );

      await tx.coinTransaction.create({
        data: {
          walletId: wallet.id,
          amount: payment.coinAmount,
          type: TransactionType.DEPOSIT,
          description: `VNPay top-up (txn ${result.providerTxn || payment.txnRef})`,
          referenceId: payment.id,
        },
      });
      return true;
    });

    if (!credited) {
      return { RspCode: '02', Message: 'Order already confirmed' };
    }

    return { RspCode: '00', Message: 'Confirm Success' };
  }

  /**
   * Handle the redirect-back URL — same verification as IPN but UI-facing.
   * Frontend should poll /payments/:id afterwards for the authoritative status
   * (since IPN may arrive before the redirect).
   */
  async handleVnpayReturn(params: Record<string, string>) {
    const result = this.vnpay.verifyCallback(params);
    return {
      valid: result.valid,
      success: result.success,
      txnRef: result.txnRef,
      responseCode: result.responseCode,
    };
  }

  async getPayment(id: string, userId: string) {
    const payment = await this.prisma.payment.findFirst({
      where: { id, userId },
      include: { package: true },
    });
    if (!payment) throw new NotFoundException('Payment not found');
    return payment;
  }

  async listMyPayments(userId: string, limit = 20) {
    return this.prisma.payment.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: { package: { select: { name: true, coinAmount: true } } },
    });
  }

  // ─── Thanh toán thủ công (chuyển khoản ngân hàng, admin xác nhận tay) ──
  // Kênh nạp offline khi chưa có cổng online: user tạo yêu cầu → nhận STK + ảnh
  // QR VietQR + mã tham chiếu (nội dung CK) → chuyển khoản → admin đối soát và
  // "kích hoạt bằng tay" ở trang duyệt. Coin vào purchasedBalance (không rút được),
  // đi qua cùng đường creditPurchasedExternal như VNPay/Apple/Google.

  /**
   * Đọc + kiểm tra cấu hình chuyển khoản thủ công từ Settings. Ném lỗi rõ ràng
   * nếu admin bật tính năng nhưng chưa nhập đủ thông tin ngân hàng.
   */
  private async getManualConfigOrThrow() {
    const s = await this.prisma.settings.findFirst({
      select: {
        manualPaymentEnabled: true,
        manualPaymentBankBin: true,
        manualPaymentBankName: true,
        manualPaymentAccountNumber: true,
        manualPaymentAccountHolder: true,
        manualPaymentInstructions: true,
      },
    });
    if (!s?.manualPaymentEnabled) {
      throw new BadRequestException('Thanh toán bằng chuyển khoản đang tắt.');
    }
    if (!s.manualPaymentBankBin || !s.manualPaymentAccountNumber || !s.manualPaymentAccountHolder) {
      throw new BadRequestException(
        'Kênh chuyển khoản chưa được cấu hình đầy đủ. Vui lòng liên hệ quản trị viên.',
      );
    }
    return s;
  }

  /**
   * Dựng URL ảnh QR động theo chuẩn VietQR (img.vietqr.io). Template compact2
   * hiển thị logo ngân hàng + số tiền + nội dung CK đã điền sẵn — người dùng chỉ
   * cần quét bằng app ngân hàng và xác nhận.
   */
  private buildVietQrUrl(opts: {
    bankBin: string;
    accountNumber: string;
    accountHolder: string;
    amount: number;
    addInfo: string;
  }) {
    const base = `https://img.vietqr.io/image/${encodeURIComponent(opts.bankBin)}-${encodeURIComponent(opts.accountNumber)}-compact2.png`;
    const qs = new URLSearchParams({
      amount: String(opts.amount),
      addInfo: opts.addInfo,
      accountName: opts.accountHolder,
    });
    return `${base}?${qs.toString()}`;
  }

  /**
   * Tạo yêu cầu nạp yêu qua chuyển khoản thủ công cho một gói. Trả về hướng dẫn
   * chuyển khoản (STK, số tiền, mã tham chiếu, ảnh QR). Payment ở trạng thái
   * PENDING cho tới khi admin xác nhận.
   */
  async createManualPayment(opts: { userId: string; packageId: string }) {
    const cfg = await this.getManualConfigOrThrow();

    const pkg = await this.prisma.coinPackage.findUnique({ where: { id: opts.packageId } });
    if (!pkg || !pkg.isActive) {
      throw new NotFoundException('Coin package not found or inactive');
    }

    // Giới hạn số yêu cầu PENDING treo để tránh spam / rác DB. 5 là đủ; user nên
    // hoàn tất hoặc đợi admin xử lý trước khi tạo thêm.
    const pending = await this.prisma.payment.count({
      where: { userId: opts.userId, provider: PaymentProvider.MANUAL, status: PaymentStatus.PENDING },
    });
    if (pending >= 5) {
      throw new BadRequestException(
        'Bạn đang có quá nhiều yêu cầu chuyển khoản chờ xác nhận. Vui lòng hoàn tất hoặc đợi admin duyệt.',
      );
    }

    // Mã tham chiếu ngắn, dễ gõ vào nội dung CK, đồng thời là txnRef (unique).
    const reference = await this.generateManualReference();

    const payment = await this.prisma.payment.create({
      data: {
        userId: opts.userId,
        packageId: pkg.id,
        provider: PaymentProvider.MANUAL,
        amount: pkg.priceVND,
        coinAmount: pkg.coinAmount,
        status: PaymentStatus.PENDING,
        txnRef: reference,
      },
    });

    const qrUrl = this.buildVietQrUrl({
      bankBin: cfg.manualPaymentBankBin!,
      accountNumber: cfg.manualPaymentAccountNumber!,
      accountHolder: cfg.manualPaymentAccountHolder!,
      amount: pkg.priceVND,
      addInfo: reference,
    });

    return {
      paymentId: payment.id,
      reference,
      status: payment.status,
      amount: pkg.priceVND,
      coinAmount: pkg.coinAmount,
      packageName: pkg.name,
      bank: {
        bankName: cfg.manualPaymentBankName,
        bankBin: cfg.manualPaymentBankBin,
        accountNumber: cfg.manualPaymentAccountNumber,
        accountHolder: cfg.manualPaymentAccountHolder,
        instructions: cfg.manualPaymentInstructions || null,
      },
      qrUrl,
    };
  }

  /** Sinh mã tham chiếu duy nhất dạng NAP + 8 hex, retry nếu đụng unique. */
  private async generateManualReference(): Promise<string> {
    for (let i = 0; i < 5; i++) {
      const ref = `NAP${randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;
      const exists = await this.prisma.payment.findUnique({ where: { txnRef: ref } });
      if (!exists) return ref;
    }
    // Cực hiếm — fallback thêm timestamp cho chắc chắn unique.
    return `NAP${Date.now().toString(36).toUpperCase()}`;
  }

  /**
   * User bấm "Tôi đã chuyển khoản". Không tự cộng yêu — chỉ đánh dấu vào
   * providerData rồi báo cho toàn bộ admin để họ chủ động đối soát lại, phòng
   * trường hợp sót SMS/thông báo biến động số dư từ ngân hàng.
   *
   * Có cooldown 10 phút giữa 2 lần báo để user sốt ruột bấm liên tục không
   * spam thông báo của admin.
   */
  async claimManualPaymentPaid(userId: string, paymentId: string) {
    const payment = await this.prisma.payment.findFirst({
      where: { id: paymentId, userId },
    });
    if (!payment) throw new NotFoundException('Không tìm thấy giao dịch');
    if (payment.provider !== PaymentProvider.MANUAL) {
      throw new BadRequestException('Giao dịch này không phải chuyển khoản thủ công');
    }
    if (payment.status === PaymentStatus.COMPLETED) {
      throw new BadRequestException('Giao dịch đã được xác nhận, yêu đã vào ví của bạn.');
    }
    if (payment.status !== PaymentStatus.PENDING) {
      throw new BadRequestException(`Giao dịch không còn chờ xử lý (hiện: ${payment.status})`);
    }

    const prev = (payment.providerData as any) || {};
    const lastAt = prev.userClaimedPaidAt ? new Date(prev.userClaimedPaidAt).getTime() : 0;
    const COOLDOWN_MS = 10 * 60 * 1000;
    if (lastAt && Date.now() - lastAt < COOLDOWN_MS) {
      const waitMin = Math.ceil((COOLDOWN_MS - (Date.now() - lastAt)) / 60000);
      throw new BadRequestException(
        `Bạn vừa báo rồi — admin đang kiểm tra. Vui lòng đợi thêm ${waitMin} phút trước khi báo lại.`,
      );
    }

    const now = new Date();
    const claimCount = (Number(prev.userClaimCount) || 0) + 1;
    const updated = await this.prisma.payment.update({
      where: { id: payment.id },
      data: {
        providerData: {
          ...prev,
          userClaimedPaidAt: now.toISOString(),
          userClaimCount: claimCount,
        } as any,
      },
    });

    // Báo cho tất cả admin. Số admin rất ít nên notify từng người là đủ và
    // dùng lại đường notifyUser (đã có SSE + push) thay vì broadcast theo role.
    const [user, admins] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { username: true, displayName: true },
      }),
      this.prisma.user.findMany({
        where: { role: UserRole.ADMIN, isActive: true },
        select: { id: true },
      }),
    ]);
    const who = user?.displayName || user?.username || 'Người dùng';
    for (const admin of admins) {
      this.notifications
        .notifyUser(admin.id, {
          title: 'Người dùng báo đã chuyển khoản',
          content: `${who} báo đã chuyển ${payment.amount.toLocaleString('vi-VN')}₫ cho mã ${payment.txnRef}${claimCount > 1 ? ` (lần ${claimCount})` : ''}. Vui lòng đối soát sao kê và xác nhận.`,
          type: NotificationType.WARNING,
          actionUrl: '/quan-tri/thanh-toan',
        })
        .catch((e) => this.logger.warn(`notify admin claim failed: ${e?.message}`));
    }

    this.logger.log(
      `Manual payment ${payment.id} (${payment.txnRef}) claimed paid by user ${userId} — notified ${admins.length} admin(s)`,
    );
    return updated;
  }

  // ─── Admin: duyệt thanh toán thủ công ─────────────────────────────────

  /**
   * Danh sách yêu cầu chuyển khoản thủ công cho trang duyệt của admin.
   * `search` (tuỳ chọn): đối soát nhanh — khớp mã tham chiếu (txnRef, nội dung
   * CK) hoặc username/tên/email người nạp. Admin dán mã từ sao kê để tìm đúng
   * đơn cần duyệt.
   */
  async listManualPayments(status?: PaymentStatus, search?: string, limit = 100) {
    const trimmed = search?.trim();
    return this.prisma.payment.findMany({
      where: {
        provider: PaymentProvider.MANUAL,
        ...(status ? { status } : {}),
        ...(trimmed
          ? {
              OR: [
                { txnRef: { contains: trimmed, mode: 'insensitive' } },
                { user: { username: { contains: trimmed, mode: 'insensitive' } } },
                { user: { displayName: { contains: trimmed, mode: 'insensitive' } } },
                { user: { email: { contains: trimmed, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: {
        package: { select: { name: true, coinAmount: true } },
        user: { select: { id: true, username: true, displayName: true, email: true } },
      },
    });
  }

  /**
   * Admin "kích hoạt bằng tay" một yêu cầu chuyển khoản: credit ví (purchased)
   * + đánh dấu COMPLETED + ghi CoinTransaction + báo user. Idempotent: nếu đã
   * COMPLETED thì trả về nguyên trạng, không cộng yêu lần hai.
   */
  async confirmManualPayment(adminId: string, paymentId: string) {
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment) throw new NotFoundException('Không tìm thấy giao dịch');
    if (payment.provider !== PaymentProvider.MANUAL) {
      throw new BadRequestException('Giao dịch này không phải chuyển khoản thủ công');
    }
    if (payment.status === PaymentStatus.COMPLETED) {
      return payment; // idempotent — tránh cộng yêu hai lần khi bấm trùng
    }
    if (payment.status !== PaymentStatus.PENDING) {
      throw new BadRequestException(`Chỉ xác nhận được giao dịch đang chờ (hiện: ${payment.status})`);
    }

    const admin = await this.prisma.user.findUnique({
      where: { id: adminId },
      select: { username: true, displayName: true },
    });
    const adminLabel = admin?.displayName || admin?.username || 'admin';

    const updated = await this.prisma.$transaction(async (tx) => {
      // updateMany có điều kiện PENDING là chốt atomic: nếu admin bấm trùng /
      // hai request chạy song song, chỉ request thắng race (count === 1) mới
      // credit ví — không cộng yêu hai lần.
      const flip = await tx.payment.updateMany({
        where: { id: payment.id, status: PaymentStatus.PENDING },
        data: {
          status: PaymentStatus.COMPLETED,
          paidAt: new Date(),
          providerTxn: `manual-${adminId}`,
          // Merge để không xoá dấu vết user đã bấm "đã chuyển khoản" (audit).
          providerData: {
            ...((payment.providerData as any) || {}),
            confirmedBy: adminId,
            confirmedByLabel: adminLabel,
            confirmedAt: new Date().toISOString(),
          } as any,
        },
      });

      if (flip.count !== 1) {
        return null; // request khác đã xử lý — bỏ qua, không credit
      }

      const wallet = await this.wallet.creditPurchasedExternal(tx, payment.userId, payment.coinAmount);
      await tx.coinTransaction.create({
        data: {
          walletId: wallet.id,
          amount: payment.coinAmount,
          type: TransactionType.DEPOSIT,
          description: `Nạp yêu qua chuyển khoản (mã ${payment.txnRef}) — xác nhận bởi ${adminLabel}`,
          referenceId: payment.id,
        },
      });
      return tx.payment.findUnique({ where: { id: payment.id } });
    });

    if (!updated) {
      // Đã được xác nhận bởi một request đồng thời — trả nguyên trạng, không báo lại.
      return this.prisma.payment.findUnique({ where: { id: payment.id } });
    }

    this.notifications
      .notifyUser(payment.userId, {
        title: 'Nạp yêu thành công',
        content: `Yêu cầu chuyển khoản ${payment.txnRef} đã được xác nhận. ${payment.coinAmount.toLocaleString('vi-VN')} yêu đã được cộng vào ví của bạn.`,
        type: NotificationType.COIN_DEPOSITED,
        actionUrl: '/vi-xu',
      })
      .catch((e) => this.logger.warn(`notify confirm manual failed: ${e?.message}`));

    this.logger.log(
      `Manual payment ${payment.id} confirmed by ${adminLabel} (+${payment.coinAmount} coins to user ${payment.userId})`,
    );
    return updated;
  }

  /**
   * Admin từ chối một yêu cầu chuyển khoản (không nhận được tiền / sai nội dung).
   * Đánh dấu CANCELLED + lưu lý do + báo user. Không đụng tới ví.
   */
  async rejectManualPayment(adminId: string, paymentId: string, reason?: string) {
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment) throw new NotFoundException('Không tìm thấy giao dịch');
    if (payment.provider !== PaymentProvider.MANUAL) {
      throw new BadRequestException('Giao dịch này không phải chuyển khoản thủ công');
    }
    if (payment.status !== PaymentStatus.PENDING) {
      throw new BadRequestException(`Chỉ từ chối được giao dịch đang chờ (hiện: ${payment.status})`);
    }
    const trimmed = (reason || '').trim().slice(0, 500);

    const updated = await this.prisma.payment.update({
      where: { id: payment.id },
      data: {
        status: PaymentStatus.CANCELLED,
        // Merge — giữ lại userClaimedPaidAt để về sau còn tra cứu khiếu nại.
        providerData: {
          ...((payment.providerData as any) || {}),
          rejectedBy: adminId,
          reason: trimmed || null,
          rejectedAt: new Date().toISOString(),
        } as any,
      },
    });

    this.notifications
      .notifyUser(payment.userId, {
        title: 'Yêu cầu nạp yêu bị từ chối',
        content: `Yêu cầu chuyển khoản ${payment.txnRef} đã bị từ chối.${trimmed ? ' Lý do: ' + trimmed : ''} Nếu bạn đã chuyển khoản, vui lòng liên hệ hỗ trợ.`,
        type: NotificationType.WARNING,
        actionUrl: '/vi-xu',
      })
      .catch((e) => this.logger.warn(`notify reject manual failed: ${e?.message}`));

    return updated;
  }

  /**
   * Admin thu hồi một đơn chuyển khoản ĐÃ xác nhận nhầm (thực tế không nhận
   * được tiền). Trừ lại yêu đã cộng — tối đa phần yêu nạp còn lại, không bao giờ
   * âm; nếu user đã tiêu hết thì nền tảng chịu phần chênh (không truy thu
   * earnedBalance của họ). Chuyển trạng thái REFUNDED + báo user.
   */
  async revertManualPayment(adminId: string, paymentId: string, reason?: string) {
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment) throw new NotFoundException('Không tìm thấy giao dịch');
    if (payment.provider !== PaymentProvider.MANUAL) {
      throw new BadRequestException('Giao dịch này không phải chuyển khoản thủ công');
    }
    if (payment.status === PaymentStatus.REFUNDED) {
      throw new BadRequestException('Giao dịch đã được thu hồi trước đó');
    }
    if (payment.status !== PaymentStatus.COMPLETED) {
      throw new BadRequestException(
        `Chỉ thu hồi được giao dịch đã xác nhận (hiện: ${payment.status})`,
      );
    }
    const trimmed = (reason || '').trim().slice(0, 500);

    const admin = await this.prisma.user.findUnique({
      where: { id: adminId },
      select: { username: true, displayName: true },
    });
    const adminLabel = admin?.displayName || admin?.username || 'admin';

    await this.clawbackPaymentRow(
      payment,
      `Admin ${adminLabel} thu hồi xác nhận nhầm${trimmed ? ' — ' + trimmed : ''}`,
    );

    const updated = await this.prisma.payment.update({
      where: { id: payment.id },
      data: {
        providerData: {
          ...((payment.providerData as any) || {}),
          revertedBy: adminId,
          revertedByLabel: adminLabel,
          revertedAt: new Date().toISOString(),
          revertReason: trimmed || null,
        } as any,
      },
    });

    this.notifications
      .notifyUser(payment.userId, {
        title: 'Giao dịch nạp yêu bị thu hồi',
        content: `Giao dịch ${payment.txnRef} (${payment.coinAmount.toLocaleString('vi-VN')} yêu) đã bị thu hồi do xác nhận nhầm.${trimmed ? ' Lý do: ' + trimmed : ''} Nếu bạn đã chuyển tiền thật, vui lòng liên hệ hỗ trợ.`,
        type: NotificationType.WARNING,
        actionUrl: '/vi-xu',
      })
      .catch((e) => this.logger.warn(`notify revert manual failed: ${e?.message}`));

    this.logger.log(`Manual payment ${payment.id} reverted by ${adminLabel}`);
    return updated;
  }

  // ─── Apple IAP / Google Play redeem flow ──────────────────────────────
  // Mobile clients (iOS / Android) complete a purchase with the local store
  // SDK, then POST the resulting receipt to us. We verify with Apple/Google,
  // map productId → CoinPackage, credit the user's purchasedBalance. Apple
  // §3.1.1 / Google Play §4.3: coins from this path are NOT withdrawable —
  // WalletService.creditPurchasedExternal enforces that automatically.

  /**
   * APPLE_IAP_SANDBOX=true (dev) cho mọi người; còn lại chỉ user id trong danh
   * sách. Không dùng email: người dùng tự đổi được mà không cần xác minh.
   */
  private canUseAppleSandbox(userId: string): boolean {
    if (process.env.APPLE_IAP_SANDBOX === 'true') return true;
    return (process.env.APPLE_IAP_SANDBOX_USER_IDS || '')
      .split(',')
      .map((id) => id.trim())
      .includes(userId);
  }

  /**
   * Verify an Apple App Store purchase and credit the wallet. Idempotent
   * by Apple's transactionId — replays are no-ops.
   */
  async redeemAppleIap(opts: {
    userId: string;
    productId: string;
    transactionId: string;
    receipt: string;
  }) {
    if (!opts.productId || !opts.transactionId || !opts.receipt) {
      throw new BadRequestException('Thiếu productId, transactionId hoặc receipt');
    }

    // 1. Idempotency — replays of the same Apple transactionId must not credit twice.
    const existing = await this.prisma.payment.findFirst({
      where: { provider: PaymentProvider.APPLE_IAP, providerTxn: opts.transactionId },
    });
    // Bản ghi FAILED không phải "đã xử lý": phải xác thực lại. Trả 200 cho nó
    // thì app đóng giao dịch và người mua mất tiền mà không có yêu.
    if (existing && existing.status !== PaymentStatus.FAILED) {
      this.logger.log(`Apple IAP replay for txn ${opts.transactionId} — returning existing payment ${existing.id} (owner ${existing.userId}, caller ${opts.userId})`);
      // Máy dùng chung: vẫn báo thành công để app đóng giao dịch, nhưng không
      // trả dữ liệu thanh toán của tài khoản khác.
      if (existing.userId !== opts.userId) {
        return { payment: null, alreadyCredited: existing.status === PaymentStatus.COMPLETED };
      }
      return { payment: existing, alreadyCredited: existing.status === PaymentStatus.COMPLETED };
    }

    // 2. Map productId → server CoinPackage. Mobile-sold packages must have
    //    appleProductId populated (admin sets it in the package config).
    const pkg = await this.prisma.coinPackage.findUnique({
      where: { appleProductId: opts.productId },
    });
    if (!pkg || !pkg.isActive) {
      throw new NotFoundException(`Không tìm thấy gói coin cho productId "${opts.productId}" (cấu hình appleProductId trên CoinPackage).`);
    }

    // 3. Verify with Apple. Provider returns valid=false until real impl is wired.
    let result = await this.appleIap.verifyPurchase({
      productId: opts.productId,
      transactionId: opts.transactionId,
      receipt: opts.receipt,
    });
    // Chỉ tài khoản đã mua mới được nhận yêu.
    if (result.valid && result.appAccountToken?.toLowerCase() !== appleAccountToken(opts.userId)) {
      const error = result.appAccountToken
        ? 'Giao dịch này được mua bằng tài khoản YÊU khác. Hãy đăng nhập tài khoản đó rồi bấm Khôi phục giao dịch.'
        : `Giao dịch không có mã tài khoản, vui lòng liên hệ hỗ trợ kèm mã giao dịch ${opts.transactionId}.`;
      result = { ...result, valid: false, error };
    }
    // Mua sandbox không mất tiền thật, mà yêu nạp donate được rồi rút ra → chỉ
    // cộng cho tài khoản thử nghiệm đã khai (tester, tài khoản demo gửi Apple).
    if (result.valid && result.environment === 'Sandbox' && !this.canUseAppleSandbox(opts.userId)) {
      this.logger.warn(`Apple IAP sandbox txn ${opts.transactionId} bị từ chối cho user ${opts.userId}`);
      result = { ...result, valid: false, error: 'Tài khoản này không được dùng giao dịch thử nghiệm (sandbox)' };
    }
    if (!result.valid) {
      // Persist a FAILED payment for audit even though no coins move.
      this.logger.warn(`Apple IAP txn ${opts.transactionId} (user ${opts.userId}) không hợp lệ: ${result.error}`);
      if (existing) {
        // Lưu lý do của lần thử mới nhất.
        await this.prisma.payment.updateMany({
          where: { id: existing.id, status: PaymentStatus.FAILED },
          data: { providerData: result as any },
        });
      } else {
        await this.prisma.payment.create({
          data: {
            userId: opts.userId,
            packageId: pkg.id,
            provider: PaymentProvider.APPLE_IAP,
            amount: pkg.priceVND, // server's reference price (Apple decides actual)
            coinAmount: pkg.coinAmount,
            status: PaymentStatus.FAILED,
            txnRef: `apple-${opts.transactionId}`,
            providerTxn: opts.transactionId,
            providerData: result as any,
          },
        });
      }
      throw new BadRequestException(result.error || 'Apple IAP verification failed');
    }

    // 4. Credit atomic + record. Use Apple transactionId as providerTxn so
    //    the unique-lookup in step 1 catches future replays.
    const sandbox = result.environment === 'Sandbox';
    const payment = await this.prisma.$transaction(async (tx) => {
      const data = {
        userId: opts.userId,
        packageId: pkg.id,
        provider: PaymentProvider.APPLE_IAP,
        amount: pkg.priceVND,
        coinAmount: pkg.coinAmount,
        status: PaymentStatus.COMPLETED,
        txnRef: `apple-${opts.transactionId}`,
        providerTxn: opts.transactionId,
        providerData: result.raw as any,
        paidAt: new Date(),
      };
      let created;
      if (existing) {
        // Điều kiện status=FAILED để hai request đồng thời không cộng yêu hai lần.
        const claimed = await tx.payment.updateMany({
          where: { id: existing.id, status: PaymentStatus.FAILED },
          data,
        });
        if (claimed.count !== 1) {
          throw new BadRequestException('Giao dịch đang được xử lý, vui lòng thử lại');
        }
        created = await tx.payment.findUniqueOrThrow({ where: { id: existing.id } });
      } else {
        created = await tx.payment.create({ data });
      }

      const wallet = await this.wallet.creditPurchasedExternal(
        tx,
        opts.userId,
        pkg.coinAmount,
      );
      await tx.coinTransaction.create({
        data: {
          walletId: wallet.id,
          amount: pkg.coinAmount,
          type: TransactionType.DEPOSIT,
          description: `Apple IAP${sandbox ? ' SANDBOX' : ''} (${pkg.name}, txn ${opts.transactionId})`,
          referenceId: created.id,
        },
      });
      return created;
    });

    return { payment, alreadyCredited: false };
  }

  /**
   * Verify a Google Play Billing purchase and credit the wallet. Idempotent
   * by Google's orderId — replays are no-ops.
   */
  async redeemGooglePlay(opts: {
    userId: string;
    productId: string;
    purchaseToken: string;
  }) {
    if (!opts.productId || !opts.purchaseToken) {
      throw new BadRequestException('Thiếu productId hoặc purchaseToken');
    }

    // 1. Verify with Google first to learn the orderId — Google's orderId is
    //    the authoritative idempotency key (purchaseToken can rotate on
    //    Subscriptions but is unique enough for consumables). Skeleton:
    //    valid=false until real impl is wired.
    const result = await this.googlePlay.verifyPurchase({
      productId: opts.productId,
      purchaseToken: opts.purchaseToken,
    });

    // 2. Map productId → server CoinPackage.
    const pkg = await this.prisma.coinPackage.findUnique({
      where: { googleProductId: opts.productId },
    });
    if (!pkg || !pkg.isActive) {
      throw new NotFoundException(`Không tìm thấy gói coin cho productId "${opts.productId}" (cấu hình googleProductId trên CoinPackage).`);
    }

    if (!result.valid) {
      await this.prisma.payment.create({
        data: {
          userId: opts.userId,
          packageId: pkg.id,
          provider: PaymentProvider.GOOGLE_PLAY,
          amount: pkg.priceVND,
          coinAmount: pkg.coinAmount,
          status: PaymentStatus.FAILED,
          txnRef: `google-${opts.purchaseToken.slice(0, 32)}`,
          providerTxn: result.transactionId || null,
          providerData: result as any,
        },
      });
      throw new BadRequestException(result.error || 'Google Play verification failed');
    }

    const orderId = result.transactionId!;

    // 3. Idempotency after we have orderId. Replays no-op.
    const existing = await this.prisma.payment.findFirst({
      where: { provider: PaymentProvider.GOOGLE_PLAY, providerTxn: orderId },
    });
    if (existing) {
      this.logger.log(`Google Play replay for order ${orderId} — returning existing payment ${existing.id} (owner ${existing.userId}, caller ${opts.userId})`);
      if (existing.userId !== opts.userId) {
        return { payment: null, alreadyCredited: existing.status === PaymentStatus.COMPLETED };
      }
      return { payment: existing, alreadyCredited: existing.status === PaymentStatus.COMPLETED };
    }

    // 4. Credit atomic + record.
    const payment = await this.prisma.$transaction(async (tx) => {
      const created = await tx.payment.create({
        data: {
          userId: opts.userId,
          packageId: pkg.id,
          provider: PaymentProvider.GOOGLE_PLAY,
          amount: pkg.priceVND,
          coinAmount: pkg.coinAmount,
          status: PaymentStatus.COMPLETED,
          txnRef: `google-${orderId}`,
          providerTxn: orderId,
          // Lưu purchaseToken để webhook hoàn tiền/đối soát tay tra lại được giao dịch (Google không trả token trong `raw`).
          providerData: { ...((result.raw as object) ?? {}), purchaseToken: opts.purchaseToken } as any,
          paidAt: new Date(),
        },
      });

      const wallet = await this.wallet.creditPurchasedExternal(
        tx,
        opts.userId,
        pkg.coinAmount,
      );
      await tx.coinTransaction.create({
        data: {
          walletId: wallet.id,
          amount: pkg.coinAmount,
          type: TransactionType.DEPOSIT,
          description: `Google Play (${pkg.name}, order ${orderId})`,
          referenceId: created.id,
        },
      });
      return created;
    });

    return { payment, alreadyCredited: false };
  }

  /**
   * Handle Apple App Store Server Notifications V2. Body shape:
   *   { signedPayload: <JWS> }
   * Decode outer JWS → { notificationType, subtype?, data: { signedTransactionInfo } }.
   * For REFUND / REVOKE-style events we decode the inner transaction JWS to
   * find Apple's transactionId, look up our Payment row (idempotency key =
   * providerTxn), mark it REFUNDED and best-effort claw back the credited
   * coins (capped at remaining purchasedBalance — author may have spent them).
   *
   * Signature verification on the outer JWS is intentionally skipped here.
   * Apple requires HTTPS, and the App Store Server Notifications endpoint
   * is configured per-app in App Store Connect — an attacker who can reach
   * /payments/apple/webhook still cannot forge a transactionId we didn't
   * already issue. Tighten later by validating the x5c chain against
   * Apple's StoreKit root CA if higher assurance is needed.
   */
  async handleAppleWebhook(body: unknown) {
    try {
      const signedPayload = (body as any)?.signedPayload;
      if (!signedPayload || typeof signedPayload !== 'string') {
        this.logger.warn('Apple webhook missing signedPayload');
        return { ok: true };
      }
      let outer: any;
      try {
        outer = this.appleIap.decodeNotificationPayload(signedPayload);
      } catch (verifyErr: any) {
        // Xác thực lỗi (giả mạo, hoặc logic kiểm x5c của mình sai/Apple đổi chuỗi): trả 5xx để Apple gửi lại
        // sau khi sửa (đó là cơ chế đối soát). KHÔNG log payload thô: người gọi chưa xác thực quyết định nội dung log.
        const raw = String(signedPayload);
        const clean = (v: unknown) =>
          typeof v === 'string' || typeof v === 'number' ? String(v).replace(/[^\w.\-:/ ]/g, '?').slice(0, 80) : '?';
        const peek = (jws: unknown): any => {
          try {
            const part = String(jws).split('.')[1] ?? '';
            return JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
          } catch {
            return {};
          }
        };
        // CHƯA XÁC THỰC — chỉ để đối soát tay khi hoàn tiền thật bị lỡ, tuyệt đối không dùng để thu hồi xu.
        const unverified = peek(raw);
        const unverifiedTxn = peek(unverified?.data?.signedTransactionInfo);
        const safeMsg = String(verifyErr?.message ?? '').replace(/[\r\n\u0000-\u001f]/g, ' ').slice(0, 200);
        this.logger.error(
          `Apple webhook xác thực THẤT BẠI: ${safeMsg} | len=${raw.length} sha256=${require('crypto').createHash('sha256').update(raw).digest('hex').slice(0, 16)} ` +
            `| CHƯA XÁC THỰC: type=${clean(unverified?.notificationType)} uuid=${clean(unverified?.notificationUUID)} ` +
            `bundle=${clean(unverified?.data?.bundleId)} env=${clean(unverified?.data?.environment)} txn=${clean(unverifiedTxn?.transactionId)}`,
        );
        throw Object.assign(new Error('Apple webhook verification failed'), { retryWebhook: true });
      }
      const notificationType: string = outer?.notificationType;
      const subtype: string | undefined = outer?.subtype;
      const signedTransactionInfo: string | undefined = outer?.data?.signedTransactionInfo;

      this.logger.log(
        `Apple webhook ${notificationType}${subtype ? '/' + subtype : ''} (bundleId=${outer?.data?.bundleId}, env=${outer?.data?.environment})`,
      );

      // Thông báo phải thuộc đúng app của mình (cùng một chuỗi chứng chỉ Apple ký cho mọi app).
      const expectedBundle = process.env.APPLE_IAP_BUNDLE_ID;
      if (!expectedBundle) {
        this.logger.error('Apple webhook: APPLE_IAP_BUNDLE_ID chưa đặt — từ chối (Apple sẽ gửi lại).');
        throw Object.assign(new Error('APPLE_IAP_BUNDLE_ID not configured'), { retryWebhook: true });
      }
      if (outer?.data?.bundleId !== expectedBundle) {
        this.logger.warn(`Apple webhook bỏ qua: bundleId ${outer?.data?.bundleId} không khớp APPLE_IAP_BUNDLE_ID`);
        return { ok: true };
      }

      const CLAWBACK_TYPES = new Set(['REFUND', 'REVOKE', 'REFUND_REVERSED']);
      if (!CLAWBACK_TYPES.has(notificationType)) {
        return { ok: true };
      }
      if (!signedTransactionInfo) {
        this.logger.warn(`Apple webhook ${notificationType} missing signedTransactionInfo`);
        return { ok: true };
      }
      const txInfo = this.appleIap.decodeNotificationPayload(signedTransactionInfo);
      const transactionId = String(txInfo?.transactionId ?? '');
      if (!transactionId) {
        this.logger.warn(`Apple webhook ${notificationType} no transactionId`);
        return { ok: true };
      }

      // REFUND_REVERSED = previously-refunded purchase is now restored. We treat
      // as no-op for safety (would require re-credit; rare; manual review).
      if (notificationType === 'REFUND_REVERSED') {
        this.logger.warn(
          `Apple REFUND_REVERSED for txn ${transactionId} — manual review required (no auto re-credit)`,
        );
        return { ok: true };
      }

      // Chữ ký JWS được xác thực ở decodeNotificationPayload (chuỗi đúng 3 chứng chỉ, root ghim theo
      // vân tay Apple, intermediate/leaf mang OID riêng của Apple, bundleId khớp). Nhưng logic này CHƯA được
      // thử với thông báo thật của Apple, nên thu hồi để TẮT mặc định (fail-closed): chỉ đặt
      // APPLE_WEBHOOK_CLAWBACK_ENABLED=true sau khi "Request a Test Notification" báo xác thực qua.
      if (process.env.APPLE_WEBHOOK_CLAWBACK_ENABLED !== 'true') {
        this.logger.warn(
          `Apple ${notificationType} txn ${transactionId}: clawback đang TẮT (đặt APPLE_WEBHOOK_CLAWBACK_ENABLED=true khi đã thử) — bỏ qua, cần đối soát tay.`,
        );
        return { ok: true };
      }

      await this.clawbackOrRetry(PaymentProvider.APPLE_IAP, transactionId, `Apple ${notificationType}${subtype ? '/' + subtype : ''}`);
      return { ok: true };
    } catch (e: any) {
      // Lỗi hạ tầng lúc thu hồi (DB/PgBouncer): ném lại để Apple gửi lại, đừng làm mất sự kiện hoàn tiền.
      if (e?.retryWebhook) throw new ServiceUnavailableException('Webhook tạm thời không xử lý được');
      this.logger.error(`Apple webhook error: ${e?.message ?? e}`);
      // Always ack — Apple retries up to 5 times. Return 200 so they stop;
      // we have logs to reconcile manually.
      return { ok: true };
    }
  }

  /**
   * Handle Google Real-time Developer Notifications (Pub/Sub push).
   * Body shape: { message: { data: <base64 JSON>, ... }, subscription }.
   * Decoded message:
   *   { version, packageName, eventTimeMillis,
   *     oneTimeProductNotification: { version, notificationType, purchaseToken, sku } }
   * notificationType 1 = PURCHASED (we already handled in redeem), 2 = CANCELED
   * (Google's refund event for one-shot products). Subscription events have a
   * different shape; we just log them and move on.
   *
   * Clawback: Google's webhook delivers the purchaseToken, not the orderId we
   * stored in providerTxn. Re-look up via verifyPurchase to learn the
   * canonical orderId, then claw back the matching Payment. If verify returns
   * invalid (already refunded), search providerData by purchaseToken as a
   * fallback.
   */
  async handleGoogleWebhook(body: unknown, authHeader?: string) {
    try {
      // Verify Google Pub/Sub OIDC JWT if audience is configured.
      const audience = process.env.GOOGLE_PUBSUB_AUDIENCE;
      if (audience) {
        if (!authHeader?.startsWith('Bearer ')) {
          this.logger.warn('Google webhook missing OIDC Bearer token');
          return { ok: true }; // ack to stop retries; log for investigation
        }
        const token = authHeader.slice(7);
        const valid = await this.verifyGoogleOidcToken(token, audience);
        if (!valid) {
          this.logger.warn('Google webhook OIDC token invalid');
          return { ok: true };
        }
      }

      const message = (body as any)?.message;
      const dataB64: string | undefined = message?.data;
      if (!dataB64) {
        this.logger.warn('Google webhook missing message.data');
        return { ok: true };
      }
      const decoded = JSON.parse(Buffer.from(dataB64, 'base64').toString('utf8'));
      this.logger.log(
        `Google webhook packageName=${decoded?.packageName} eventTime=${decoded?.eventTimeMillis}`,
      );

      // Hoàn tiền/huỷ qua Play Console hoặc Google tự thu hồi gửi voidedPurchaseNotification
      // (không phải oneTimeProductNotification CANCELED). productType 2 = sản phẩm mua một lần.
      const voided = decoded?.voidedPurchaseNotification;
      if (voided) {
        if (!audience) {
          this.logger.warn(
            `Google voided purchase BỎ QUA vì GOOGLE_PUBSUB_AUDIENCE chưa đặt — cần đối soát tay: orderId=${voided?.orderId} refundType=${voided?.refundType}`,
          );
          return { ok: true };
        }
        const expectedPkg = process.env.GOOGLE_PLAY_PACKAGE_NAME;
        if (!expectedPkg) {
          this.logger.error(
            `Google voided: GOOGLE_PLAY_PACKAGE_NAME chưa đặt — từ chối (Pub/Sub sẽ gửi lại). orderId=${String(voided?.orderId).slice(0, 40)}`,
          );
          throw Object.assign(new Error('GOOGLE_PLAY_PACKAGE_NAME not configured'), { retryWebhook: true });
        }
        if (decoded?.packageName !== expectedPkg) {
          this.logger.warn(`Google voided purchase bỏ qua: packageName ${decoded?.packageName} không khớp.`);
          return { ok: true };
        }
        if (voided.productType !== 2 || !voided.orderId) {
          this.logger.log(`Google voided purchase bỏ qua (productType=${voided.productType}).`);
          return { ok: true };
        }
        await this.clawbackOrRetry(
          PaymentProvider.GOOGLE_PLAY,
          String(voided.orderId),
          `Google voided purchase (refundType=${voided.refundType ?? '?'})`,
        );
        return { ok: true };
      }

      const oneShot = decoded?.oneTimeProductNotification;
      if (!oneShot) {
        // Subscription / test notifications. Just log + ack.
        this.logger.log(`Google webhook non-oneTime payload: ${JSON.stringify(decoded).slice(0, 200)}`);
        return { ok: true };
      }

      // 1 = PURCHASED, 2 = CANCELED (refund).
      if (oneShot.notificationType !== 2) {
        return { ok: true };
      }

      const purchaseToken: string = oneShot.purchaseToken;
      const sku: string = oneShot.sku;
      this.logger.log(`Google CANCEL sku=${sku} token=${purchaseToken.slice(0, 12)}…`);

      // Look up orderId via providerData (the raw response from the original
      // redeem stored the orderId; purchaseToken is inside `raw.purchaseToken`
      // only if we ever stored it. We didn't, so re-verify to learn orderId).
      const re = await this.googlePlay.verifyPurchase({ productId: sku, purchaseToken });
      // Giao dịch đã bị huỷ: verify trả purchaseState=1 kèm raw.orderId — dùng luôn, khỏi quét.
      let providerTxn: string | undefined = re.transactionId ?? ((re.raw as any)?.orderId || undefined);
      if (!providerTxn) {
        // Fallback: scan recent GOOGLE_PLAY payments for one whose providerData
        // contains this purchaseToken. Bounded scan to avoid scanning all rows.
        const recent = await this.prisma.payment
          .findMany({
            where: { provider: PaymentProvider.GOOGLE_PLAY, status: PaymentStatus.COMPLETED },
            orderBy: { paidAt: 'desc' },
            take: 200,
            select: { providerTxn: true, providerData: true },
          })
          .catch((dbErr: any) => {
            // DB lỗi tạm thời: để Pub/Sub gửi lại thay vì mất sự kiện hoàn tiền.
            this.logger.error(`Google CANCEL: tra payment lỗi DB: ${dbErr?.message}`);
            throw Object.assign(dbErr instanceof Error ? dbErr : new Error(String(dbErr)), { retryWebhook: true });
          });
        const hit = recent.find((p) =>
          JSON.stringify(p.providerData ?? {}).includes(purchaseToken),
        );
        providerTxn = hit?.providerTxn ?? undefined;
      }
      if (!providerTxn && re.transient) {
        // Google API lỗi tạm thời (mạng/5xx) VÀ không tìm thấy giao dịch theo cách khác → để Pub/Sub gửi lại,
        // đừng nuốt sự kiện hoàn tiền.
        this.logger.error(`Google CANCEL: verify lỗi tạm thời, yêu cầu gửi lại webhook (${re.error})`);
        throw Object.assign(new Error(String(re.error)), { retryWebhook: true });
      }
      if (!providerTxn) {
        this.logger.error(
          `Google CANCEL: CẦN ĐỐI SOÁT TAY — không tìm được giao dịch (sku=${sku}, token=${purchaseToken.slice(0, 12)}…, ` +
            `eventTime=${decoded?.eventTimeMillis}, verify=${re.error ?? 'không lỗi'}). Console không tra được theo purchase token: đối chiếu thời điểm + sku với đơn hoàn tiền trong Play Console (Order management) rồi thu hồi xu thủ công nếu là hoàn tiền thật.`,
        );
        return { ok: true };
      }

      // FAIL-CLOSED: chỉ clawback khi đã cấu hình xác thực OIDC của Pub/Sub.
      // Không có audience thì webhook không được xác thực → không trừ ví (tránh
      // POST giả trigger clawback qua nhánh fallback quét purchaseToken).
      if (!process.env.GOOGLE_PUBSUB_AUDIENCE) {
        this.logger.warn(
          `Google CANCEL ${providerTxn}: clawback bỏ qua vì GOOGLE_PUBSUB_AUDIENCE chưa đặt (webhook chưa xác thực).`,
        );
        return { ok: true };
      }

      await this.clawbackOrRetry(PaymentProvider.GOOGLE_PLAY, providerTxn, 'Google PURCHASE_CANCELED');
      return { ok: true };
    } catch (e: any) {
      if (e?.retryWebhook) throw new ServiceUnavailableException('Webhook tạm thời không xử lý được');
      this.logger.error(`Google webhook error: ${e?.message ?? e}`);
      return { ok: true };
    }
  }

  private googleJwks: any;

  private async verifyGoogleOidcToken(token: string, audience: string): Promise<boolean> {
    try {
      // Cấu hình server thiếu ≠ token giả: báo lỗi to và trả 5xx để Pub/Sub giữ lại, gửi lại sau khi đặt env.
      const expectedSa = process.env.GOOGLE_PUBSUB_SERVICE_ACCOUNT;
      if (!expectedSa) {
        this.logger.error('Google webhook: GOOGLE_PUBSUB_SERVICE_ACCOUNT chưa đặt — từ chối (Pub/Sub sẽ gửi lại).');
        throw Object.assign(new Error('GOOGLE_PUBSUB_SERVICE_ACCOUNT not configured'), { retryWebhook: true });
      }
      this.googleJwks ??= require('jwks-rsa')({
        jwksUri: 'https://www.googleapis.com/oauth2/v3/certs',
        cache: true,
        cacheMaxAge: 600_000,
      });
      const decoded = require('jsonwebtoken').decode(token, { complete: true });
      if (!decoded || typeof decoded === 'string') return false;
      let key: any;
      try {
        key = await this.googleJwks.getSigningKey(decoded.header.kid);
      } catch (keyErr: any) {
        if (keyErr?.name === 'SigningKeyNotFoundError') return false; // kid lạ = token không hợp lệ
        // Lỗi mạng/Google 5xx lúc lấy khoá: không phải token giả, để Pub/Sub gửi lại.
        this.logger.error(`Google JWKS lỗi: ${keyErr?.message}`);
        throw Object.assign(keyErr instanceof Error ? keyErr : new Error(String(keyErr)), { retryWebhook: true });
      }
      const claims: any = require('jsonwebtoken').verify(token, key.getPublicKey(), {
        algorithms: ['RS256'],
        issuer: 'https://accounts.google.com',
        audience,
      });
      // ID token Google cấp được cho BẤT KỲ service account GCP nào với audience tuỳ ý: phải đúng
      // service account của push subscription, nếu không ai cũng giả được webhook hoàn tiền.
      return claims?.email_verified === true && claims?.email === expectedSa;
    } catch (e: any) {
      if (e?.retryWebhook) throw e;
      this.logger.warn(`Google OIDC verify failed: ${e?.message}`);
      return false;
    }
  }

  /**
   * Best-effort clawback. Mark Payment REFUNDED + decrement purchasedBalance
   * up to coinAmount (never goes negative). If user already spent, platform
   * absorbs the loss — we do NOT debit earnedBalance of an author who
   * received transferred coins, nor cancel chapter purchases retroactively.
   */
  private async clawbackPayment(opts: {
    provider: PaymentProvider;
    providerTxn: string;
    reason: string;
  }) {
    const payment = await this.prisma.payment.findFirst({
      where: { provider: opts.provider, providerTxn: opts.providerTxn },
    });
    if (!payment) {
      this.logger.warn(`Clawback: no Payment found for ${opts.provider} txn=${opts.providerTxn}`);
      return;
    }
    await this.clawbackPaymentRow(payment, opts.reason);
  }

  /** Thu hồi xu; lỗi hạ tầng được gắn cờ để webhook trả 5xx (bên gửi sẽ thử lại), kèm mã giao dịch để đối soát. */
  private async clawbackOrRetry(provider: PaymentProvider, providerTxn: string, reason: string) {
    try {
      await this.clawbackPayment({ provider, providerTxn, reason });
    } catch (e: any) {
      this.logger.error(`Clawback LỖI (${provider} ${providerTxn}, ${reason}): ${e?.message ?? e}`, e?.stack);
      throw Object.assign(e instanceof Error ? e : new Error(String(e)), { retryWebhook: true });
    }
  }

  /**
   * Lõi clawback, tách riêng để dùng chung cho cả webhook refund (Apple/Google
   * tra theo providerTxn) lẫn admin thu hồi đơn chuyển khoản xác nhận nhầm
   * (tra thẳng theo id — MANUAL không có providerTxn duy nhất).
   */
  private async clawbackPaymentRow(
    payment: { id: string; userId: string; coinAmount: number; status: PaymentStatus },
    reason: string,
  ) {
    if (payment.status === PaymentStatus.REFUNDED) {
      this.logger.log(`Clawback: payment ${payment.id} already REFUNDED — skip`);
      return;
    }
    if (payment.status !== PaymentStatus.COMPLETED) {
      this.logger.warn(
        `Clawback: payment ${payment.id} status=${payment.status} (not COMPLETED) — only marking REFUNDED, no coin debit`,
      );
      await this.prisma.payment.update({
        where: { id: payment.id },
        data: { status: PaymentStatus.REFUNDED },
      });
      return;
    }

    await this.prisma.$transaction(async (tx) => {
      // Chiếm giao dịch bằng cập nhật có điều kiện: webhook gửi trùng/song song (Pub/Sub giao ít nhất một
      // lần) chỉ có một lượt thắng, tránh trừ xu hai lần.
      const claimed = await tx.payment.updateMany({
        where: { id: payment.id, status: PaymentStatus.COMPLETED },
        data: { status: PaymentStatus.REFUNDED },
      });
      if (claimed.count !== 1) {
        this.logger.log(`Clawback: payment ${payment.id} đã được xử lý bởi lượt khác — skip`);
        return;
      }
      const wallet = await tx.userWallet.findUnique({ where: { userId: payment.userId } });
      if (!wallet) {
        this.logger.warn(`Clawback: wallet missing for user ${payment.userId}`);
      } else {
        const debit = Math.min(wallet.purchasedBalance, payment.coinAmount);
        if (debit > 0) {
          await tx.userWallet.update({
            where: { id: wallet.id },
            data: {
              purchasedBalance: { decrement: debit },
              balance: { decrement: debit },
            },
          });
          await tx.coinTransaction.create({
            data: {
              walletId: wallet.id,
              amount: -debit,
              type: TransactionType.REFUND,
              description: `${reason} (Payment ${payment.id})`,
              referenceId: payment.id,
            },
          });
        }
        if (debit < payment.coinAmount) {
          this.logger.warn(
            `Clawback partial: payment ${payment.id} owes ${payment.coinAmount} but user only has ${wallet.purchasedBalance} — platform absorbs ${payment.coinAmount - debit}`,
          );
        }
      }
    });
    this.logger.log(`Clawback done: payment ${payment.id} (${reason})`);
  }
}
