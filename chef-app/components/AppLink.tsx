'use client';
// A plain <a href> that navigates client-side on an ordinary click. Used instead of next/link, whose
// production build in vinext 1.0.0-beta.5 throws on click ("e is not a function"). Modifier clicks,
// middle clicks and new-tab opens keep normal browser behavior.
import {useRouter} from 'next/navigation';
import type {AnchorHTMLAttributes} from 'react';

type Props = AnchorHTMLAttributes<HTMLAnchorElement> & {href: string, prefetch?: boolean};
export default function AppLink({href, onClick, prefetch: _prefetch, ...rest}: Props) {
  const router = useRouter();
  return <a href={href} {...rest} onClick={e => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || rest.target === '_blank') return;
    e.preventDefault();
    router.push(href);
  }} />;
}
