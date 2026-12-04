import { FastifyReply, FastifyRequest } from 'fastify';
import { SessionPayload, verifySessionToken } from '../utils/crypto.js';
import { env } from '../config/env.js';

declare module 'fastify' {
  interface FastifyRequest {
    auth?: SessionPayload;
  }
}

export async function requireAuth(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const authHeader = request.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return reply.code(401).send({ error: 'Unauthorized: Missing bearer token' });
  }
  const token = authHeader.slice(7).trim();
  const payload = verifySessionToken(token);
  if (!payload) {
    return reply.code(401).send({ error: 'Unauthorized: Invalid or expired session token' });
  }
  request.auth = payload;
}

export async function requireAdmin(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const adminKeyHeader = request.headers['x-admin-key'];
  if (
    env.ADMIN_API_KEY &&
    typeof adminKeyHeader === 'string' &&
    adminKeyHeader === env.ADMIN_API_KEY
  ) {
    return;
  }

  await requireAuth(request, reply);
  if (reply.sent) return;

  if (!request.auth?.isAdmin) {
    return reply.code(403).send({ error: 'Forbidden: Administrator access required' });
  }
}
