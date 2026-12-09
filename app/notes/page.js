import { Suspense } from 'react';
import Notes from '@/components/Notes';

// Which folder or note is open is kept in the address, so Back works
export default function Page() { return <Suspense><Notes /></Suspense>; }
