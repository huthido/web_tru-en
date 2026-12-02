/**
 * Chụp (lại) bản nội dung truyện để tự đăng Trang Facebook — dùng khi lúc duyệt
 * Redis lỗi (log "KHÔNG lưu được bản duyệt"), hoặc muốn đưa truyện đã duyệt
 * từ trước lên Trang. CHỈ chạy với truyện admin đã xem nội dung.
 *
 *   docker exec <backend> node dist/scripts/fb-promo-snapshot.js <storyId|slug> [...]
 *
 * Cron 10 phút sau đó tự đẩy (truyện phải công khai, maturity ALL, publishedAt
 * trong FB_PROMO_LOOKBACK_DAYS ngày).
 */
import './_no-processors'; // phải đứng trước AppModule
import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { AppModule } from '../app.module';
import { PrismaService } from '../prisma/prisma.service';
import { FacebookPromoService } from '../facebook-promo/facebook-promo.service';

async function main() {
    const refs = process.argv.slice(2);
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
            await promo.snapshotApproved(story.id);
            logger.log(`Đã xử lý ${story.id} — ${story.title}`);
        }
    } finally {
        await app.close();
    }
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
