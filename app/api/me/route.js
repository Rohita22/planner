// Whether the signed-in person is the owner of this planner (and so sees the AI buttons)
import { denied } from '@/lib/server';

export async function GET(request) {
  const status = (await denied(request))?.status;
  return Response.json({ owner: status !== 401 && status !== 403 });
}
