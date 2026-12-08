'use client';

import { Check, Copy, Download, Link2, QrCode } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { ModalDialog } from './ModalDialog';

interface InviteModalProps {
  open: boolean;
  onClose: () => void;
  tripName: string;
  joinCode: string;
}

export function InviteModal({ open, onClose, tripName, joinCode }: InviteModalProps) {
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [qrSvg, setQrSvg] = useState<string>('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [shareUrl, setShareUrl] = useState<string>(`/t/${joinCode}`);

  useEffect(() => {
    if (!open) return;
    const url = `${window.location.origin}/t/${joinCode}`;
    setShareUrl(url);
    Promise.all([
      QRCode.toString(url, { type: 'svg', margin: 1, width: 180 }),
      QRCode.toDataURL(url, { margin: 1, width: 180 }),
    ])
      .then(([svg, dataUrl]) => {
        setQrSvg(svg);
        setQrDataUrl(dataUrl);
      })
      .catch(() => {
        setQrSvg('');
        setQrDataUrl('');
      });
  }, [open, joinCode]);

  const copyText = async (text: string, which: 'link' | 'code') => {
    await navigator.clipboard.writeText(text);
    if (which === 'link') {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } else {
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    }
  };

  const handleDownloadQr = () => {
    if (!qrSvg) return;
    const blob = new Blob([qrSvg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tripsplit-${joinCode.toLowerCase()}-qr.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Invite Collaborators"
      subtitle={`Anyone opening this link or entering code ${joinCode} joins "${tripName}" with their join timestamp recorded`}
    >
      <div className="space-y-5">
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-muted)] p-4 flex flex-col items-center text-center gap-3">
          {qrDataUrl ? (
            <div className="bg-white p-3 rounded-xl shadow-xs">
              <img
                src={qrDataUrl}
                alt={`Invite QR code for ${tripName}`}
                width={180}
                height={180}
                className="block rounded-lg"
              />
            </div>
          ) : (
            <div className="w-40 h-40 rounded-xl bg-[var(--surface)] flex items-center justify-center">
              <QrCode className="w-10 h-10 text-[var(--fg-muted)]" />
            </div>
          )}
          <p className="text-xs text-[var(--fg-muted)]">
            Scan on a friend’s phone to open the live collaborative trip immediately.
          </p>
          {qrSvg && (
            <button
              type="button"
              onClick={handleDownloadQr}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] text-xs font-semibold text-[var(--fg)] hover:border-[var(--accent)] transition"
            >
              <Download className="w-3.5 h-3.5" />
              Download QR (.svg)
            </button>
          )}
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-[var(--fg-muted)] mb-1">
              Join Code
            </label>
            <div className="flex items-center gap-2">
              <code className="flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-muted)] px-3.5 py-2.5 text-base font-mono-num font-bold tracking-widest text-[var(--fg)]">
                {joinCode}
              </code>
              <button
                type="button"
                onClick={() => copyText(joinCode, 'code')}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] text-sm font-semibold hover:border-[var(--accent)]"
              >
                {copiedCode ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                {copiedCode ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--fg-muted)] mb-1">
              Shareable Invite Link
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={shareUrl}
                aria-label="Shareable invite link"
                className="flex-1 min-w-0 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-muted)] px-3 py-2 text-xs font-mono-num text-[var(--fg)]"
              />
              <button
                type="button"
                onClick={() => copyText(shareUrl, 'link')}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--accent)] text-white text-sm font-semibold hover:bg-[var(--accent-hover)]"
              >
                {copiedLink ? <Check className="w-4 h-4" /> : <Link2 className="w-4 h-4" />}
                {copiedLink ? 'Copied!' : 'Copy Link'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </ModalDialog>
  );
}
