export interface KioskViolationRuleItem {
  id: string;
  title: string;
  description: string;
}

export const KIOSK_VIOLATION_RULES: readonly KioskViolationRuleItem[] = [
  {
    id: "switch_app_or_tab",
    title: "Berpindah Tab atau Aplikasi Lain",
    description:
      "Membuka tab baru, beralih ke aplikasi lain, atau meninggalkan halaman ujian akan langsung tercatat oleh sistem.",
  },
  {
    id: "focus_loss_or_notification",
    title: "Kehilangan Fokus atau Membuka Notifikasi",
    description:
      "Mengklik jendela lain atau membuka notifikasi melebihi batas beberapa detik dianggap meninggalkan fokus ujian.",
  },
  {
    id: "exit_fullscreen",
    title: "Keluar dari Mode Layar Penuh",
    description:
      "Menutup atau keluar dari tampilan layar penuh (Fullscreen/Kiosk) selama ujian berlangsung memicu peringatan keamanan.",
  },
  {
    id: "split_screen_or_floating",
    title: "Layar Terbelah (Split-Screen) atau Jendela Mengambang",
    description:
      "Membagi layar atau mengecilkan ukuran jendela browser untuk membuka konten lain di samping halaman ujian.",
  },
  {
    id: "ai_extension_or_translate",
    title: "Ekstensi AI, Widget Asing, & Terjemahan Otomatis",
    description:
      "Menggunakan ekstensi browser AI, overlay mengambang asing, atau fitur terjemahan halaman otomatis akan diblokir dan dicatat.",
  },
];

export interface KioskConsequenceInfo {
  modeLabel: string;
  badgeText: string;
  summary: string;
  isStrictLock: boolean;
}

export const getKioskConsequenceInfo = (
  continueWithPermission?: boolean,
  detectBehavior = true,
): KioskConsequenceInfo => {
  if (detectBehavior && continueWithPermission) {
    return {
      modeLabel: "Mode Terkunci (Ketat)",
      badgeText: "Ujian Terkunci dan Tercatat di Log Pengawas",
      summary:
        "Jika pelanggaran berat terdeteksi, aktivitas tersebut dicatat pada laporan pengawasan guru dan lembar ujian otomatis dikunci hingga Anda mendapat izin lanjut dari guru/pengawas.",
      isStrictLock: true,
    };
  }

  return {
    modeLabel: "Mode Terpantau",
    badgeText: "Tercatat di Log Pengawas",
    summary:
      "Setiap pelanggaran langsung dicatat beserta waktu kejadiannya pada laporan pengawasan guru untuk ditinjau.",
    isStrictLock: false,
  };
};
