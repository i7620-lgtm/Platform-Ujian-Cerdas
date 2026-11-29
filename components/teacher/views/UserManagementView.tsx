import React, { useState } from "react";
import type { AccountType } from "../../../types";
import { UserIcon, StarIcon, PencilIcon } from "../../Icons";
import { useUserManagementView } from "../useUserManagementView";
import { StudentFeedbackView } from "./StudentFeedbackView";
import { MobileInfoModalButton } from "../../ui/MobileInfoModalButton";

export const UserManagementView: React.FC = () => {
  const [activeSubTab, setActiveSubTab] = useState<"USERS" | "FEEDBACKS">("USERS");

  const {
    users,
    isLoading,
    editingUser,
    newRole,
    newSchool,
    isPremium,
    setEditingUser,
    setNewRole,
    setNewSchool,
    setIsPremium,
    handleEditClick,
    handleSaveUser,
  } = useUserManagementView();

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Top Header & Sub-Tab Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div className="flex items-center justify-between gap-3 min-w-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 bg-slate-900 dark:bg-slate-800 rounded-xl text-white shadow-sm shrink-0">
              {activeSubTab === "USERS" ? (
                <UserIcon className="w-5 h-5 sm:w-6 sm:h-6" />
              ) : (
                <StarIcon className="w-5 h-5 sm:w-6 sm:h-6 fill-amber-400 text-amber-400" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-lg sm:text-2xl font-black text-slate-800 dark:text-white tracking-tight truncate">
                {activeSubTab === "USERS"
                  ? "Kelola Pengguna & Sekolah"
                  : "Penilaian & Saran Siswa"}
              </h2>
              <p className="hidden sm:block text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                {activeSubTab === "USERS"
                  ? "Manajemen hak akses, role guru, dan penempatan sekolah."
                  : "Rekapan ulasan rating bintang (1-5) dan kritik saran langsung dari siswa."}
              </p>
            </div>
          </div>

          <MobileInfoModalButton
            title={activeSubTab === "USERS" ? "Kelola Pengguna & Sekolah" : "Penilaian & Saran Siswa"}
            description={
              activeSubTab === "USERS"
                ? "Manajemen hak akses, peran guru atau admin sekolah, penempatan sekolah, serta status tipe akun pengguna."
                : "Rekapan ulasan rating bintang (1-5), kesan fitur, dan kritik saran langsung dari siswa setelah menyelesaikan ujian."
            }
          />
        </div>

        {/* Sub-Tab Buttons */}
        <div className="flex items-center bg-slate-100 dark:bg-slate-800/80 p-1 rounded-xl border border-slate-200/60 dark:border-slate-700/60 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setActiveSubTab("USERS")}
            className={`flex-1 sm:flex-initial min-h-[40px] flex items-center justify-center gap-2 px-3 sm:px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer tabular-nums ${
              activeSubTab === "USERS"
                ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm"
                : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
            }`}
          >
            <UserIcon className="w-4 h-4 shrink-0" />
            <span>Pengguna ({users.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab("FEEDBACKS")}
            className={`flex-1 sm:flex-initial min-h-[40px] flex items-center justify-center gap-2 px-3 sm:px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              activeSubTab === "FEEDBACKS"
                ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm"
                : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
            }`}
          >
            <StarIcon className="w-4 h-4 fill-amber-400 text-amber-400 shrink-0" />
            <span>Penilaian & Saran</span>
          </button>
        </div>
      </div>

      {activeSubTab === "FEEDBACKS" ? (
        <StudentFeedbackView />
      ) : (
        <>
          {/* Mobile Compact User Cards */}
          <div className="md:hidden bg-white dark:bg-slate-800 rounded-2xl border border-gray-100 dark:border-slate-700 shadow-sm divide-y divide-slate-100 dark:divide-slate-700 overflow-hidden">
            {isLoading ? (
              <div className="px-4 py-10 text-center text-slate-400 dark:text-slate-500 text-xs">
                Memuat data pengguna...
              </div>
            ) : users.length > 0 ? (
              users.map((user) => (
                <div key={user.id} className="p-4 flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1.5">
                    <div>
                      <div className="font-bold text-slate-800 dark:text-slate-200 text-sm truncate">
                        {user.fullName}
                      </div>
                      <div className="text-[11px] text-slate-400 dark:text-slate-500 truncate">
                        {user.email || "-"}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          user.accountType === "super_admin"
                            ? "bg-slate-800 text-white"
                            : user.accountType === "admin_sekolah"
                              ? "bg-indigo-100 text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-300"
                              : "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300"
                        }`}
                      >
                        {user.accountType.replace("_", " ")}
                      </span>
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                        {user.school}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        {user.stats?.questionsCount || 0}
                      </span>{" "}
                      soal ·{" "}
                      <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                        {user.stats?.uniqueStudents || 0}
                      </span>{" "}
                      siswa · {user.stats?.totalStudentTimeMins || 0} mnt
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleEditClick(user)}
                    aria-label={`Edit pengguna ${user.fullName}`}
                    title={`Edit ${user.fullName}`}
                    className="min-w-[40px] min-h-[40px] p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <PencilIcon className="w-4 h-4" />
                  </button>
                </div>
              ))
            ) : (
              <div className="px-4 py-10 text-center text-slate-400 dark:text-slate-500 text-xs">
                Tidak ada pengguna ditemukan.
              </div>
            )}
          </div>

          <div className="hidden md:block bg-white dark:bg-slate-800 rounded-2xl border border-gray-100 dark:border-slate-700 shadow-sm overflow-hidden overflow-x-auto custom-scrollbar">
            <table className="w-full text-left min-w-[1000px]">
              <thead className="bg-slate-50/50 dark:bg-slate-700/50">
                <tr>
                  <th className="px-6 py-4 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                    Nama / Email
                  </th>
                  <th className="px-6 py-4 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                    Aktivitas Guru
                  </th>
                  <th className="px-6 py-4 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                    Aktivitas Siswa
                  </th>
                  <th className="px-6 py-4 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                    Role & Sekolah
                  </th>
                  <th className="px-6 py-4 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest text-right">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50 dark:divide-slate-700">
                {isLoading ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-6 py-10 text-center text-slate-400 dark:text-slate-500"
                    >
                      Memuat data pengguna...
                    </td>
                  </tr>
                ) : users.length > 0 ? (
                  users.map((user) => (
                    <tr
                      key={user.id}
                      className="hover:bg-slate-50/30 dark:hover:bg-slate-700/30"
                    >
                      <td className="px-6 py-4">
                        <div className="font-bold text-slate-800 dark:text-slate-200 text-sm">
                          {user.fullName}
                        </div>
                        <div className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5">
                          {user.email || "-"}
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="text-xs text-slate-700 dark:text-slate-300">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {user.stats?.questionsCount || 0}
                          </span>{" "}
                          Soal dibuat
                        </div>
                        <div className="text-[10px] text-slate-500 mt-1">
                          Waktu akses:{" "}
                          {user.stats?.teacherAccessMins === "Tidak Tercatat"
                            ? user.stats.teacherAccessMins
                            : `~${user.stats?.teacherAccessMins} menit`}
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="text-xs text-slate-700 dark:text-slate-300">
                          <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                            {user.stats?.uniqueStudents || 0}
                          </span>{" "}
                          Siswa mengerjakan
                        </div>
                        <div className="text-[10px] text-slate-500 mt-1">
                          Total waktu:{" "}
                          <span className="font-medium text-slate-700 dark:text-slate-300">
                            {user.stats?.totalStudentTimeMins || 0}
                          </span>{" "}
                          menit
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex flex-col gap-1 items-start">
                          <span
                            className={`px-2 py-1 rounded text-[10px] font-bold uppercase ${
                              user.accountType === "super_admin"
                                ? "bg-slate-800 text-white"
                                : user.accountType === "admin_sekolah"
                                  ? "bg-indigo-100 text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-300"
                                  : "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300"
                            }`}
                          >
                            {user.accountType.replace("_", " ")}
                          </span>
                          <span className="text-[10px] font-medium text-slate-500">
                            {user.school}
                          </span>
                        </div>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <button
                          onClick={() => handleEditClick(user)}
                          className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-300 hover:underline"
                        >
                          Edit
                        </button>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-6 py-10 text-center text-slate-400 dark:text-slate-500"
                    >
                      Tidak ada pengguna ditemukan.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {editingUser && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-xl w-full max-w-md p-6 border border-white dark:border-slate-700">
            <h3 className="text-lg font-bold text-slate-800 dark:text-white mb-4">
              Edit Pengguna
            </h3>
            <div className="space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block mb-1">
                  Nama
                </label>
                <input
                  type="text"
                  value={editingUser.fullName}
                  disabled
                  className="w-full p-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-sm text-slate-400 dark:text-slate-500 cursor-not-allowed"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block mb-1">
                  Role
                </label>
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as AccountType)}
                  className="w-full p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-600 rounded-lg text-sm focus:ring-2 focus:ring-indigo-100 outline-none text-slate-800 dark:text-slate-200"
                >
                  <option value="guru">Guru</option>
                  <option value="admin_sekolah">Admin Sekolah</option>
                  <option value="super_admin">Super Admin</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block mb-1">
                  Sekolah
                </label>
                <input
                  type="text"
                  value={newSchool}
                  onChange={(e) => setNewSchool(e.target.value)}
                  className="w-full p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-600 rounded-lg text-sm focus:ring-2 focus:ring-indigo-100 outline-none text-slate-800 dark:text-slate-200"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block mb-2">
                  Tipe Akun (Akses Sertifikat & Fitur Premium)
                </label>
                <div className="flex items-center gap-4">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="premium_tier"
                      checked={isPremium === false}
                      onChange={() => setIsPremium(false)}
                      className="w-4 h-4 text-indigo-600 focus:ring-indigo-500 border-gray-300"
                    />
                    <span className="text-sm text-slate-700 dark:text-slate-300">
                      Freemium (Biasa)
                    </span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="premium_tier"
                      checked={isPremium === true}
                      onChange={() => setIsPremium(true)}
                      className="w-4 h-4 text-indigo-600 focus:ring-indigo-500 border-gray-300"
                    />
                    <span className="text-sm font-bold text-amber-600 dark:text-amber-400">
                      Premium
                    </span>
                  </label>
                </div>
              </div>
            </div>
            <div className="flex gap-3 mt-6 justify-end">
              <button
                onClick={() => setEditingUser(null)}
                className="px-4 py-2 text-sm font-bold text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg"
              >
                Batal
              </button>
              <button
                onClick={handleSaveUser}
                className="px-4 py-2 text-sm font-bold bg-indigo-600 text-white hover:bg-indigo-700 rounded-lg shadow-md shadow-indigo-100 dark:shadow-indigo-900/30"
              >
                Simpan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
