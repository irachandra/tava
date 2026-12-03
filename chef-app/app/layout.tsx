import './styles/tokens.css';
import './styles/components.css';
import './styles/app.css';
import {AppShell} from '../components/App';

export const metadata = {
  title: 'Tidy — same chef every week',
  description: 'Vetted personal chefs for San Francisco households, with a pre-briefed backup when your chef can\'t make it.',
  icons: {icon: '/brand/tidy-chef-mark.svg', apple: '/brand/tidy-chef-app-icon.svg'},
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
