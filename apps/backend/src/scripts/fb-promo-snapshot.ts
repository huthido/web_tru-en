/**
 * Chụp (lại) bản nội dung truyện để tự đăng Trang Facebook — dùng khi lúc duyệt
 * Redis lỗi (log "KHÔNG lưu được bản duyệt"), hoặc muốn đưa truyện đã duyệt
 * từ trước lên Trang. CHỈ chạy với truyện admin đã xem nội dung.
 *
 *   docker exec <backend> node dist/scripts/fb-promo-snapshot.js <storyId|slug> [...]
 *   ... --force   # tên truyện/tác giả bị bộ dò link NHẬN NHẦM (vd "Tp.HCM"): admin đã xem, cho đăng
 *
 * Cron 10 phút sau đó tự đẩy (truyện phải công khai, maturity ALL, publishedAt
 * trong FB_PROMO_LOOKBACK_DAYS ngày). Script báo rõ khi truyện sẽ KHÔNG được đẩy;
 * mã thoát 1 nếu có truyện không lưu được / không đủ điều kiện.
 */
import './_no-processors'; // phải đứng trước AppModule
import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { AppModule } from '../app.module';
import { PrismaService } from '../prisma/prisma.service';
import { FacebookPromoService } from '../facebook-promo/facebook-promo.service';
import { RedisService } from '../redis/redis.service';

async function main() {
    const argv = process.argv.slice(2);
    const force = argv.includes('--force');
    const refs = argv.filter((a) => a !== '--force');
    const logger = new Logger('fb-promo-snapshot');
    if (!refs.length) {
        logger.error('Cách dùng: node dist/scripts/fb-promo-snapshot.js <storyId|slug> [...]');
        process.exitCode = 2;
        return;
    }
    const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn', 'log'] });
    try {
        const promo = app.get(FacebookPromoService);
        if (!promo.isEnabled()) {
            logger.error('FB_PROMO_MCP_URL / FB_PROMO_API_KEY chưa cấu hình.');
            process.exitCode = 2;
            return;
        }
        if (!app.get(RedisService).isEnabled()) {
            logger.error('REDIS_URL chưa cấu hình — bản chụp chỉ nằm trong process script, backend không thấy được.');
            process.exitCode = 2;
            return;
        }
        const prisma = app.get(PrismaService);
        for (const ref of refs) {
            const story = await prisma.story.findFirst({
                where: { OR: [{ id: ref }, { slug: ref }] },
                select: { id: true, title: true },
            });
            if (!story) {
                logger.warn(`Không thấy truyện ${ref}`);
                process.exitCode = 1;
                continue;
            }
            const res = await promo.snapshotApproved(story.id, { forceNames: force });
            if (res !== 'saved') {
                const hint = res === 'blocked-link'
                    ? ' — sửa tên, hoặc chạy lại với --force nếu là nhận nhầm'
                    : '';
                logger.error(`${story.id} — ${story.title}: KHÔNG lưu (${res})${hint}`);
                process.exitCode = 1;
                continue;
            }
            const why = await promo.pendingReason(story.id);
            if (why && !why.startsWith('chưa công khai')) {
                logger.warn(`${story.id} — ${story.title}: đã lưu bản chụp nhưng ${why}`);
                process.exitCode = 1;
            } else {
                logger.log(`${story.id} — ${story.title}: đã lưu bản chụp${why ? `; ${why}` : ', cron sẽ lên lịch trong ≤10 phút'}`);
            }
        }
    } finally {
        await app.close();
    }
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
