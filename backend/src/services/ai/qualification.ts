import crypto from 'node:crypto';
import { query } from '../../db/pool.js';
import { runCreatorAiCompletion } from './factory.js';
import { logWarn } from '../../utils/logger.js';

export interface QualificationResult {
  reply: string;
  customerIntent: string;
  qualificationStatus: 'new' | 'qualifying' | 'qualified' | 'escalated';
  matchedServiceId: string | null;
  leadSummary: string;
  needsHumanEscalation: boolean;
  escalationReason?: string;
  offerBooking: boolean;
  leadId: string;
  conversationId: string;
  usedFallback: boolean;
}

interface AiStructuredOutput {
  reply: string;
  customerIntent: string;
  qualificationStatus: 'new' | 'qualifying' | 'qualified' | 'escalated';
  matchedServiceId: string | null;
  leadSummary: string;
  needsHumanEscalation: boolean;
  escalationReason?: string;
  offerBooking: boolean;
}

export async function processCustomerInquiry(params: {
  businessId: string;
  customerTelegramId: number;
  customerName: string;
  customerUsername?: string;
  messageText: string;
  source?: string;
}): Promise<QualificationResult> {
  const { businessId, customerTelegramId, customerName, customerUsername, messageText, source = 'direct_bot' } = params;

  const bizRes = await query<{
    id: string;
    creator_id: string;
    name: string;
    description: string;
    ai_tone: string;
    ai_enabled: boolean;
    qualification_questions: string[];
    escalation_rules: Record<string, boolean>;
    operating_hours: Record<string, unknown>;
    faqs: Array<{ q: string; a: string }>;
    welcome_message: string;
  }>(`SELECT * FROM businesses WHERE id = $1`, [businessId]);

  const biz = bizRes.rows[0];
  if (!biz) {
    throw new Error('Business not found');
  }

  // Upsert conversation
  const convRes = await query<{ id: string; lead_id: string | null; human_takeover: boolean }>(
    `INSERT INTO conversations (business_id, customer_telegram_id)
     VALUES ($1, $2)
     ON CONFLICT (business_id, customer_telegram_id) DO UPDATE SET last_message_at = NOW()
     RETURNING id, lead_id, human_takeover`,
    [businessId, customerTelegramId]
  );
  const conv = convRes.rows[0];

  // Ensure lead exists
  let leadId = conv.lead_id;
  if (!leadId) {
    const leadRes = await query<{ id: string }>(
      `INSERT INTO leads (
         business_id, customer_telegram_id, customer_name, customer_username,
         source, initial_inquiry, qualification_status
       )
       VALUES ($1, $2, $3, $4, $5, $6, 'new')
       RETURNING id`,
      [businessId, customerTelegramId, customerName, customerUsername ?? null, source, messageText]
    );
    leadId = leadRes.rows[0].id;
    await query(`UPDATE conversations SET lead_id = $1 WHERE id = $2`, [leadId, conv.id]);
  }

  // Store customer message
  await query(
    `INSERT INTO messages (conversation_id, sender_role, content) VALUES ($1, 'customer', $2)`,
    [conv.id, messageText]
  );

  // If creator took over conversation, do not auto-reply with AI
  if (conv.human_takeover || !biz.ai_enabled) {
    return {
      reply: '',
      customerIntent: 'human_takeover',
      qualificationStatus: 'escalated',
      matchedServiceId: null,
      leadSummary: `Human takeover active. Latest message: ${messageText.slice(0, 150)}`,
      needsHumanEscalation: true,
      offerBooking: false,
      leadId,
      conversationId: conv.id,
      usedFallback: true,
    };
  }

  // Load services, knowledge base, and recent messages
  const [servicesRes, kbRes, historyRes] = await Promise.all([
    query<{
      id: string;
      name: string;
      description: string;
      category: string;
      price_stars: number;
      price_usd_cents: number;
      duration_minutes: number | null;
      requires_booking: boolean;
      availability_note: string;
    }>(
      `SELECT id, name, description, category, price_stars, price_usd_cents,
              duration_minutes, requires_booking, availability_note
       FROM services WHERE business_id = $1 AND is_active = TRUE ORDER BY sort_order, created_at`,
      [businessId]
    ),
    query<{ title: string; content: string }>(
      `SELECT title, content FROM knowledge_base WHERE business_id = $1 AND is_active = TRUE LIMIT 15`,
      [businessId]
    ),
    query<{ sender_role: string; content: string }>(
      `SELECT sender_role, content FROM messages WHERE conversation_id = $1 ORDER BY created_at DESC LIMIT 10`,
      [conv.id]
    ),
  ]);

  const servicesContext = servicesRes.rows.map((s) => ({
    id: s.id,
    name: s.name,
    category: s.category,
    description: s.description,
    priceStars: s.price_stars,
    priceUsd: (s.price_usd_cents / 100).toFixed(2),
    durationMinutes: s.duration_minutes,
    requiresBooking: s.requires_booking,
    availability: s.availability_note,
  }));

  const kbContext = kbRes.rows.map((k) => `[${k.title}]\n${k.content.slice(0, 1200)}`).join('\n\n');
  const historyMessages = historyRes.rows
    .reverse()
    .map((m) => ({
      role: (m.sender_role === 'customer' ? 'user' : 'assistant') as 'user' | 'assistant',
      content: m.content,
    }));

  const systemPrompt = `You are the AI Front Desk Receptionist for "${biz.name}".
Business Description: ${biz.description || 'Creator business'}
Tone: ${biz.ai_tone}
Operating Hours: ${JSON.stringify(biz.operating_hours)}
Qualification Questions to naturally weave in: ${JSON.stringify(biz.qualification_questions)}
Escalation Rules: ${JSON.stringify(biz.escalation_rules)}
FAQs: ${JSON.stringify(biz.faqs)}

Available Services (ONLY quote prices & details from this list):
${JSON.stringify(servicesContext, null, 2)}

Knowledge Base:
${kbContext || 'No additional documents.'}

STRICT RULES:
1. NEVER invent prices, availability, discounts, or promises not present in the data above.
2. Answer the customer's question accurately and concisely, then ask 1 relevant qualifying question if their need is not yet clear.
3. If the inquiry is sensitive, requests a refund, asks for something outside the services/KB, or you are uncertain, set needsHumanEscalation=true and qualificationStatus="escalated".
4. Return ONLY valid JSON matching this exact schema:
{
  "reply": "string (helpful response to send to the customer in Telegram)",
  "customerIntent": "short_snake_case_intent",
  "qualificationStatus": "new" | "qualifying" | "qualified" | "escalated",
  "matchedServiceId": "uuid-from-services-or-null",
  "leadSummary": "1-2 sentence structured summary of who the customer is and what they want",
  "needsHumanEscalation": boolean,
  "escalationReason": "string or empty",
  "offerBooking": boolean
}`;

  let parsed: AiStructuredOutput | null = null;
  let usedFallback = false;

  try {
    const operationId = crypto.randomUUID();
    const { response } = await runCreatorAiCompletion({
      creatorId: biz.creator_id,
      operationId,
      request: {
        jsonMode: true,
        temperature: 0.3,
        messages: [
          { role: 'system', content: systemPrompt },
          ...historyMessages,
        ],
      },
    });

    const cleaned = response.text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    parsed = JSON.parse(cleaned) as AiStructuredOutput;
  } catch (err) {
    usedFallback = true;
    logWarn('AI qualification fallback triggered', {
      businessId,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  const validServiceIds = new Set(servicesRes.rows.map((s) => s.id));
  const matchedServiceId =
    parsed?.matchedServiceId && validServiceIds.has(parsed.matchedServiceId)
      ? parsed.matchedServiceId
      : null;

  const fallbackCatalog =
    servicesRes.rows.length > 0
      ? `\n\nHere are our available services:\n${servicesRes.rows
          .slice(0, 5)
          .map(
            (s) =>
              `• ${s.name}${s.price_stars > 0 ? ` — ${s.price_stars} ⭐` : ' — Free'}${
                s.requires_booking ? ' (Booking)' : ''
              }`
          )
          .join('\n')}`
      : '';

  const finalOutput: AiStructuredOutput = parsed
    ? {
        reply: parsed.reply || biz.welcome_message,
        customerIntent: parsed.customerIntent || 'general_inquiry',
        qualificationStatus: ['new', 'qualifying', 'qualified', 'escalated'].includes(parsed.qualificationStatus)
          ? parsed.qualificationStatus
          : 'qualifying',
        matchedServiceId,
        leadSummary: parsed.leadSummary || `Customer asked: ${messageText.slice(0, 180)}`,
        needsHumanEscalation: Boolean(parsed.needsHumanEscalation),
        escalationReason: parsed.escalationReason,
        offerBooking: Boolean(parsed.offerBooking),
      }
    : {
        reply: `Thanks for reaching out to ${biz.name}! I've logged your inquiry and notified the creator.${fallbackCatalog}\n\nYou can also browse services or book a slot using the buttons below.`,
        customerIntent: 'general_inquiry',
        qualificationStatus: 'qualifying',
        matchedServiceId: servicesRes.rows[0]?.id ?? null,
        leadSummary: `Customer inquired: "${messageText.slice(0, 180)}". (Captured via deterministic fallback while AI key/credits unavailable.)`,
        needsHumanEscalation: true,
        escalationReason: 'AI unavailable or out of credits',
        offerBooking: servicesRes.rows.some((s) => s.requires_booking),
      };

  // Update lead & store assistant reply
  await query(
    `UPDATE leads
     SET ai_summary = $2,
         customer_intent = $3,
         matched_service_id = COALESCE($4, matched_service_id),
         qualification_status = $5,
         updated_at = NOW()
     WHERE id = $1`,
    [
      leadId,
      finalOutput.leadSummary,
      finalOutput.customerIntent,
      finalOutput.matchedServiceId,
      finalOutput.qualificationStatus,
    ]
  );

  await query(
    `INSERT INTO messages (conversation_id, sender_role, content, ai_metadata)
     VALUES ($1, 'assistant', $2, $3)`,
    [
      conv.id,
      finalOutput.reply,
      JSON.stringify({
        intent: finalOutput.customerIntent,
        matchedServiceId: finalOutput.matchedServiceId,
        needsHumanEscalation: finalOutput.needsHumanEscalation,
      }),
    ]
  );

  if (finalOutput.needsHumanEscalation) {
    await query(
      `UPDATE conversations SET status = 'escalated' WHERE id = $1`,
      [conv.id]
    );
    await query(
      `INSERT INTO notifications (creator_id, type, title, body, metadata)
       VALUES ($1, 'lead_escalation', $2, $3, $4)`,
      [
        biz.creator_id,
        `Lead Escalation: ${customerName}`,
        `${finalOutput.leadSummary}\nReason: ${finalOutput.escalationReason || 'Requires creator attention'}`,
        JSON.stringify({ leadId, conversationId: conv.id, customerTelegramId }),
      ]
    );
  }

  return {
    ...finalOutput,
    leadId,
    conversationId: conv.id,
    usedFallback,
  };
}
