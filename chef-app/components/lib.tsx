'use client';
// Client plumbing: API calls, app-wide state (bootstrap data, toast, modal), formatting helpers.
import {createContext, useCallback, useContext, useEffect, useRef, useState} from 'react';
import {useRouter} from 'next/navigation';
import {NEIGHBORHOODS} from '../lib/domain.mjs';


export class ApiError extends Error { status: number; constructor(m: string, s: number) { super(m); this.status = s; } }
export async function api(path: string, {method = 'GET', body}: {method?: string, body?: any} = {}): Promise<any> {
  let r: Response;
  try { r = await fetch('/api/' + path, {method, headers: body ? {'Content-Type': 'application/json'} : {}, body: body ? JSON.stringify(body) : undefined}); }
  catch { throw new ApiError("Can't reach Tava. Check your connection and try again.", 0); }
  const v: any = await r.json().catch(() => ({error: 'Unexpected response. Please try again.'}));
  if (!r.ok) throw new ApiError(v.error || 'Please try again.', r.status);
  return v;
}

// ---------- Analytics ----------
// Anonymous funnel events (see TRACKED in lib/server/services.mjs). A random id per browser; no names or emails.
function anonId() {
  try { let a = localStorage.getItem('tava_anon'); if (!a) { a = uid(); localStorage.setItem('tava_anon', a); } return a; }
  catch { return 'no-storage-' + Math.random().toString(36).slice(2, 10); }
}
export function track(name: string, props: Record<string, any> = {}) {
  try {
    fetch('/api/track', {method: 'POST', keepalive: true, headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({name, anon: anonId(), path: location.pathname, props})}).catch(() => {});
  } catch { /* never break the page for analytics */ }
}

// ---------- Photos ----------
// Resize in the browser before upload: longest side 1600px, WebP (JPEG where WebP isn't supported), about 300 KB.
export async function uploadPhoto(file: File): Promise<string> {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type) && !/\.(jpe?g|png|webp|heic)$/i.test(file.name)) throw new ApiError('Choose a photo (JPEG, PNG or WebP).', 415);
  const bitmap = await createImageBitmap(file).catch(() => { throw new ApiError("We couldn't read that photo. Try a JPEG or PNG.", 415); });
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const toBlob = (type: string, q: number) => new Promise<Blob | null>(res => canvas.toBlob(res, type, q));
  let blob: Blob | null = null;
  for (const q of [0.82, 0.7, 0.55]) {
    blob = await toBlob('image/webp', q);
    if (!blob || blob.type !== 'image/webp') blob = await toBlob('image/jpeg', q);
    if (blob && blob.size <= 450 * 1024) break;
  }
  if (!blob) throw new ApiError("We couldn't prepare that photo.", 415);
  const r = await fetch('/api/photos', {method: 'POST', headers: {'Content-Type': blob.type}, body: blob});
  const v: any = await r.json().catch(() => ({error: 'Upload failed. Please try again.'}));
  if (!r.ok) throw new ApiError(v.error || 'Upload failed.', r.status);
  return v.url;
}

// ---------- Formatting ----------
export const dateLabel = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric'});
export const longDate = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', {weekday: 'long', month: 'long', day: 'numeric'});
export const initials = (n: string) => String(n || '?').replace(/[^\p{L}\s]/gu, '').split(/\s+/).filter(Boolean).map(p => p[0]).slice(0, 2).join('').toUpperCase() || '?';
export const hood = (k: string) => (NEIGHBORHOODS as any)[k]?.name || k;
export const firstName = (n: string) => String(n || '').split(' ')[0];
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());
export const timeToMin = (t: string) => { const [h, m] = String(t || '').split(':').map(Number); return h * 60 + (m || 0); };
export const dollarsToCents = (v: any) => Math.round(Number(String(v).replace(/[$,]/g, '')) * 100);
export const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'});
export const plural = (n: number, w: string, ws = w + 's') => `${n} ${n === 1 ? w : ws}`;

// Where to send someone after sign-in / onboarding (a chef they were looking at, a visit link). Same browser only.
const RETURN_KEY = 'tava_return';
const safePath = (p: any) => typeof p === 'string' && p.startsWith('/') && !p.startsWith('//') ? p : '';
export function rememberReturn(path: string) { try { if (safePath(path)) sessionStorage.setItem(RETURN_KEY, path); } catch { /* storage off */ } }
export function peekReturn(): string { try { return safePath(sessionStorage.getItem(RETURN_KEY)); } catch { return ''; } }
// The neighborhood and service someone searched for, so onboarding doesn't ask again (WCAG 3.3.7).
const SEARCH_KEY = 'tava_search';
export function rememberSearch(v: {neighborhood?: string, service?: string, people?: number}) { try { sessionStorage.setItem(SEARCH_KEY, JSON.stringify({...peekSearch(), ...v})); } catch { /* storage off */ } }
export function peekSearch(): {neighborhood?: string, service?: string, people?: number} { try { return JSON.parse(sessionStorage.getItem(SEARCH_KEY) || '{}') || {}; } catch { return {}; } }
// Every guest price uses the same household size: what they last told us, else 2.
export const DEFAULT_PEOPLE = 2;
export function searchPeople(): number { const n = Number(peekSearch().people); return n >= 1 && n <= 20 ? n : DEFAULT_PEOPLE; }
// Answers to the guest quiz, kept until they create an account and become the household profile.
const QUIZ_KEY = 'tava_quiz';
export function rememberQuiz(q: any) { try { sessionStorage.setItem(QUIZ_KEY, JSON.stringify(q)); } catch { /* storage off */ } }
export function peekQuiz(): any { try { return JSON.parse(sessionStorage.getItem(QUIZ_KEY) || 'null'); } catch { return null; } }
export function clearQuiz() { try { sessionStorage.removeItem(QUIZ_KEY); } catch { /* storage off */ } }
export function takeReturn(): string { const p = peekReturn(); try { sessionStorage.removeItem(RETURN_KEY); } catch { /* storage off */ } return p; }

// Reads a form into a plain object. Checkbox groups (same name, several boxes) become arrays.
export function formData(form: HTMLFormElement) {
  const out: any = {};
  for (const el of Array.from(form.elements) as any[]) {
    if (!el.name || el.disabled || el.tagName === 'BUTTON') continue;
    if (el.type === 'checkbox') {
      const group = form.querySelectorAll(`input[type=checkbox][name="${CSS.escape(el.name)}"]`);
      if (group.length > 1) { out[el.name] ||= []; if (el.checked && el.value) out[el.name].push(el.value); }
      else out[el.name] = el.checked;
    } else if (el.type === 'radio') { if (el.checked) out[el.name] = el.value; }
    else out[el.name] = el.value;
  }
  return out;
}

// ---------- App state ----------
type Modal = {title: string, body: React.ReactNode, submit?: (f: any) => Promise<any>, submitLabel?: string, cancelLabel?: string, danger?: boolean, wide?: boolean} | null;
type Ctx = {
  boot: any, refresh: () => Promise<any>, toast: (m: string, kind?: 'info' | 'error') => void,
  modal: Modal, openModal: (m: Modal) => void, closeModal: () => void,
  run: <T>(fn: () => Promise<T>, ok?: string, onError?: (message: string) => void) => Promise<T>, go: (path: string, message?: string) => Promise<void>,
  cache: any,
};
const AppCtx = createContext<Ctx>(null as any);
export const useApp = () => useContext(AppCtx);

export function AppProvider({children}: {children: React.ReactNode}) {
  const router = useRouter();
  const [boot, setBoot] = useState<any>(null);
  const [toastState, setToast] = useState<{message: string, kind: string, n: number} | null>(null);
  const [modal, setModal] = useState<Modal>(null);
  const [modalError, setModalError] = useState('');
  const cache = useRef<any>({}).current;
  const timer = useRef<any>(null);

  const refresh = useCallback(async () => { const b = await api('bootstrap'); setBoot(b); return b; }, []);
  useEffect(() => { refresh().catch(e => setBoot({error: e.message})); }, [refresh]);

  const toast = useCallback((message: string, kind: 'info' | 'error' = 'info') => {
    setToast(t => ({message, kind, n: (t?.n || 0) + 1}));
    clearTimeout(timer.current); timer.current = setTimeout(() => setToast(null), 5000);
  }, []);
  const openModal = useCallback((m: Modal) => { setModalError(''); setModal(m); }, []);
  const closeModal = useCallback(() => { setModal(null); setModalError(''); }, []);
  const modalOpen = useRef(false); modalOpen.current = !!modal;

  // onError: show the message next to the form that failed (inline) instead of a toast.
  const run = useCallback(async <T,>(fn: () => Promise<T>, ok?: string, onError?: (message: string) => void): Promise<T> => {
    try { const r = await fn(); if (ok) toast(ok); return r; }
    catch (e: any) {
      if (onError) onError(e.message); else if (modalOpen.current) setModalError(e.message); else toast(e.message, 'error');
      if (e.status === 401) await refresh().catch(() => {});
      throw e;
    }
  }, [toast, refresh]);
  const go = useCallback(async (path: string, message?: string) => {
    await refresh(); if (message) toast(message);
    router.push(path);
  }, [refresh, toast, router]);

  return <AppCtx.Provider value={{boot, refresh, toast, modal, openModal, closeModal, run, go, cache}}>
    {children}
    <ModalHost modal={modal} error={modalError} close={closeModal} />
    <div className="toast" role="status" aria-live="polite" data-kind={toastState?.kind} data-visible={!!toastState} key={toastState?.n}>{toastState?.message}</div>
  </AppCtx.Provider>;
}

function ModalHost({modal, error, close}: {modal: Modal, error: string, close: () => void}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const d = ref.current; if (!d) return;
    if (modal && !d.open) d.showModal();
    if (!modal && d.open) d.close();
  }, [modal]);
  return <dialog ref={ref} className={'sheet' + (modal?.wide ? ' sheet--wide' : '')} aria-labelledby="sheet-title" onClose={() => modal && close()}
    onClick={e => { if (e.target === ref.current) close(); }}>
    {modal && <form onSubmit={async e => {
      e.preventDefault();
      if (!modal.submit) return close();
      setBusy(true);
      try { await modal.submit(formData(e.currentTarget)); } catch { /* shown inside the sheet */ } finally { setBusy(false); }
    }}>
      <div className="sheet__head"><h2 id="sheet-title" className="t-title">{modal.title}</h2>
        <button type="button" className="icon-btn" aria-label="Close" onClick={close}>×</button></div>
      <div className="sheet__body">{error && <div className="tc-alert" role="alert"><div><strong>That didn't work</strong><p>{error}</p></div></div>}{modal.body}</div>
      <div className="sheet__foot">
        <button type="button" className="tc-btn tc-btn--secondary" onClick={close}>{modal.cancelLabel || (modal.submit ? 'Cancel' : 'Close')}</button>
        {modal.submit && <button className={'tc-btn ' + (modal.danger ? 'tc-btn--danger' : 'tc-btn--primary')} disabled={busy}>{busy ? 'Working…' : modal.submitLabel || 'Save'}</button>}
      </div>
    </form>}
  </dialog>;
}

// Loads data for a view; re-runs when deps change. Returns [data, error, reload].
export function useLoad<T = any>(fn: () => Promise<T>, deps: any[]): [T | null, string, () => void] {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    setError('');
    fn().then(d => { if (live) setData(d); }, e => { if (live) setError(e.message); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  return [data, error, () => setN(x => x + 1)];
}
