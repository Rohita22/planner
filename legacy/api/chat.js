// Runs on Vercel only. Keeps the Groq key on the server and forwards the chat.
// (dev.py does the same job on your laptop.)
const crypto = require('crypto');

const MODEL = process.env.GROQ_MODEL || 'qwen/qwen3.8-27b';

const matches = (a, b) => crypto.timingSafeEqual(
  crypto.createHash('sha256').update(String(a)).digest(),
  crypto.createHash('sha256').update(String(b)).digest());

module.exports = async (req, res) => {
  const fail = (status, error) => res.status(status).json({ error });
  if (req.method !== 'POST') return fail(405, 'Use POST.');

  const { GROQ_API_KEY, APP_PASSWORD } = process.env;
  if (!GROQ_API_KEY) return fail(500, 'GROQ_API_KEY is not set in Vercel.');
  // Without a password, anyone with your link could use up your Groq quota
  if (!APP_PASSWORD) return fail(500, 'APP_PASSWORD is not set in Vercel.');
  if (!matches(req.headers['x-app-password'] || '', APP_PASSWORD)) return fail(401, 'Wrong password.');

  const messages = req.body && req.body.messages;
  if (!Array.isArray(messages)) return fail(400, 'No messages.');

  try {
    const groq = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${GROQ_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: MODEL,
        messages,
        temperature: 0.2,
        max_completion_tokens: 4096,
        reasoning_effort: 'none',
        response_format: { type: 'json_object' },
      }),
    });
    const body = await groq.json();
    if (!groq.ok) return fail(groq.status === 401 ? 502 : groq.status, `Groq: ${body.error?.message || groq.status}`);
    res.status(200).json({ content: body.choices[0].message.content });
  } catch {
    fail(502, 'Could not reach Groq.');
  }
};
