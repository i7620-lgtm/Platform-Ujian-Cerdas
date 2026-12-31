import React from "react";
import { LockClosedIcon } from "../../Icons";

interface UnlockScreenProps {
  unlockToken: string;
  setUnlockToken: (token: string) => void;
  unlockError: string;
  isUnlocking: boolean;
  handleUnlockSubmit: (e: React.FormEvent) => void;
  onFinish: () => void;
  isExamClosed?: boolean;
  requiresCode?: boolean;
  onCheckPermission?: () => void;
}

export const UnlockScreen: React.FC<UnlockScreenProps> = ({
  unlockToken,
  setUnlockToken,
  unlockError,
  isUnlocking,
  handleUnlockSubmit,
  onFinish,
  isExamClosed = false,
  requiresCode = true,
  onCheckPermission,
}) => {
  return (
    <main className="min-h-[100dvh] safe-pt safe-pb flex items-center justify-center bg-rose-50 dark:bg-rose-950 p-6 transition-colors duration-300">
      <div className="w-full max-w-sm text-center bg-white dark:bg-slate-900 p-8 rounded-3xl shadow-xl border border-rose-100 dark:border-rose-900 animate-fade-in">
        <div aria-hidden="true" className="w-16 h-16 bg-rose-100 dark:bg-rose-900/30 text-rose-500 dark:text-rose-400 rounded-full flex items-center justify-center mx-auto mb-4 ring-4 ring-rose-50/50 dark:ring-rose-900/20">
          <LockClosedIcon className="w-8 h-8" />
        </div>
        <h1 className="text-xl font-black text-slate-900 dark:text-white mb-2">
          Sesi Dihentikan Paksa
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mb-6 leading-relaxed">
          {!requiresCode ? (
            isExamClosed ? (
              <>
                Sesi Anda berstatus terkunci (dihentikan paksa) dan jadwal ujian telah berakhir atau ditutup.
                <br />
                Hubungi pengawas/guru untuk pengecekan status sesi maupun izin pembukaan.
              </>
            ) : (
              <>
                Sesi Anda dihentikan dan sedang menunggu izin pengawas tanpa kode.
                <br />
                Minta pengawas/guru menekan <strong>Izinkan Lanjut</strong>. Layar ini memeriksa otomatis setiap beberapa detik.
              </>
            )
          ) : isExamClosed ? (
            <>
              Sesi Anda berstatus terkunci (dihentikan paksa) dan jadwal ujian telah berakhir atau ditutup.
              <br />
              Masukkan <strong>Token Pengawas</strong> jika diberikan izin, atau hubungi guru/pengawas Anda.
            </>
          ) : (
            <>
              Sesi Anda dihentikan dan sedang menunggu token pengawas.
              <br />
              Masukkan <strong>Token Buka Kunci 4 angka</strong> dari pengawas/guru untuk melanjutkan.
            </>
          )}
        </p>

        {requiresCode ? (
          <form onSubmit={handleUnlockSubmit} className="mb-6 space-y-3">
            <label htmlFor="result-unlock-token" className="sr-only">
              Token Pengawas 4 Angka
            </label>
            <input
              id="result-unlock-token"
              type="text"
              inputMode="numeric"
              value={unlockToken}
              onChange={(e) => {
                const val = e.target.value.replace(/\D/g, "").slice(0, 4);
                setUnlockToken(val);
              }}
              aria-invalid={Boolean(unlockError)}
              aria-describedby={unlockError ? "result-unlock-error" : undefined}
              className="w-full text-center text-xl font-mono font-bold tracking-[0.5em] py-3 bg-slate-50 dark:bg-slate-950 border-2 border-slate-200 dark:border-slate-800 rounded-xl focus:border-rose-400 dark:focus:border-rose-500 focus:bg-white dark:focus:bg-slate-900 outline-none transition-all uppercase placeholder:tracking-normal placeholder:font-sans text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
              placeholder="4 ANGKA TOKEN"
              maxLength={4}
            />
            {unlockError && (
              <p id="result-unlock-error" role="alert" className="text-xs font-bold text-rose-500 animate-pulse">
                {unlockError}
              </p>
            )}
            <button
              type="submit"
              disabled={isUnlocking || unlockToken.length !== 4}
              className="w-full min-h-[44px] bg-rose-500 text-white font-bold py-3 rounded-xl hover:bg-rose-600 transition-all text-sm shadow-lg shadow-rose-200 dark:shadow-rose-900/30 disabled:opacity-70 disabled:cursor-not-allowed cursor-pointer"
            >
              {isUnlocking ? "Membuka Akses..." : "Buka Kunci"}
            </button>
          </form>
        ) : (
          <div className="mb-6 space-y-3">
            {unlockError && (
              <p id="result-unlock-error" role="alert" className="text-xs font-bold text-rose-500">
                {unlockError}
              </p>
            )}
            <button
              type="button"
              onClick={() => onCheckPermission?.()}
              disabled={isUnlocking}
              className="w-full min-h-[44px] bg-emerald-600 text-white font-bold py-3 rounded-xl hover:bg-emerald-700 transition-all text-sm shadow-lg shadow-emerald-200 dark:shadow-emerald-900/30 disabled:opacity-70 disabled:cursor-not-allowed cursor-pointer"
            >
              {isUnlocking ? "Memeriksa Izin..." : "Cek Izin & Lanjutkan"}
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={onFinish}
          className="min-h-[44px] px-3 text-xs font-bold text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 cursor-pointer"
        >
          Kembali ke Beranda
        </button>
      </div>
    </main>
  );
};
