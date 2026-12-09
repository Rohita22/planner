import { Plus_Jakarta_Sans } from 'next/font/google';
import Shell from '@/components/Shell';
import './globals.css';

const font = Plus_Jakarta_Sans({ subsets: ['latin'], variable: '--font' });

export const metadata = { title: 'Planner' };
export const viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={font.variable}>
      <body><Shell>{children}</Shell></body>
    </html>
  );
}
