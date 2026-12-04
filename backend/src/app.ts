import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify, { FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';

import { healthRoutes } from './routes/health.js';
import { webhookRoutes } from './routes/webhook.js';
import { authRoutes } from './routes/auth.js';
import { dashboardRoutes } from './routes/dashboard.js';
import { leadsRoutes } from './routes/leads.js';
import { servicesRoutes } from './routes/services.js';
import { aiConfigRoutes } from './routes/aiConfig.js';
import { bookingsRoutes } from './routes/bookings.js';
import { productsRoutes } from './routes/products.js';
import { paymentsRoutes } from './routes/payments.js';
import { creditsRoutes } from './routes/credits.js';
import { byokRoutes } from './routes/byok.js';
import { channelsRoutes } from './routes/channels.js';
import { referralsRoutes } from './routes/referrals.js';
import { adminRoutes } from './routes/admin.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: false,
    trustProxy: true,
  });

  await app.register(cors, {
    origin: true,
    credentials: true,
  });

  await app.register(helmet, {
    contentSecurityPolicy: false, // Telegram Mini App embeds in iframe/webview
  });

  await app.register(rateLimit, {
    max: 120,
    timeWindow: '1 minute',
  });

  await app.register(multipart, {
    limits: {
      fileSize: 20 * 1024 * 1024,
    },
  });

  await app.register(healthRoutes);
  await app.register(webhookRoutes);
  await app.register(authRoutes);
  await app.register(dashboardRoutes);
  await app.register(leadsRoutes);
  await app.register(servicesRoutes);
  await app.register(aiConfigRoutes);
  await app.register(bookingsRoutes);
  await app.register(productsRoutes);
  await app.register(paymentsRoutes);
  await app.register(creditsRoutes);
  await app.register(byokRoutes);
  await app.register(channelsRoutes);
  await app.register(referralsRoutes);
  await app.register(adminRoutes);

  // Serve built Mini App frontend if present
  const frontendDist = path.resolve(__dirname, '../../frontend/dist');
  if (fs.existsSync(frontendDist)) {
    await app.register(fastifyStatic, {
      root: frontendDist,
      prefix: '/',
      wildcard: false,
    });

    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api/')) {
        return reply.code(404).send({ error: 'API route not found' });
      }
      return reply.sendFile('index.html');
    });
  }

  return app;
}

// Vercel Serverless entrypoint support
let serverlessHandler: ((req: any, res: any) => Promise<void>) | null = null;
export default async function handler(req: any, res: any) {
  if (!serverlessHandler) {
    const { runMigrations } = await import('./db/migrate.js');
    try {
      await runMigrations();
    } catch (err) {
      console.warn('[vercel] Migration warning:', err);
    }
    const app = await buildApp();
    await app.ready();
    serverlessHandler = async (rq, rs) => {
      app.server.emit('request', rq, rs);
    };
  }
  return serverlessHandler(req, res);
}
