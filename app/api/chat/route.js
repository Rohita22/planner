// Keeps the Groq key on the server and forwards the chat
import { denied, fail } from '@/lib/server';

const MODEL = process.env.GROQ_MODEL || 'qwen/qwen3.8-27b';

export async function POST(request) {
  // Requiring JSON stops other websites from silently calling this
  if (!request.headers.get('content-type')?.startsWith('application/json')) return fail(415, 'Send JSON.');
  const refusal = await denied(request);
  if (refusal) return refusal;
  if (!process.env.GROQ_API_KEY) return fail(500, 'Add GROQ_API_KEY to .env.local (or Vercel).');

  const { messages } = await request.json().catch(() => ({}));
  if (!Array.isArray(messages)) return fail(400, 'No messages.');

  const complete = async () => {
    const groq = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: MODEL,
        messages,
        temperature: 0.2,
        max_completion_tokens: 4096,
        reasoning_effort: 'none',
        response_format: { type: 'json_object' },
      }),
      signal: AbortSignal.timeout(25000),
    });
    return { groq, body: await groq.json() };
  };

  try {
    let { groq, body } = await complete();
    if (body.error?.code === 'json_validate_failed') {
      // The model sometimes answers in plain words (often a question back). Show that answer.
      const words = String(body.error.failed_generation || '').trim();
      if (words && !/^[{[`]/.test(words)) return Response.json({ content: JSON.stringify({ reply: words, actions: [] }) });
      ({ groq, body } = await complete()); // broken JSON: try once more
    }
    if (!groq.ok) {
      const message = body.error?.code === 'json_validate_failed' ? 'The reply was garbled. Please try again.' : `Groq: ${body.error?.message || groq.status}`;
      return fail(groq.status === 401 ? 502 : groq.status, message);
    }
    return Response.json({ content: body.choices[0].message.content });
  } catch {
    return fail(502, 'Could not reach Groq.');
  }
}
