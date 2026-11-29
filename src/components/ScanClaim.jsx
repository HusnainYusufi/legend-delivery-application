// src/components/ScanClaim.jsx
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Camera, QrCode, Loader2, ArrowLeft, CheckCircle } from "lucide-react";
import ScannerOverlay from "./ScannerOverlay.jsx";
import { ensureCameraPermission, startWebQrScanner } from "../lib/scanner.js";
import { parseOrderNumberFromScan, claimPickupByOrderNo, errorText } from "../lib/api.js";

export default function ScanClaim({ onBack }) {
  const { t } = useTranslation();
  const [scanOpen, setScanOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);
  const [error, setError] = useState("");
  const scannerRef = useRef(null);
  // The camera keeps decoding (12 frames a second) until stop() finishes, so
  // one label can fire several times. Only the first read of a session counts;
  // the rest used to send a second claim whose "already in your list" reply
  // replaced the success message.
  const handledRef = useRef(false);
  const scanDelayTimer = useRef(null);
  const toastTimer = useRef(null);
  const scannerDivId = "scan-claim-div";
  const [scannerKey, setScannerKey] = useState(0);

  const stopScanner = useCallback(async () => {
    try { await scannerRef.current?.stop?.(); } catch {}
    scannerRef.current = null;
  }, []);

  const beginScan = useCallback(async () => {
    const perm = await ensureCameraPermission();
    if (!perm.granted) { setError(t("camera_permission_denied")); setScanOpen(false); return; }
    if (scanDelayTimer.current) clearTimeout(scanDelayTimer.current);
    scanDelayTimer.current = setTimeout(async () => {
      try {
        const s = await startWebQrScanner(
          scannerDivId,
          async (decoded) => {
            if (handledRef.current) return;
            handledRef.current = true;
            await stopScanner();
            setScanOpen(false);
            const orderNo = parseOrderNumberFromScan(decoded);
            if (!orderNo) { setError("QR didn't contain an order number."); return; }
            try {
              setBusy(true); setError("");
              const claim = await claimPickupByOrderNo(orderNo);
              setToast({ type: "success", msg: claim?.alreadyClaimed ? t("already_claimed", { orderNo }) : t("claimed_success", { orderNo }) });
              if (toastTimer.current) clearTimeout(toastTimer.current);
              toastTimer.current = setTimeout(() => setToast(null), 3000);
            } catch (e) {
              const msg = errorText(e, "Claim failed");
              setError(/already delivered/i.test(msg) ? t("order_already_delivered") : msg);
            } finally { setBusy(false); }
          },
          (err) => { setError(errorText(err, t("camera_init_failed"))); setScanOpen(false); }
        );
        scannerRef.current = s;
      } catch { setError(t("camera_init_failed")); setScanOpen(false); }
    }, 80);
  }, [scannerDivId, stopScanner, t]);

  useEffect(() => {
    if (scanOpen) beginScan();
    return () => { stopScanner(); };
  }, [scanOpen, beginScan, stopScanner]);

  /* Cleanup all timers on unmount */
  useEffect(() => () => {
    if (scanDelayTimer.current) clearTimeout(scanDelayTimer.current);
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  return (
    <section className="view-animate">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 pt-[calc(1rem+env(safe-area-inset-top,0px))] pb-4 border-b border-[#DDDDDD] bg-white">
        <button onClick={onBack} className="p-2 text-[var(--muted)] rounded-full hover:bg-[#F7F7F7]">
          <ArrowLeft size={22} className="rtl-flip" />
        </button>
        <h2 className="text-[17px] font-semibold text-[var(--text)]">
          {t("scan_product") || "Scan to Claim"}
        </h2>
      </div>

      {/* Hero */}
      <div className="px-4 pt-10 pb-6 text-center">
        <div className="mx-auto h-20 w-20 rounded-2xl flex items-center justify-center mb-5"
          style={{ background: 'rgba(255,204,2,0.08)' }}>
          <QrCode size={40} className="text-[#ffcc02]" />
        </div>
        <h3 className="text-[20px] font-bold text-[var(--text)] mb-2">
          {t("claim_any_order") || "Claim any order"}
        </h3>
        <p className="text-sm text-[var(--muted)] max-w-xs mx-auto leading-relaxed">
          {t("scan_product_hint")}
        </p>

        <button
          onClick={() => { handledRef.current = false; setScannerKey((k) => k + 1); setScanOpen(true); }}
          disabled={busy}
          className="btn-primary btn mt-8 w-full max-w-xs mx-auto"
        >
          {busy
            ? <Loader2 size={20} className="animate-spin" />
            : <Camera size={20} />}
          {t("open_camera") || "Open Camera"}
        </button>

        {error && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 max-w-xs mx-auto">
            {error}
          </div>
        )}
      </div>

      <ScannerOverlay
        key={scannerKey}
        visible={scanOpen}
        onClose={async () => { await stopScanner(); setScanOpen(false); }}
        scannerDivId={scannerDivId}
        title={t("scan_to_claim") || "Scan to Claim"}
      />

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-[calc(6rem+env(safe-area-inset-bottom,0px))] left-1/2 -translate-x-1/2 z-[120] w-max max-w-[90vw] rounded-2xl px-5 py-3 shadow-lg text-[#222222] flex items-center gap-2"
          style={{ background: 'linear-gradient(to right, #ffcc02, #e6b800)' }}>
          <CheckCircle size={18} className="flex-shrink-0" />
          <span className="font-semibold text-sm">{toast.msg}</span>
        </div>
      )}
    </section>
  );
}
