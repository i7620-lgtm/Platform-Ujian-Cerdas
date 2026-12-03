import React, { useEffect, useState } from "react";
import type { ExamConfig } from "../../types";
import { ClockIcon } from "../Icons";
import {
  computeInvitationCountdown,
  type InvitationCountdownState,
} from "./invitationCountdownUtils";

interface InvitationCountdownProps {
  config?: ExamConfig | null;
  variant: "mobile" | "desktop";
  formattedStartDate: string;
  paused?: boolean;
  onStarted?: () => void;
}

export const InvitationCountdown: React.FC<InvitationCountdownProps> = React.memo(
  ({ config, variant, formattedStartDate, paused = false, onStarted }) => {
    const [state, setState] = useState<InvitationCountdownState>(() =>
      computeInvitationCountdown(config, Date.now()),
    );

    useEffect(() => {
      if (!config) {
        setState({ isStarted: false, timeLeft: null });
        return;
      }

      const sync = () => {
        const next = computeInvitationCountdown(config, Date.now());
        setState(next);
        if (next.isStarted) {
          onStarted?.();
        }
        return next.isStarted;
      };

      const started = sync();
      if (started || paused) return;

      const timer = setInterval(() => {
        if (typeof document !== "undefined" && document.hidden) return;
        const done = sync();
        if (done) {
          clearInterval(timer);
        }
      }, 1000);

      return () => clearInterval(timer);
    }, [config, paused, onStarted]);

    if (variant === "mobile") {
      return (
        <div className="mt-1.5 pt-1.5 border-t border-slate-200/60 dark:border-slate-700/50">
          {state.isStarted ? (
            <div className="py-1 flex items-center justify-center gap-1 text-emerald-600 dark:text-emerald-400 text-[10px] font-black uppercase animate-pulse">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </span>
              <span>Ujian Dimulai</span>
            </div>
          ) : state.timeLeft ? (
            <div>
              <span className="text-[7px] font-black uppercase tracking-widest text-slate-400 block mb-1">
                Waktu Tersisa
              </span>
              <div className="grid grid-cols-4 gap-1 text-slate-800 dark:text-white">
                {[
                  { val: state.timeLeft.d, label: "HARI" },
                  { val: state.timeLeft.h, label: "JAM" },
                  { val: state.timeLeft.m, label: "MENIT" },
                  { val: state.timeLeft.s, label: "DETIK" },
                ].map((t, i) => (
                  <div
                    key={i}
                    className="bg-white dark:bg-slate-800 rounded p-1 text-center border border-slate-100 dark:border-slate-700 shadow-2xs"
                  >
                    <span className="font-code text-xs font-black block leading-none">
                      {t.val.toString().padStart(2, "0")}
                    </span>
                    <span className="text-[6px] font-black text-slate-400 leading-none">
                      {t.label}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <span className="text-[9px] font-bold text-slate-400 animate-pulse">
              Menyiapkan waktu...
            </span>
          )}
        </div>
      );
    }

    return (
      <div className="bg-slate-50 dark:bg-slate-800/40 rounded-xl p-3.5 border border-slate-100 dark:border-slate-700/60 my-auto shadow-inner">
        {state.isStarted ? (
          <div className="animate-pulse flex items-center justify-center gap-2 py-2">
            <span className="relative flex h-3 w-3">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500"></span>
            </span>
            <span className="text-emerald-600 dark:text-emerald-400 font-black uppercase tracking-wider text-xs">
              Ujian Sedang Berlangsung
            </span>
          </div>
        ) : state.timeLeft ? (
          <div>
            <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-slate-200/70 dark:border-slate-700/50">
              <div>
                <p className="text-[8px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                  Jadwal Pelaksanaan
                </p>
                <p className="text-xs lg:text-sm font-black text-slate-800 dark:text-slate-200 capitalize mt-0.5">
                  {formattedStartDate}
                </p>
              </div>
            </div>

            <div>
              <div className="flex items-center gap-1 text-slate-400 dark:text-slate-500 mb-1">
                <ClockIcon className="w-3 h-3" />
                <span className="text-[8px] font-black uppercase tracking-[0.15em]">
                  Waktu Tersisa
                </span>
              </div>
              <div className="grid grid-cols-4 gap-2 text-slate-800 dark:text-white">
                {[
                  { val: state.timeLeft.d, label: "HARI" },
                  { val: state.timeLeft.h, label: "JAM" },
                  { val: state.timeLeft.m, label: "MENIT" },
                  { val: state.timeLeft.s, label: "DETIK" },
                ].map((t, i) => (
                  <div
                    key={i}
                    className="flex flex-col items-center bg-white dark:bg-slate-800 rounded-lg p-1.5 border border-slate-100 dark:border-slate-700 shadow-2xs"
                  >
                    <span className="font-code text-base lg:text-lg font-black tabular-nums leading-tight">
                      {t.val.toString().padStart(2, "0")}
                    </span>
                    <span className="text-[7px] uppercase font-black text-slate-400">
                      {t.label}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="py-2 text-center text-xs font-bold text-slate-400 animate-pulse tracking-widest uppercase">
            Menyiapkan Waktu...
          </div>
        )}
      </div>
    );
  },
);
