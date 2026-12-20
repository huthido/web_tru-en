import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as cookieParser from 'cookie-parser';
import * as express from 'express';
import * as path from 'path';
import helmet from 'helmet';
import sharp = require('sharp');
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { ResponseInterceptor } from './auth/interceptors/response.interceptor';
import { validateEnvironmentVariables } from './common/utils/env-validation';
import { AppLoggerService } from './common/logger/logger.service';
import { csrfOriginGuard } from './common/middleware/csrf-origin';
import { HomepageSectionsService } from './homepage-sections/homepage-sections.service';

// Validate environment variables before starting
validateEnvironmentVariables();

// Giới hạn sharp để tránh memory spike khi nhiều client upload ảnh siêu lớn
// (ví dụ 12000×8000): mỗi request decode tuần tự, không cache buffer.
sharp.cache(false);
sharp.concurrency(1);

async function bootstrap() {
  // forceCloseConnections: SSE (/notifications/stream) không bao giờ tự kết thúc; thiếu cờ này
  // httpServer.close() chờ mãi khi tắt app và BullMQ worker không được đóng (Nest chỉ đóng nó ở bước cuối).
  const app = await NestFactory.create(AppModule, { forceCloseConnections: true });

  const configService = app.get(ConfigService);

  // Behind a reverse proxy (Coolify/Traefik, Render, etc.): trust the first
  // X-Forwarded-* hop so req.ip is the real client (correct per-client rate
  // limiting — otherwise everyone shares the proxy IP and the login throttle
  // locks out all users) and req.protocol reflects the original https.
  app.getHttpAdapter().getInstance().set('trust proxy', 1);

  // Security
  app.use(helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  }));

  // Cookie parser for HTTP-only cookies
  app.use(cookieParser());

  // Serve uploaded files statically (for local storage fallback)
  const uploadsPath = path.join(process.cwd(), 'uploads');
  app.use('/uploads', express.static(uploadsPath));

  // CORS
  const corsOrigin = configService.get('CORS_ORIGIN');
  const allowedOrigins = corsOrigin
    ? corsOrigin.split(',').map((origin: string) => origin.trim())
    : ['http://localhost:3000'];

  // Add frontend URL to allowed origins if not already included
  const frontendUrl = configService.get('FRONTEND_URL');
  if (frontendUrl && !allowedOrigins.includes(frontendUrl)) {
    allowedOrigins.push(frontendUrl);
  }

  // CSRF: đặt trước CORS để trang lạ nhận 403 rõ ràng (cần cookieParser ở trên).
  app.use(csrfOriginGuard(allowedOrigins));

  app.enableCors({
    origin: (origin, callback) => {
      // Allow requests with no origin (like mobile apps or curl requests)
      if (!origin) return callback(null, true);

      // Check if origin is in allowed list
      if (allowedOrigins.includes(origin) || allowedOrigins.includes('*')) {
        callback(null, true);
      } else {
        // Log CORS errors for debugging
        console.warn(`[CORS] Blocked origin: ${origin}. Allowed origins: ${allowedOrigins.join(', ')}`);
        callback(new Error(`Not allowed by CORS: ${origin}`));
      }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Cookie', 'X-Client-Type', 'X-Visitor-Id'],
    exposedHeaders: ['Set-Cookie'],
  });

  // Global prefix
  app.setGlobalPrefix('api');

  // Global validation pipe
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
    })
  );

  // Global response interceptor — wraps every response in a uniform
  // { success, data, timestamp } envelope. The frontend apiClient unwraps it.
  app.useGlobalInterceptors(new ResponseInterceptor());

  // Global exception filter
  const loggerService = app.get(AppLoggerService);
  app.useGlobalFilters(new AllExceptionsFilter(loggerService));

  // Seed default homepage sections if DB table is empty
  try {
    const homepageSectionsService = app.get(HomepageSectionsService);
    await homepageSectionsService.seedDefaults();
  } catch {
    // Table may not exist yet during first migration — ignore gracefully
  }

  const port = configService.get('PORT') || 3001;
  const host = '0.0.0.0'; // 🔥 Required for Render/Docker to detect the open port

  // SIGTERM (Coolify redeploy) → Nest chạy vòng đời tắt: dừng nhận request, đóng worker BullMQ/Prisma/Redis.
  // Giới hạn: Docker chỉ chờ ~10s trước SIGKILL, nên chỉ job NGẮN mới kịp xong; job TTS (tới 20 phút) vẫn
  // có thể bị cắt → sau deploy vẫn chạy tts-requeue-failed.js.
  app.enableShutdownHooks();
  await app.listen(port, host);

  const url = await app.getUrl();
  console.log(`🚀 Backend server is ready and listening on: ${url}`);
  console.log(`Environment: ${configService.get('NODE_ENV') || 'development'}`);
}

bootstrap();

