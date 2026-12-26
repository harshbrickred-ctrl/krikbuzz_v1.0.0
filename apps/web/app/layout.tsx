import type { Metadata, Viewport } from 'next';
import { JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import type { ReactNode } from 'react';
import { MotionProvider } from '../components/MotionProvider';
import { Navbar } from '../components/Navbar';
import { PwaRegistrar } from '../components/PwaRegistrar';
import { AuthProvider } from '../features/auth/auth-context';
import './globals.css';

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-sans',
  display: 'swap',
});

const jetBrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Krikbuzz Live — Real-Time Cricket Match Centre',
  description:
    'Editorial live cricket scores, ball-by-ball AI commentary, over predictions, fan chat, and SQL-grounded Ask the Match.',
  manifest: '/manifest.json',
};

export const viewport: Viewport = {
  themeColor: '#FFFFFF',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${plusJakartaSans.variable} ${jetBrainsMono.variable}`}
    >
      <body className="min-h-screen bg-paper font-sans text-ink selection:bg-pavilion/15 selection:text-ink">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-pavilion focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
        >
          Skip to main content
        </a>
        <MotionProvider>
          <AuthProvider>
            <PwaRegistrar />
            <Navbar />
            <main
              id="main-content"
              className="mx-auto max-w-7xl px-3 pb-12 pt-4 sm:px-6 sm:pt-6"
            >
              {children}
            </main>
          </AuthProvider>
        </MotionProvider>
      </body>
    </html>
  );
}
