// src/components/OrderDetailsModal.jsx
import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X, MapPin, Calendar, Hash, User } from "lucide-react";
import StatusBadge from "./StatusBadge.jsx";
import { useTranslation } from "react-i18next";
import { backdrop, sheet } from "../lib/motion.js";
import { fmtDay } from "../lib/format.js";

const safe = (v, fb = "-") => (v === null || v === undefined ? fb : String(v));

export default function OrderDetailsModal({ open, onClose, order, onUnableToDeliver }) {
  const { t } = useTranslation();
  const statusText = (s) => t(`statuses.${s}`, { defaultValue: safe(s).replace(/_/g, " ") });
  return (
    <AnimatePresence>
      {open && order && (
        <motion.div
          key="details-backdrop"
          variants={backdrop}
          initial="hidden"
          animate="show"
          exit="exit"
          className="fixed inset-0 z-[120] bg-black/50 flex items-end justify-center"
          onClick={onClose}
        >
          <motion.div
            key="details-sheet"
            variants={sheet}
            initial="hidden"
            animate="show"
            exit="exit"
            className="bg-white w-full max-w-[480px] rounded-t-2xl shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom,0px)]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drag handle */}
            <div className="flex justify-center pt-3 pb-1">
              <div className="w-10 h-1 bg-[#DDDDDD] rounded-full" />
            </div>

            {/* Header */}
            <div className="flex items-center justify-between px-5 py-3 border-b border-[#DDDDDD]">
              <div className="text-[19px] font-bold text-[#222222]">{t("order_details")}</div>
              <button onClick={onClose} className="p-1.5 text-[#717171] rounded-full" aria-label={t("close")}>
                <X size={20} />
              </button>
            </div>

            <div className="max-h-[75vh] overflow-auto">
              {/* Order # + status */}
              <div className="flex items-start justify-between px-5 pt-5 pb-3 border-b border-[#DDDDDD]">
                <div>
                  <div className="text-xs text-[#717171] mb-0.5">{t("order_number_label")}</div>
                  <div className="text-lg font-bold text-[#222222] break-all"><bdi dir="ltr">#{safe(order.orderNo)}</bdi></div>
                </div>
                <StatusBadge value={order.currentStatus || order.orderStatus} manual={!!order.deliveredManually} />
              </div>

              {/* Info rows */}
              <div className="px-5 py-4 space-y-3">
                {[
                  { icon: User,     label: t("customer"),        value: safe(order.customerName) },
                  { icon: MapPin,   label: t("city"),            value: safe(order.city) + (order.country ? `, ${order.country}` : "") },
                  { icon: Calendar, label: t("order_date"),      value: fmtDay(order.orderDate) || "-" },
                  { icon: Hash,     label: t("tracking_number"), value: safe(order.trackingNumber) },
                ].map(({ icon: Icon, label, value }) => (
                  <div key={label} className="flex items-start gap-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg flex-shrink-0 bg-[#F7F7F7]">
                      <Icon size={15} className="text-[#717171]" />
                    </div>
                    <div>
                      <div className="text-xs text-[#717171]">{label}</div>
                      <div className="text-sm font-medium text-[#222222] break-words"><bdi>{value}</bdi></div>
                    </div>
                  </div>
                ))}

                {order.customerAddress && (
                  <div className="flex items-start gap-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg flex-shrink-0 bg-[#F7F7F7]">
                      <MapPin size={15} className="text-[#717171]" />
                    </div>
                    <div>
                      <div className="text-xs text-[#717171]">{t("address")}</div>
                      <div className="text-sm font-medium text-[#222222] break-words">{safe(order.customerAddress)}</div>
                    </div>
                  </div>
                )}
              </div>

              {/* Items */}
              {Array.isArray(order.items) && order.items.length > 0 && (
                <div className="mx-5 mb-4 rounded-xl bg-[#F7F7F7] p-4">
                  <div className="text-[15px] font-bold text-[#222222] mb-2">{t("order_info")}</div>
                  <ul className="space-y-1.5">
                    {order.items.map((it, idx) => (
                      <li key={idx} className="flex items-center justify-between text-sm text-[#222222]">
                        <span>{safe(it.productName || it.sku)}</span>
                        <span className="font-semibold">×{safe(it.quantity ?? 1)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Status history */}
              {Array.isArray(order.statusHistory) && order.statusHistory.length > 0 && (
                <div className="mx-5 mb-6 rounded-xl bg-[#F7F7F7] p-4">
                  <div className="text-[15px] font-bold text-[#222222] mb-3">{t("status_history")}</div>
                  <div className="space-y-2.5">
                    {order.statusHistory.slice().reverse().map((h, i) => (
                      <div key={i} className="flex items-center gap-3">
                        <div className="w-2 h-2 rounded-full bg-[#ffcc02] flex-shrink-0" />
                        <span className="text-sm font-medium text-[#222222]">{statusText(h.status)}</span>
                        <span className="text-xs text-[#717171] ms-auto"><bdi>{fmtDay(h.at) || "-"}</bdi></span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Active order: the driver can report they could not deliver it */}
              {onUnableToDeliver && (
                <div className="px-5 pb-6">
                  <button onClick={onUnableToDeliver} className="btn-outline btn w-full" style={{ borderColor: "#222222", borderWidth: 2, fontWeight: 700 }}>
                    {t("cant_deliver")}
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
