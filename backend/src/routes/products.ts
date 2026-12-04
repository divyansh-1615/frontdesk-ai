import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../config/env.js';
import { query } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';

export async function productsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/products', { preHandler: [requireAuth] }, async (request) => {
    const { businessId } = request.auth!;
    const res = await query(
      `SELECT * FROM products WHERE business_id = $1 ORDER BY created_at DESC`,
      [businessId]
    );
    return { products: res.rows };
  });

  app.post('/api/products', { preHandler: [requireAuth] }, async (request, reply) => {
    const { businessId } = request.auth!;
    const schema = z.object({
      title: z.string().min(1).max(150),
      description: z.string().max(2000).default(''),
      productType: z.enum(['pdf', 'guide', 'template', 'report', 'resource']).default('pdf'),
      priceStars: z.coerce.number().int().min(0).default(0),
      priceUsdCents: z.coerce.number().int().min(0).default(0),
      externalUrl: z
        .string()
        .max(1000)
        .refine((v) => v === '' || /^https?:\/\/.+/i.test(v), {
          message: 'External URL must start with http:// or https://',
        })
        .optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const d = parsed.data;
    const res = await query(
      `INSERT INTO products (business_id, title, description, product_type, price_stars, price_usd_cents, external_url)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [businessId, d.title, d.description, d.productType, d.priceStars, d.priceUsdCents, d.externalUrl ?? null]
    );
    return reply.code(201).send({ product: res.rows[0] });
  });

  app.post('/api/products/:id/upload', { preHandler: [requireAuth] }, async (request, reply) => {
    const { businessId } = request.auth!;
    const { id } = request.params as { id: string };
    const file = await request.file();
    if (!file) return reply.code(400).send({ error: 'File required' });

    const buf = await file.toBuffer();
    if (buf.length > 20 * 1024 * 1024) {
      return reply.code(400).send({ error: 'Max file size is 20MB' });
    }

    await fs.mkdir(env.UPLOAD_DIR, { recursive: true });
    const safeName = `${crypto.randomUUID()}-${file.filename.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const fullPath = path.resolve(env.UPLOAD_DIR, safeName);
    await fs.writeFile(fullPath, buf);

    const res = await query(
      `UPDATE products
       SET file_name = $3, file_mime = $4, file_size_bytes = $5, storage_path = $6, updated_at = NOW()
       WHERE id = $1 AND business_id = $2
       RETURNING *`,
      [id, businessId, file.filename, file.mimetype, buf.length, fullPath]
    );
    if (res.rows.length === 0) return reply.code(404).send({ error: 'Product not found' });
    return { product: res.rows[0] };
  });

  // Verified-payment-only digital product delivery
  app.get('/api/products/download/:orderId', async (request, reply) => {
    const { orderId } = request.params as { orderId: string };
    const res = await query<{
      order_status: string;
      order_type: string;
      item_id: string;
      title: string;
      file_name: string | null;
      file_mime: string | null;
      storage_path: string | null;
      external_url: string | null;
    }>(
      `SELECT o.status AS order_status, o.order_type, o.item_id,
              p.title, p.file_name, p.file_mime, p.storage_path, p.external_url
       FROM orders o
       JOIN products p ON p.id::text = o.item_id
       WHERE o.id = $1`,
      [orderId]
    );

    const row = res.rows[0];
    if (!row || row.order_type !== 'product' || row.order_status !== 'fulfilled') {
      return reply.code(403).send({ error: 'Payment not verified for this product order' });
    }

    if (row.external_url) {
      return reply.redirect(row.external_url);
    }

    if (!row.storage_path) {
      return reply.code(404).send({ error: 'Product file not attached' });
    }

    const fileBuf = await fs.readFile(row.storage_path);
    return reply
      .header('Content-Type', row.file_mime || 'application/octet-stream')
      .header('Content-Disposition', `attachment; filename="${row.file_name || 'download'}"`)
      .send(fileBuf);
  });
}
