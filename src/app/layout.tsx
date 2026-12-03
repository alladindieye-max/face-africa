import type { Metadata } from 'next';
import { Jost, Playfair_Display } from 'next/font/google';
import MobileAppNav from '@/components/MobileAppNav';
import SiteHeader from '@/components/SiteHeader';
import './globals.css';

const jost = Jost({ subsets: ['latin'], variable: '--font-jost', display: 'swap' });
const playfair = Playfair_Display({ subsets: ['latin'], variable: '--font-playfair', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'MODAYA — L’écosystème numérique de la mode africaine', template: '%s | MODAYA' },
  description: 'MODAYA connecte les talents, les marques et les professionnels pour digitaliser l’industrie de la mode africaine.',
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || 'https://www.modaya.com'),
  openGraph: { title: 'MODAYA', description: 'L’écosystème numérique dédié à la mode africaine.', type: 'website', locale: 'fr_SN', images: ['/og-modaya.png'] },
  twitter: { card: 'summary_large_image', title: 'MODAYA', description: 'Les visages qui façonnent la mode africaine.', images: ['/og-modaya.png'] },
  icons: { icon: '/favicon.svg', shortcut: '/favicon.svg', apple: '/favicon.svg' },
  appleWebApp: { capable: true, title: 'MODAYA' },
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="fr"><body className={`${jost.variable} ${playfair.variable}`}><a className="skip-link" href="#contenu-principal">Aller au contenu</a><SiteHeader />{children}<MobileAppNav /></body></html>;
}
