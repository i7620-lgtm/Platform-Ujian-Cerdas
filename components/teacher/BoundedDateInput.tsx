import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  CalendarDaysIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  XMarkIcon,
} from "../Icons";
import {
  buildCalendarMonthGrid,
  canNavigateNextMonth,
  canNavigatePrevMonth,
  clampDateToRange,
  formatIndonesianDateShort,
  formatIndonesianMonthYear,
  formatIndonesianRangeCompact,
  parseDateParts,
} from "./sessionDateUtils";

const WEEKDAY_LABELS_ID = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];

interface BoundedDateInputProps {
  id?: string;
  value: string;
  minDate?: string;
  maxDate?: string;
  onChange: (nextDate: string) => void;
  disabled?: boolean;
  ariaLabel?: string;
}

export const BoundedDateInput: React.FC<BoundedDateInputProps> = ({
  id,
  value,
  minDate,
  maxDate,
  onChange,
  disabled = false,
  ariaLabel = "Tanggal Pelaksanaan",
}) => {
  const [isOpen, setIsOpen] = useState(false);

  const normalizedMin = minDate?.trim() || undefined;
  const normalizedMax =
    maxDate?.trim() && (!normalizedMin || maxDate.trim() >= normalizedMin)
      ? maxDate.trim()
      : normalizedMin;

  const activeDate = useMemo(
    () => clampDateToRange(value, normalizedMin, normalizedMax),
    [value, normalizedMin, normalizedMax],
  );

  const initialParts = useMemo(() => {
    const parsed =
      parseDateParts(activeDate) || parseDateParts(normalizedMin);
    if (parsed) return parsed;
    const now = new Date();
    return {
      year: now.getFullYear(),
      monthIndex: now.getMonth(),
      day: now.getDate(),
    };
  }, [activeDate, normalizedMin]);

  const [viewYear, setViewYear] = useState(initialParts.year);
  const [viewMonth, setViewMonth] = useState(initialParts.monthIndex);

  const openPicker = () => {
    if (disabled) return;
    setViewYear(initialParts.year);
    setViewMonth(initialParts.monthIndex);
    setIsOpen(true);
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setIsOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen]);

  const canPrev = useMemo(
    () => canNavigatePrevMonth(viewYear, viewMonth, normalizedMin),
    [viewYear, viewMonth, normalizedMin],
  );
  const canNext = useMemo(
    () => canNavigateNextMonth(viewYear, viewMonth, normalizedMax),
    [viewYear, viewMonth, normalizedMax],
  );

  const gridCells = useMemo(
    () =>
      buildCalendarMonthGrid(
        viewYear,
        viewMonth,
        normalizedMin,
        normalizedMax,
      ),
    [viewYear, viewMonth, normalizedMin, normalizedMax],
  );

  const rangeText = useMemo(
    () => formatIndonesianRangeCompact(normalizedMin, normalizedMax),
    [normalizedMin, normalizedMax],
  );

  const handlePrevMonth = () => {
    if (!canPrev) return;
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (!canNext) return;
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  return (
    <>
      <button
        id={id}
        type="button"
        disabled={disabled}
        onClick={openPicker}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        data-date-value={activeDate}
        className="w-full text-xs p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500 outline-none flex items-center justify-between gap-2 text-left hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <span className="font-medium truncate">
          {formatIndonesianDateShort(activeDate)}
        </span>
        <CalendarDaysIcon className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" />
      </button>

      {isOpen &&
        createPortal(
          <div
            data-math-ignore="true"
            data-app-portal="true"
            role="dialog"
            aria-modal="true"
            aria-label="Pilih Tanggal Pelaksanaan"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setIsOpen(false);
              }
            }}
            className="fixed inset-0 z-[190] flex items-center justify-center p-4 bg-slate-900/65 animate-fade-in font-sans"
          >
            <div className="bg-white dark:bg-slate-900 w-full max-w-sm rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
              {/* Dialog Header */}
              <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
                    Pilih Tanggal Pelaksanaan
                  </h4>
                  {rangeText && (
                    <p className="text-[11px] font-medium text-indigo-700 dark:text-indigo-300 mt-0.5">
                      Rentang diizinkan: {rangeText}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  aria-label="Tutup kalender"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700/70 transition-colors shrink-0"
                >
                  <XMarkIcon className="w-4 h-4" />
                </button>
              </div>

              {/* Calendar Body */}
              <div className="p-4 space-y-3">
                {/* Month Switcher */}
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={!canPrev}
                    onClick={handlePrevMonth}
                    aria-label="Bulan sebelumnya"
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                  >
                    <ChevronLeftIcon className="w-4 h-4" />
                  </button>
                  <span className="text-sm font-bold text-slate-800 dark:text-slate-100">
                    {formatIndonesianMonthYear(viewYear, viewMonth)}
                  </span>
                  <button
                    type="button"
                    disabled={!canNext}
                    onClick={handleNextMonth}
                    aria-label="Bulan berikutnya"
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                  >
                    <ChevronRightIcon className="w-4 h-4" />
                  </button>
                </div>

                {/* Weekday Headers */}
                <div className="grid grid-cols-7 gap-1 text-center">
                  {WEEKDAY_LABELS_ID.map((dayLabel) => (
                    <div
                      key={dayLabel}
                      className="text-[11px] font-bold text-slate-400 dark:text-slate-500 py-1"
                    >
                      {dayLabel}
                    </div>
                  ))}
                </div>

                {/* Day Grid */}
                <div className="grid grid-cols-7 gap-1">
                  {gridCells.map((cell) => {
                    const isSelected = cell.dateStr === activeDate;
                    let cellClasses = "";
                    if (cell.isDisabled) {
                      cellClasses = cell.inCurrentMonth
                        ? "text-slate-400/70 dark:text-slate-500/70 cursor-not-allowed border border-transparent"
                        : "text-slate-300/60 dark:text-slate-700 cursor-not-allowed border border-transparent";
                    } else if (isSelected) {
                      cellClasses =
                        "bg-indigo-600 text-white font-bold shadow-sm border border-indigo-600 cursor-pointer";
                    } else {
                      cellClasses =
                        "bg-indigo-50/75 dark:bg-indigo-900/30 text-slate-800 dark:text-slate-100 font-semibold border border-indigo-200/70 dark:border-indigo-700/50 hover:bg-indigo-100 dark:hover:bg-indigo-800/50 cursor-pointer";
                    }

                    return (
                      <button
                        key={cell.dateStr}
                        type="button"
                        data-date={cell.dateStr}
                        disabled={cell.isDisabled}
                        aria-label={formatIndonesianDateShort(cell.dateStr)}
                        aria-pressed={isSelected}
                        onClick={() => {
                          if (cell.isDisabled) return;
                          onChange(cell.dateStr);
                          setIsOpen(false);
                        }}
                        className={`h-9 w-full rounded-lg text-xs flex items-center justify-center transition-colors ${cellClasses}`}
                      >
                        {cell.day}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Footer */}
              <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 flex items-center justify-between gap-3">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Dipilih:{" "}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {formatIndonesianDateShort(activeDate)}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                >
                  Batal
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
};
