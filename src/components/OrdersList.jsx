// src/components/OrdersList.jsx
import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { gsap } from "gsap";
import {
  RefreshCcw, Loader2, Info, CheckCircle2, X, Search, AlertTriangle, ChevronDown,
  FileText, Star, MapPin, User, Clock3, XCircle, Ban, Undo2,
} from "lucide-react";
import Money from "./Money.jsx";
import { useTranslation } from "react-i18next";
import { fmtDay, fmtDateTime } from "../lib/format.js";
import OrderNo from "./OrderNo.jsx";
import {
  fetchAssignedOrders, AUTH_BASE_URL, verifyOrderOtp,
  fetchMyInTransit, fetchMyDelivered, returnOrderToPool,
} from "../lib/api.js";
import { getAuth } from "../lib/auth.js";
import { rejectText } from "./rr/rejectText.js";
import StatusBadge from "./StatusBadge.jsx";
import OtpModal from "./OtpModal.jsx";
import OrderDetailsModal from "./OrderDetailsModal.jsx";
import ScreenHeader from "./ScreenHeader.jsx";

const safeText = (v, { fallback = "-" } = {}) => {
  if (v == null) return fallback;
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return String(v);
  try { const json = JSON.stringify(v); return json.length > 160 ? json.slice(0,157)+"…" : json; }
  catch { return fallback; }
};
const errorToString = (e) => {
  if (!e) return "Unknown error";
  if (typeof e === "string") return e;
  if (typeof e?.message === "string") return e.message;
  try { const json = JSON.stringify(e); return json.length > 300 ? json.slice(0,297)+"…" : json; }
  catch { return String(e); }
};
const norm = (s) => String(s || "").trim().toUpperCase();

function pkgStatusOf(order) {
  const s = order?.__pkg?.pkgStatus || order?.driverView?.package?.status || order?.currentStatus || order?.orderStatus || "";
  return String(s).toUpperCase();
}
function driverRefSearchOf(order) {
  return order?.__pkg?.driverRefSearch || order?.driverView?.driverRefSearch || "";
}
function pkgKeyOf(order) {
  return order?.__pkg?.pkgKey || order?.driverView?.pkgKey || "";
}
function otpSearchKeyOf(order) {
  return pkgKeyOf(order) || driverRefSearchOf(order) || "";
}

// All Delivered card footer: Details + Upload a Review, or the review's state.
// Upload is offered only inside the review window (48 hours after delivery).
function ReviewAction({ review, windowOpen = true, onUpload, t }) {
  if (review?.status === "PENDING") {
    return <span className="ad-review ad-review--wait"><Clock3 size={17} />{t("review_pending_short")}</span>;
  }
  if (review?.status === "APPROVED") {
    return <span className="ad-review ad-review--ok"><CheckCircle2 size={17} />{t("review_approved_short")} · <Money amount={review.rewardSar} sign="+" /></span>;
  }
  if (!windowOpen) {
    return <span className="ad-review ad-review--closed"><Ban size={17} />{t("review_window_closed")}</span>;
  }
  return (
    <button type="button" className="btn btn-primary ad-btn" onClick={onUpload}>
      <Star size={19} />{review?.status === "REJECTED" ? t("review_upload_again") : t("review_upload_cta")}
    </button>
  );
}

export default function OrdersList({ showDeliveredOnly = false, onBack, onOpenDetails, onUploadReview }) {
  const { t } = useTranslation();
  const listRef = useRef(null);
  const deliveredTimer = useRef(null);
  const noteSuccessTimer = useRef(null);
  const gsapCtx = useRef(null);
  const [orders, setOrders] = useState([]);
  const [page, setPage] = useState(1);
  const [limit] = useState(20);
  const [count, setCount] = useState(0);
  const [serverHasMore, setServerHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [subTab, setSubTab] = useState("undelivered");
  const [q, setQ] = useState("");
  const [qLive, setQLive] = useState("");
  useEffect(() => { const id = setTimeout(() => setQ(qLive), 200); return () => clearTimeout(id); }, [qLive]);

  const [otpOrder, setOtpOrder] = useState(null);
  const [otpOpen, setOtpOpen] = useState(false);
  const [otpLoading, setOtpLoading] = useState(false);
  const [otpError, setOtpError] = useState("");

  const [noteOrder, setNoteOrder] = useState(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteLoading, setNoteLoading] = useState(false);
  const [noteError, setNoteError] = useState("");
  const [noteSuccess, setNoteSuccess] = useState("");
  const [noteComment, setNoteComment] = useState("");
  const [noteReason, setNoteReason] = useState("");
  const [noteStep, setNoteStep] = useState("reason"); // "reason" -> "confirm"

  // Why the driver could not deliver (API ReturnReasonEnum).
  const RETURN_REASONS = [
    { value: "CUSTOMER_NO_RESPONSE", label: t("reason_no_response") },
    { value: "CUSTOMER_POSTPONED",   label: t("reason_postponed") },
    { value: "RECEIVE_ANOTHER_TIME", label: t("reason_another_time") },
    { value: "CHANGE_PRODUCT",       label: t("reason_change_product") },
    { value: "OTHER",                label: t("reason_other") },
  ];
  // The note is optional, except for "Other".
  const canReturn = !!noteReason && !noteLoading && (noteReason !== "OTHER" || noteComment.trim().length > 0);
  const openUnableToDeliver = (o) => {
    setNoteOrder(o); setNoteOpen(true); setNoteError(""); setNoteComment(""); setNoteReason(""); setNoteStep("reason");
  };
  const isActive = (o) => ["IN_TRANSIT", "OUT_FOR_DELIVERY"].includes(pkgStatusOf(o));

  const [deliveredMsg, setDeliveredMsg] = useState("");
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detailsOrder, setDetailsOrder] = useState(null);

  const auth = getAuth();
  const role = auth?.role || auth?.userType || null;
  const isDriver = role && String(role).toLowerCase() === "driver";
  const hasMore = isDriver ? serverHasMore : orders.length < count;

  const driverLoad = async ({ reset }) => {
    const res = await fetchMyInTransit({ page: reset ? 1 : page, limit });
    setServerHasMore(res.hasMore ?? false);
    const next = Array.isArray(res.orders) ? res.orders : [];
    if (reset) { setOrders(next); setPage(2); } else { setOrders((prev) => [...prev, ...next]); setPage((p) => p + 1); }
  };

  const driverDeliveredLoad = async ({ reset }) => {
    const res = await fetchMyDelivered({ page: reset ? 1 : page, limit });
    setServerHasMore(res.hasMore ?? false);
    setCount(res.total || 0);
    const next = Array.isArray(res.orders) ? res.orders : [];
    if (reset) { setOrders(next); setPage(2); } else { setOrders((prev) => [...prev, ...next]); setPage((p) => p + 1); }
  };

  const staffLoad = async ({ reset }) => {
    const res = await fetchAssignedOrders({ page: reset ? 1 : page, limit: 15, sortBy: "orderDate", sortDir: "desc" });
    setCount(res.count || 0);
    const next = Array.isArray(res.orders) ? res.orders : [];
    if (reset) { setOrders(next); setPage(2); } else { setOrders((prev) => [...prev, ...next]); setPage((p) => p + 1); }
  };

  const load = async ({ reset = false } = {}) => {
    try {
      setError("");
      if (reset) { setLoading(true); setServerHasMore(false); } else setLoadingMore(true);
      if (isDriver) {
        if (showDeliveredOnly || subTab === "delivered") await driverDeliveredLoad({ reset });
        else await driverLoad({ reset });
      } else await staffLoad({ reset });
    } catch (e) {
      setError(`${errorToString(e)} [AUTH_BASE=${AUTH_BASE_URL}]`);
    } finally { setLoading(false); setLoadingMore(false); }
  };

  useEffect(() => { load({ reset: true }); }, [isDriver, showDeliveredOnly, subTab]); // eslint-disable-line

  const filteredByQuery = useMemo(() => {
    if (!isDriver) return orders;
    const query = norm(q);
    if (!query) return orders;
    return orders.filter((o) => {
      const a = norm(pkgKeyOf(o));
      const b = norm(driverRefSearchOf(o));
      const c = norm(o.orderNo);
      return a.includes(query) || b.includes(query) || c.includes(query);
    });
  }, [orders, q, isDriver]);

  const driverUndelivered = useMemo(
    () => filteredByQuery.filter((o) => { const s = pkgStatusOf(o); return s === "IN_TRANSIT" || s === "OUT_FOR_DELIVERY"; }),
    [filteredByQuery]
  );
  const driverDelivered = useMemo(() => filteredByQuery.filter((o) => pkgStatusOf(o) === "DELIVERED"), [filteredByQuery]);

  const shownOrders = isDriver
    ? showDeliveredOnly ? filteredByQuery
      : subTab === "delivered" ? driverDelivered
      : driverUndelivered
    : orders;

  /* Animate cards in when list changes */
  useEffect(() => {
    if (!listRef.current) return;
    const cards = listRef.current.querySelectorAll("article");
    if (!cards.length) return;
    const tween = gsap.fromTo(cards,
      { opacity: 0, y: 20 },
      { opacity: 1, y: 0, duration: 0.4, stagger: 0.05, ease: "power3.out", clearProps: "transform" }
    );
    gsapCtx.current = tween;
    return () => { tween.kill(); };
  }, [shownOrders]);

  /* Cleanup all timers on unmount */
  useEffect(() => () => {
    if (deliveredTimer.current) clearTimeout(deliveredTimer.current);
    if (noteSuccessTimer.current) clearTimeout(noteSuccessTimer.current);
    if (gsapCtx.current) gsapCtx.current.kill();
  }, []);

  const onVerifyOtp = async (code) => {
    if (!otpOrder?.orderNo) return;
    setOtpLoading(true); setOtpError("");
    try {
      await verifyOrderOtp(otpOrder.orderNo, code, pkgKeyOf(otpOrder));
      setOtpOpen(false);
      setDeliveredMsg("OTP verified. Order delivered ✅");
      if (deliveredTimer.current) clearTimeout(deliveredTimer.current);
      deliveredTimer.current = setTimeout(() => setDeliveredMsg(""), 2000);
      await load({ reset: true });
    } catch (e) { setOtpError(e?.code === "OTP_WRONG" ? t("otp_wrong") : errorToString(e)); }
    finally { setOtpLoading(false); }
  };

  const onReturnOrder = async () => {
    if (!noteOrder?.orderNo || !canReturn) return;
    setNoteLoading(true); setNoteError("");
    try {
      await returnOrderToPool(noteOrder.orderNo, noteReason, noteComment);
      setNoteOpen(false);
      setNoteSuccess(t("return_done"));
      if (noteSuccessTimer.current) clearTimeout(noteSuccessTimer.current);
      noteSuccessTimer.current = setTimeout(() => setNoteSuccess(""), 2500);
      await load({ reset: true });
    } catch (e) { setNoteError(errorToString(e)); }
    finally { setNoteLoading(false); }
  };

  const pageTitle = isDriver
    ? showDeliveredOnly ? (t("delivered_title") || t("delivered_nav")) : (t("orders_title") || "My Orders")
    : (t("orders_title") || "Assigned Orders");

  const deliveredView = isDriver && showDeliveredOnly;
  const searchBox = (
    <div className={`search-bar${deliveredView ? " search-bar--hero" : ""}`}>
      <Search size={16} className="text-[var(--muted)] flex-shrink-0" />
      <input
        type="text"
        inputMode="search"
        placeholder={t("search_otp_or_order")}
        value={qLive}
        onChange={(e) => setQLive(e.target.value)}
      />
      {qLive && (
        <button onClick={() => { setQLive(""); setQ(""); }} className="text-[var(--muted)]">
          <X size={16} />
        </button>
      )}
    </div>
  );

  return (
    <section className="view-animate">
      {deliveredView && <ScreenHeader title={t("delivered_nav")} onBack={onBack}>{searchBox}</ScreenHeader>}

      {/* Header */}
      {!deliveredView && (
      <div className="flex items-center justify-between px-4 pt-[calc(1rem+env(safe-area-inset-top,0px))] pb-4 border-b border-[#DDDDDD] bg-white">
        <h2 className="text-[17px] font-bold text-[var(--text)]">{pageTitle}</h2>
        <button
          onClick={() => load({ reset: true })}
          disabled={loading}
          className="p-2 text-[var(--muted)] rounded-full hover:bg-[#F7F7F7]"
        >
          {loading ? <Loader2 size={18} className="animate-spin" /> : <RefreshCcw size={18} />}
        </button>
      </div>
      )}

      {/* Driver sub-tabs */}
      {isDriver && !showDeliveredOnly && (
        <div className="pill-tabs pt-4">
          <button
            className={`pill-tab${subTab === "undelivered" ? " active" : ""}`}
            onClick={() => setSubTab("undelivered")}
          >
            {t("orders_tab_active")}
            <span className="ms-1.5 text-[11px] opacity-70">({driverUndelivered.length})</span>
          </button>
          <button
            className={`pill-tab${subTab === "delivered" ? " active" : ""}`}
            onClick={() => setSubTab("delivered")}
          >
            {t("orders_tab_delivered")}
            <span className="ms-1.5 text-[11px] opacity-70">({driverDelivered.length})</span>
          </button>
        </div>
      )}

      {/* Search bar */}
      {isDriver && !deliveredView && searchBox}

      {error && (
        <div className="mx-4 mb-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 break-words">
          {error}
        </div>
      )}

      {/* Order list */}
      {loading && orders.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-[var(--muted)]">
          <Loader2 size={28} className="animate-spin mb-3 text-[#ffcc02]" />
          <span className="text-sm">{t("loading")}</span>
        </div>
      ) : shownOrders.length === 0 ? (
        <div className="py-20 text-center text-[var(--muted)] text-sm">
          {q ? t("no_orders_match") : t("no_orders")}
        </div>
      ) : isDriver ? (
        <div ref={listRef} className="px-4 pt-2 space-y-3">
          {shownOrders.map((o) => {
            const pStatus = pkgStatusOf(o);
            const canVerify = pStatus === "IN_TRANSIT" || pStatus === "OUT_FOR_DELIVERY";
            const key = pkgKeyOf(o);
            const dateStr = fmtDay(o.orderDate);

            // All Delivered: Details (full Order Details, with the delivery photo)
            // and Upload a Review for this order, side by side.
            if (deliveredView && pStatus === "DELIVERED") {
              const at = o.__pkg?.deliveredAt || o.updatedAt;
              const day = fmtDay(at);
              // Review window from the server; older servers send none: treat as open.
              const rw = o.reviewWindow;
              const windowOpen = rw ? rw.open !== false && (!rw.endsAt || new Date(rw.endsAt).getTime() > Date.now()) : true;
              const canReview = !o.review || o.review.status === "REJECTED";
              const reviewDue = canReview && windowOpen && rw?.endsAt;
              const windowEnd = rw?.endsAt
                ? fmtDateTime(rw.endsAt, { year: undefined })
                : "";
              return (
                <motion.article key={(o._id || o.orderNo) + ":" + (o.__pkg?.id || "")} className="card ad-card" whileTap={{ scale: 0.99 }}>
                  <div className="flex items-center justify-between mb-2">
                    <span className="rr-pill rr-pill--ok rr-pill--check ad-pill"><CheckCircle2 size={17} />{t("status_delivered")}</span>
                    {day && <span className="text-[14px] text-[var(--text-2)]"><bdi>{day}</bdi></span>}
                  </div>
                  <div className="text-[19px] font-bold text-[var(--text)] break-all"><OrderNo no={safeText(o.orderNo)} /></div>
                  {o.city && <div className="ad-meta"><MapPin size={16} />{safeText(o.city)}</div>}
                  {o.customerName && <div className="ad-meta"><User size={16} />{safeText(o.customerName)}</div>}
                  {key && <span className="ad-otp">OTP: {key}</span>}
                  {o.review?.status === "REJECTED" && rejectText(t, o.review) && (
                    <div className={`ad-rejected${rejectText(t, o.review).includes("\n") ? " ad-rejected--list" : ""}`}><XCircle size={14} />{rejectText(t, o.review)}</div>
                  )}
                  {reviewDue && (
                    <div className="ad-deadline"><Clock3 size={14} />{t("review_window_by")} <bdi>{windowEnd}</bdi></div>
                  )}
                  <div className="grid grid-cols-2 gap-3 mt-3">
                    <button type="button" className="btn btn-outline ad-btn" onClick={() => onOpenDetails?.(o)}>
                      <FileText size={19} />{t("details")}
                    </button>
                    <ReviewAction review={o.review} windowOpen={windowOpen} t={t} onUpload={() => onUploadReview?.(o)} />
                  </div>
                </motion.article>
              );
            }

            return (
              <motion.article key={(o._id || o.orderNo) + ":" + (o.__pkg?.id || "")} className="card overflow-hidden" whileTap={{ scale: 0.985 }}>
                <div className="p-4">
                  {/* Top row: status + date */}
                  <div className="flex items-center justify-between mb-2">
                    <StatusBadge value={pStatus || o.currentStatus} manual={!pStatus && !!o.deliveredManually} />
                    {dateStr && <span className="text-xs text-[var(--muted)]"><bdi>{dateStr}</bdi></span>}
                  </div>

                  {/* Order # */}
                  <div className="text-[16px] font-bold text-[var(--text)] mb-0.5 break-all">
                    {safeText(o.orderNo)}
                  </div>

                  {/* Customer + city */}
                  {o.customerName && (
                    <div className="text-sm text-[var(--muted)]">{safeText(o.customerName)}</div>
                  )}
                  {o.city && (
                    <div className="text-sm text-[var(--muted)]">{safeText(o.city)}</div>
                  )}

                  {/* OTP key badge */}
                  {key && (
                    <div className="mt-2">
                      <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-[rgba(255,204,2,0.08)] text-[#ffcc02] font-semibold">
                        OTP: {key}
                      </span>
                    </div>
                  )}
                </div>

                {/* Divider + actions */}
                <div className="border-t border-[#DDDDDD] px-4 py-3 flex items-center gap-3">
                  <button
                    onClick={() => { setDetailsOrder(o); setDetailsOpen(true); }}
                    className="text-sm font-semibold text-[var(--text)] underline underline-offset-2"
                  >
                    {t("details")}
                  </button>

                  {canVerify && (
                    <>
                      <button
                        onClick={() => { setOtpOrder(o); setOtpOpen(true); setOtpError(""); }}
                        className="btn-primary btn text-sm px-4 py-2 ms-auto"
                      >
                        <CheckCircle2 size={15} />
                        {t("verify_otp")}
                      </button>
                      <button
                        onClick={() => openUnableToDeliver(o)}
                        className="btn-outline-red btn text-sm px-3 py-2"
                        aria-label={t("cant_deliver")}
                      >
                        <AlertTriangle size={15} />
                      </button>
                    </>
                  )}
                </div>
              </motion.article>
            );
          })}
        </div>
      ) : (
        // Staff view
        <div ref={listRef} className="px-4 pt-2 space-y-3">
          {shownOrders.map((o) => {
            const statusVal = o.currentStatus || o.orderStatus;
            return (
              <motion.article key={o._id || o.orderNo} className="card p-4" whileTap={{ scale: 0.985 }}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <StatusBadge value={statusVal} />
                    <div className="text-[16px] font-bold text-[var(--text)] mt-1.5 break-all">
                      {safeText(o.orderNo)}
                    </div>
                    {o.customerName && <div className="text-sm text-[var(--muted)] mt-0.5">{safeText(o.customerName)}</div>}
                    {o.city && <div className="text-sm text-[var(--muted)]">{safeText(o.city)}</div>}
                  </div>
                  <button
                    onClick={() => { setDetailsOrder(o); setDetailsOpen(true); }}
                    className="flex-shrink-0 text-sm font-semibold text-[var(--text)] underline underline-offset-2 mt-1"
                  >
                    {t("details")}
                  </button>
                </div>
              </motion.article>
            );
          })}
        </div>
      )}

      {/* Load more */}
      {hasMore && (
        <div className="flex justify-center mt-4 mb-2">
          <button
            onClick={() => load({ reset: false })}
            disabled={loadingMore}
            className="btn-outline btn px-6 py-2.5 text-sm"
          >
            {loadingMore ? <Loader2 size={16} className="animate-spin" /> : <ChevronDown size={16} />}
            <span className="ms-1">{t("load_more")}</span>
          </button>
        </div>
      )}

      {/* OTP Modal */}
      <OtpModal
        open={otpOpen}
        orderNo={otpOrder?.orderNo}
        loading={otpLoading}
        error={otpError}
        onClose={() => setOtpOpen(false)}
        onSubmit={onVerifyOtp}
      />

      {/* Details Modal */}
      <OrderDetailsModal
        open={detailsOpen}
        order={detailsOrder}
        onClose={() => setDetailsOpen(false)}
        onUnableToDeliver={isDriver && detailsOrder && isActive(detailsOrder)
          ? () => { setDetailsOpen(false); openUnableToDeliver(detailsOrder); }
          : undefined}
      />

      {/* Unable to Deliver: pick a reason, then confirm (optional note) */}
      <AnimatePresence>
      {noteOpen && (
        <motion.div
          key="note-backdrop"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-[120] bg-black/50 flex items-end justify-center"
          onClick={() => setNoteOpen(false)}
        >
          <motion.div
            key="note-sheet"
            initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }}
            transition={{ type: "spring", damping: 32, stiffness: 320 }}
            className="bg-white w-full max-w-[480px] rounded-t-2xl shadow-2xl max-h-[92vh] overflow-auto pb-[env(safe-area-inset-bottom,0px)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-center pt-3 pb-1">
              <div className="w-10 h-1 bg-[#DDDDDD] rounded-full" />
            </div>
            <div className="flex items-start gap-3 px-5 pt-2">
              <button onClick={() => setNoteOpen(false)} className="p-1.5 -ms-1.5 text-[var(--text)] rounded-full" aria-label={t("close")}>
                <X size={22} />
              </button>
              <div className="min-w-0 pt-0.5">
                <div className="text-[19px] font-bold text-[var(--text)]">{t("cant_deliver")}</div>
                <div className="text-sm text-[var(--muted)] mt-1">
                  {noteStep === "reason" ? t("unable_select_reason") : <>{t("order_label")} <bdi dir="ltr">#{noteOrder?.orderNo}</bdi></>}
                </div>
              </div>
            </div>
            <div className="px-5 pt-5 pb-8">
              {noteError && (
                <div className="mb-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">{noteError}</div>
              )}

              {noteStep === "reason" ? (
                <>
                  <div className="space-y-2.5 mb-5" role="radiogroup" aria-label={t("unable_select_reason")}>
                    {RETURN_REASONS.map((r) => {
                      const on = noteReason === r.value;
                      return (
                        <button
                          key={r.value}
                          type="button"
                          role="radio"
                          aria-checked={on}
                          onClick={() => setNoteReason(r.value)}
                          className={`w-full flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl border bg-white text-start transition-colors ${on ? "border-[#ffcc02]" : "border-[#DDDDDD]"}`}
                        >
                          <span className="text-[15px] font-medium text-[var(--text)]">{r.label}</span>
                          <span aria-hidden="true" className={`flex-shrink-0 w-6 h-6 rounded-full border-2 flex items-center justify-center ${on ? "border-[#ffcc02]" : "border-[#BDBDBD]"}`}>
                            {on && <span className="w-3 h-3 rounded-full bg-[#ffcc02]" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <button onClick={() => setNoteStep("confirm")} disabled={!noteReason} className="btn-primary btn w-full">
                    {t("continue_btn")}
                  </button>
                </>
              ) : (
                <>
                  <div className="rounded-xl bg-[#F7F7F7] px-4 py-3 mb-3">
                    <div className="text-xs text-[var(--muted)]">{t("unable_reason_label")}</div>
                    <div className="text-sm font-semibold text-[var(--text)] mt-0.5">
                      {RETURN_REASONS.find((r) => r.value === noteReason)?.label}
                    </div>
                  </div>
                  <p className="text-sm text-[var(--muted)] mb-4">{t("return_explain")}</p>

                  <label className="block text-sm font-semibold text-[var(--text)] mb-1" htmlFor="attempt-note">
                    {noteReason === "OTHER" ? t("other_note_label") : t("attempt_note_label")}
                  </label>
                  <textarea
                    id="attempt-note"
                    value={noteComment}
                    onChange={(e) => setNoteComment(e.target.value.slice(0, 300))}
                    maxLength={300}
                    rows={3}
                    dir="auto"
                    placeholder={t("attempt_note_placeholder")}
                    disabled={noteLoading}
                    className="w-full mb-4 rounded-xl border border-[#DDDDDD] bg-white px-3 py-2.5 text-sm text-[var(--text)] resize-none focus:outline-none focus:border-[var(--text)]"
                  />

                  <button onClick={onReturnOrder} disabled={!canReturn} className="btn-primary btn w-full">
                    {noteLoading ? <Loader2 size={18} className="animate-spin" /> : <Undo2 size={18} />}
                    {noteLoading ? t("submitting") : t("return_order")}
                  </button>
                  <button onClick={() => setNoteStep("reason")} disabled={noteLoading} className="btn-outline btn w-full mt-3">
                    {t("back")}
                  </button>
                </>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* Delivery success */}
      <AnimatePresence>
      {deliveredMsg && (
        <motion.div
          key="delivered-overlay"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          className="fixed inset-0 z-[150] bg-black/60 flex items-center justify-center p-6"
        >
          <motion.div
            initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
            transition={{ type: "spring", damping: 20, stiffness: 300 }}
            className="card p-8 text-center max-w-xs w-full"
          >
            <div className="mx-auto mb-4 w-16 h-16 rounded-full bg-green-50 flex items-center justify-center">
              <CheckCircle2 size={36} className="text-green-600" />
            </div>
            <div className="text-[17px] font-bold text-[var(--text)]">{deliveredMsg}</div>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* Note success */}
      {noteSuccess && (
        <div className="fixed bottom-[calc(6rem+env(safe-area-inset-bottom,0px))] left-1/2 -translate-x-1/2 z-[150] w-max max-w-[90vw] rounded-2xl px-5 py-3 shadow-lg text-white text-sm font-semibold flex items-center gap-2 bg-amber-500">
          <AlertTriangle size={16} />
          {noteSuccess}
        </div>
      )}
    </section>
  );
}
