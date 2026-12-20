import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'QuickOps · Ops Queue',
  description: 'Request triage and assignment',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
