import { createClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

// null until the keys are in .env.local; the planner then saves in this browser only
export const supabase = url && key ? createClient(url, key) : null;
