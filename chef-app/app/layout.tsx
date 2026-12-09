import './styles/tokens.css';
import './styles/components.css';
import './styles/app.css';
import {AppShell} from '../components/App';
import {BRAND} from '../lib/domain.mjs';

export const metadata = {
  title: `${BRAND.name} — ${BRAND.tagline}`,
  description: 'Personal chefs for San Francisco households, with a named backup chef at the same price when yours can\'t make it.',
  icons: {icon: BRAND.mark, apple: BRAND.appIcon},
};
export const viewport = {
  width: 'device-width', initialScale: 1, viewportFit: 'cover',
  themeColor: [{media: '(prefers-color-scheme: light)', color: '#fbf7f1'}, {media: '(prefers-color-scheme: dark)', color: '#1a1714'}],
};

export default function RootLayout({children}: {children: React.ReactNode}) {
  return <html lang="en"><head>
    <link rel="preload" href="/fonts/Figtree-latin-wght-normal.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
    <link rel="preload" href="/fonts/Fraunces-latin-full-normal.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
  </head><body className="tc-root"><AppShell>{children}</AppShell></body></html>;
}
