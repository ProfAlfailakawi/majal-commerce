import { apiFetch } from './apiFetch';
import { isNativeApp } from './nativeShell';
import { tr } from '../i18n';

/*
 * Download a contract or an order as an Arabic PDF made by the server. Real accounts fetch the document the
 * server authorises for them; the demo has no server-side data, so it posts the few fields it shows and the
 * server only lays them out (no database). The file is saved from a blob, the same way the earnings CSV is.
 */

export class PdfExportError extends Error {}

async function saveBlob(response: Response, filename: string) {
  if (!response.ok) {
    const payload = await response.json().catch(() => ({})) as { error?: string };
    throw new PdfExportError(payload.error || tr('تعذّر إنشاء ملف PDF الآن. حاول مرة أخرى بعد لحظات.'));
  }
  const blob = await response.blob();
  // Inside the Apple/Google app shells a blob download is not reliable: hand the file to the system share sheet
  // (Save to Files, Print, Mail) when it can take files, else show it in the shell's own viewer.
  if (isNativeApp()) {
    const file = new File([blob], filename, { type: 'application/pdf' });
    if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: filename }); return; } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return; // the person closed the sheet
      }
    }
    window.open(URL.createObjectURL(blob), '_blank');
    return;
  }
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

const safe = (id: string) => id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60) || 'file';

export async function downloadContractPdf(contractId: string) {
  const response = await apiFetch(`/api/v1/domain/contracts/${encodeURIComponent(contractId)}/pdf`, { credentials: 'same-origin' });
  await saveBlob(response, `majal-contract-${safe(contractId)}.pdf`);
}

export async function downloadOrderPdf(orderId: string) {
  const response = await apiFetch(`/api/v1/orders/${encodeURIComponent(orderId)}/pdf`, { credentials: 'same-origin' });
  await saveBlob(response, `majal-order-${safe(orderId)}.pdf`);
}

export async function downloadDemoPdf(kind: 'contract' | 'order', fields: Record<string, unknown>) {
  const response = await apiFetch(`/api/v1/demo/pdf/${kind}`, {
    method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fields)
  });
  await saveBlob(response, `majal-demo-${kind}.pdf`);
}
