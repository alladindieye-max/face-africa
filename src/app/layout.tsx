import type { Metadata } from 'next';
import { DM_Sans, Fraunces } from 'next/font/google';
import './globals.css';

const dmSans = DM_Sans({ subsets: ['latin'], variable: '--font-dm-sans', display: 'swap' });
const fraunces = Fraunces({ subsets: ['latin'], variable: '--font-fraunces', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'FACIA LINK — African Fashion Ecosystem', template: '%s | FACIA LINK' },
  description: 'Découvrez les mannequins photo, explorez leurs portfolios et accédez aux opportunités qui font grandir les talents africains.',
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || 'https://www.faceafrica.com'),
  openGraph: { title: 'FACIA LINK', description: 'Les visages qui façonnent la mode africaine.', type: 'website', locale: 'fr_SN', images: ['/brand/facia-link-monogram.svg'] },
  twitter: { card: 'summary_large_image', title: 'FACIA LINK', description: 'Les visages qui façonnent la mode africaine.', images: ['/brand/facia-link-monogram.svg'] },
  appleWebApp: { capable: true, title: 'FACIA LINK' },
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="fr"><body className={`${dmSans.variable} ${fraunces.variable}`}><a className="skip-link" href="#contenu-principal">Aller au contenu</a>{children}</body></html>;
}
