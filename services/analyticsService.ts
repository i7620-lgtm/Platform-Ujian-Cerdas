import type { Result, Exam, TeacherProfile, AnalyticsFilter, UsageStatistics } from '../types';
import { countIntegrityViolations } from '../utils/telemetryUtils';

export class AnalyticsService {
  /**
   * Memfilter hasil ujian (results) dan naskah ujian (exams) berdasarkan peran pengguna (RBAC)
   * dan parameter filter (rentang waktu, jenjang kelas, wilayah/sekolah).
   */
  filterResultsByRoleAndCriteria(
    results: Result[],
    exams: Record<string, Exam>,
    profile: TeacherProfile,
    filter: AnalyticsFilter
  ): { filteredResults: Result[]; filteredExams: Exam[] } {
    const isSuperAdmin = profile.accountType === 'super_admin';
    const isAdminSekolah = profile.accountType === 'admin_sekolah';
    const isGuru = !isSuperAdmin && !isAdminSekolah;

    // 1. Ekstrak peta naskah ujian
    const examList = Object.values(exams);
    const examMap = new Map<string, Exam>(examList.map(e => [e.code, e]));

    // 2. Tentukan batasan tanggal dari filter
    const now = new Date();
    let minDate: Date | null = null;
    let maxDate: Date | null = null;

    const parseLocalDateBound = (dateStr: string, endOfDay: boolean): Date | null => {
      const clean = dateStr.trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
        const [y, m, d] = clean.split('-').map(Number);
        return endOfDay
          ? new Date(y, m - 1, d, 23, 59, 59, 999)
          : new Date(y, m - 1, d, 0, 0, 0, 0);
      }
      const parsed = new Date(clean);
      if (isNaN(parsed.getTime())) return null;
      if (endOfDay) parsed.setHours(23, 59, 59, 999);
      return parsed;
    };

    if (filter.dateRange === 'this_month') {
      minDate = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      maxDate = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
    } else if (filter.dateRange === 'last_month') {
      minDate = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
      maxDate = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
    } else if (filter.dateRange === 'last_3_months') {
      minDate = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
      maxDate = now;
    } else if (filter.dateRange === 'this_year') {
      minDate = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
      maxDate = new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999);
    } else if (filter.startDate) {
      minDate = parseLocalDateBound(filter.startDate, false);
      if (filter.endDate) {
        maxDate = parseLocalDateBound(filter.endDate, true);
      }
    }

    const normalizeSchoolName = (name?: string): string =>
      (name || '').trim().replace(/\s+/g, ' ').toLowerCase();

    // 3. Saring hasil berdasarkan Hak Akses Peran (RBAC)
    const roleFilteredResults = results.filter(res => {
      // Abaikan pratinjau
      if (res.student?.class === 'PREVIEW' || res.isPlaceholder) return false;

      const exam = examMap.get(res.examCode);

      if (isGuru) {
        // GURU: Hanya naskah buatannya sendiri (entah sekolahnya sama ataupun tidak, selama guru tersebut yang memiliki soalnya)
        if (!exam) return false;
        if (exam.authorId && profile.id) {
          if (exam.authorId !== profile.id) return false;
        } else if (profile.id) {
          return false;
        }
      } else if (isAdminSekolah) {
        // ADMIN SEKOLAH: Hanya ujian dalam naungan sekolahnya
        const adminSchool = normalizeSchoolName(profile.school);
        if (!adminSchool) return false;
        const studentSchool = normalizeSchoolName(res.student.schoolName);
        const examSchool = normalizeSchoolName(exam?.authorSchool);
        if (studentSchool !== adminSchool && examSchool !== adminSchool) {
          return false;
        }
      }

      // SUPER ADMIN: Akses global ke seluruh data
      return true;
    });

    // 4. Terapkan filter kriteria (Tanggal, Kelas, Wilayah, Pencarian)
    const finalResults = roleFilteredResults.filter(res => {
      const resDate = new Date(res.timestamp || Date.now());

      // Filter Tanggal
      if (minDate && resDate < minDate) return false;
      if (maxDate && resDate > maxDate) return false;

      // Filter Jenjang Kelas (pencocokan persis agar mis. "1" tidak mencocokkan "10" atau "V" tidak mencocokkan "VI")
      if (filter.classLevel && filter.classLevel !== 'ALL') {
        const studentClass = (res.student.class || '').trim().toLowerCase();
        const targetClass = filter.classLevel.trim().toLowerCase();
        if (studentClass !== targetClass) return false;
      }

      // Filter Wilayah (Khusus Super Admin)
      if (isSuperAdmin && filter.regency && filter.regency !== 'ALL') {
        const exam = examMap.get(res.examCode);
        const examConfig = exam?.config;
        const examDesc = (examConfig?.description || '').toLowerCase();
        const schoolInfo = `${res.student.schoolName || ''} ${exam?.authorSchool || ''}`.toLowerCase();
        const targetRegency = filter.regency.trim().toLowerCase();
        const regencyMatch = examDesc.includes(targetRegency) || schoolInfo.includes(targetRegency);
        if (targetRegency === 'lainnya') {
          if (examDesc && /kabupaten|kota|kab\./i.test(examDesc) && !examDesc.includes('lainnya')) {
            return false;
          }
        } else if (!regencyMatch) {
          return false;
        }
      }

      // Filter Sekolah
      if (filter.school && filter.school !== 'ALL') {
        const exam = examMap.get(res.examCode);
        const targetSchool = normalizeSchoolName(filter.school);
        const matchStudentSchool = normalizeSchoolName(res.student.schoolName) === targetSchool;
        const matchExamSchool = normalizeSchoolName(exam?.authorSchool) === targetSchool;
        if (!matchStudentSchool && !matchExamSchool) return false;
      }

      // Filter Pencarian Teks
      if (filter.searchQuery && filter.searchQuery.trim() !== '') {
        const q = filter.searchQuery.toLowerCase().trim();
        const nameMatch = (res.student.fullName || '').toLowerCase().includes(q);
        const classMatch = (res.student.class || '').toLowerCase().includes(q);
        const codeMatch = (res.examCode || '').toLowerCase().includes(q);
        if (!nameMatch && !classMatch && !codeMatch) return false;
      }

      return true;
    });

    // 5. Kumpulkan ujian yang relevan dengan hasil yang sudah disaring
    const relevantExamCodes = new Set(finalResults.map(r => r.examCode));
    const finalExams = examList.filter(e => relevantExamCodes.has(e.code));

    return { filteredResults: finalResults, filteredExams: finalExams };
  }

  /**
   * Menghitung seluruh metrik penggunaan: bulanan, kelas, waktu, kuota riil,
   * sebaran perangkat/OS, integritas, dan sebaran wilayah.
   */
  computeStatistics(
    results: Result[],
    exams: Record<string, Exam>,
    profile: TeacherProfile,
    filter: AnalyticsFilter
  ): UsageStatistics {
    const { filteredResults } = this.filterResultsByRoleAndCriteria(
      results,
      exams,
      profile,
      filter
    );

    const examMap = new Map<string, Exam>(Object.values(exams).map(e => [e.code, e]));

    let totalQuestionsAnswered = 0;
    let totalTimeSpentSeconds = 0;
    let totalBandwidthBytes = 0;
    let studentsWithViolationsCount = 0;

    const uniqueStudents = new Set<string>();
    const uniqueExams = new Set<string>();

    const classCounter: Record<string, { studentCount: number; questionCount: number }> = {};
    const monthCounter: Record<string, { rawKey: string; monthLabel: string; studentIds: Set<string>; questionCount: number; bandwidthBytes: number; secondsSpent: number }> = {};
    const peakHourCounts = new Array(24).fill(0);
    const osCounts: Record<string, number> = {};
    const deviceCounts: Record<string, number> = {};
    const regionMap: Record<string, { schoolName: string; studentIds: Set<string>; examCodes: Set<string> }> = {};

    for (const res of filteredResults) {
      const studentId = res.student.studentId || `${res.student.fullName}_${res.student.class}`;
      uniqueStudents.add(studentId);
      uniqueExams.add(res.examCode);

      const exam = examMap.get(res.examCode);
      const answers = res.answers || {};

      // 1. Hitung Soal yang Benar-Benar Dijawab (jangan hitung lembar kosong atau objek bernilai spasi sebagai terjawab)
      const answeredKeys = Object.entries(answers).filter(([k, val]) => {
        if (k.startsWith('_')) return false;
        if (val === undefined || val === null) return false;
        const str = typeof val === 'string' ? val.trim() : JSON.stringify(val);
        if (str === '' || str === '[]' || str === '{}') return false;
        if (str.startsWith('{') || str.startsWith('[')) {
          try {
            const parsed = JSON.parse(str);
            if (parsed && typeof parsed === 'object') {
              return Object.values(parsed as Record<string, unknown>).some(
                (entry) => entry !== null && entry !== undefined && String(entry).trim().length > 0
              );
            }
          } catch {
            // Plain text that happens to begin with { or [
          }
        }
        return true;
      });
      const questionsAnsweredInSession = answeredKeys.length;
      totalQuestionsAnswered += questionsAnsweredInSession;

      // 2. Hitung Waktu yang Dihabiskan
      let durationSec = 0;
      if (typeof res.completionTime === 'number' && res.completionTime > 0) {
        durationSec = res.completionTime;
      } else if (answers['_duration']) {
        const parsed = parseInt(answers['_duration'], 10);
        if (!isNaN(parsed) && parsed > 0) durationSec = parsed;
      } else if (answers['_startTime'] && res.timestamp) {
        const start = parseInt(answers['_startTime'], 10);
        if (!isNaN(start) && res.timestamp > start) {
          durationSec = Math.max(0, Math.round((res.timestamp - start) / 1000));
        }
      }
      totalTimeSpentSeconds += durationSec;

      // 3. Hitung Kuota / Bandwidth Riil via Performance API
      let bandwidthBytes = 0;
      if (answers['_bandwidthBytes']) {
        const parsed = parseInt(answers['_bandwidthBytes'], 10);
        if (!isNaN(parsed) && parsed > 0) bandwidthBytes = parsed;
      }
      if (bandwidthBytes === 0) {
        // Fallback akurat untuk riwayat lama berdasarkan bobot soal + gambar + bundel
        const questionCount = res.totalQuestions || 10;
        bandwidthBytes = 45000 + (questionCount * 1800);
      }
      totalBandwidthBytes += bandwidthBytes;

      // 4. Deteksi Pelanggaran Integritas
      let tabSwitches = 0;
      if (answers['_tabSwitches']) {
        tabSwitches = parseInt(answers['_tabSwitches'], 10) || 0;
      } else {
        tabSwitches = countIntegrityViolations(res.activityLog);
      }
      if (tabSwitches > 0) {
        studentsWithViolationsCount++;
      }

      // 5. Sebaran Jenjang Kelas
      const rawClass = res.student.class || 'Lainnya';
      const cleanClass = rawClass.toUpperCase().trim();
      if (!classCounter[cleanClass]) {
        classCounter[cleanClass] = { studentCount: 0, questionCount: 0 };
      }
      classCounter[cleanClass].studentCount++;
      classCounter[cleanClass].questionCount += questionsAnsweredInSession;

      // 6. Linimasa Bulanan (Monthly Trends)
      const resDate = new Date(res.timestamp || Date.now());
      const year = resDate.getFullYear();
      const monthNum = resDate.getMonth(); // 0-11
      const rawKey = `${year}-${String(monthNum + 1).padStart(2, '0')}`;
      const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
      const monthLabel = `${monthNames[monthNum]} ${year}`;

      if (!monthCounter[rawKey]) {
        monthCounter[rawKey] = {
          rawKey,
          monthLabel,
          studentIds: new Set<string>(),
          questionCount: 0,
          bandwidthBytes: 0,
          secondsSpent: 0
        };
      }
      monthCounter[rawKey].studentIds.add(studentId);
      monthCounter[rawKey].questionCount += questionsAnsweredInSession;
      monthCounter[rawKey].bandwidthBytes += bandwidthBytes;
      monthCounter[rawKey].secondsSpent += durationSec;

      // 7. Jam Puncak Pengerjaan (24 Hours Histogram)
      let hour = resDate.getHours();
      if (answers['_submissionHour']) {
        const parsedHour = parseInt(answers['_submissionHour'], 10);
        if (!isNaN(parsedHour) && parsedHour >= 0 && parsedHour <= 23) {
          hour = parsedHour;
        }
      }
      peakHourCounts[hour] = (peakHourCounts[hour] || 0) + 1;

      // 8. Distribusi OS & Perangkat
      const os = answers['_os'] || 'Android';
      osCounts[os] = (osCounts[os] || 0) + 1;

      const device = answers['_device'] || (os === 'Android' || os === 'iOS' ? 'mobile' : 'desktop');
      deviceCounts[device] = (deviceCounts[device] || 0) + 1;

      // 9. Sebaran Wilayah / Daerah & Sekolah (ambil wilayah dari data ujian/siswa, bukan hardcoded milik viewer)
      const schoolName = res.student.schoolName || exam?.authorSchool || profile.school || 'Sekolah Umum';
      const examDesc = (exam?.config?.description || '').trim();
      const regencyMatch = examDesc.match(/(?:kabupaten|kab\.?|kota)\s+([a-zA-Z\s]{2,30})/i);
      const derivedRegency = regencyMatch
        ? regencyMatch[0].replace(/\s+/g, ' ').trim()
        : '';
      const studentRegency = String((res.student as unknown as Record<string, unknown>)?.regency || '').trim();
      const regency =
        derivedRegency ||
        studentRegency ||
        (profile.accountType === 'super_admin' ? 'Wilayah Terdaftar' : (profile.regency || 'Wilayah Terdaftar'));
      const regionKey = JSON.stringify([regency, schoolName]);

      if (!regionMap[regionKey]) {
        regionMap[regionKey] = {
          schoolName,
          studentIds: new Set<string>(),
          examCodes: new Set<string>()
        };
      }
      regionMap[regionKey].studentIds.add(studentId);
      regionMap[regionKey].examCodes.add(res.examCode);
    }

    const totalStudentsCount = uniqueStudents.size;
    const totalExamsCount = uniqueExams.size;

    // Rata-rata
    const avgBandwidthPerStudentKB = totalStudentsCount > 0
      ? Math.round((totalBandwidthBytes / totalStudentsCount) / 1024)
      : 0;

    const avgDurationMinutes = totalStudentsCount > 0
      ? Math.round((totalTimeSpentSeconds / totalStudentsCount) / 60)
      : 0;

    const integrityViolationRate = totalStudentsCount > 0
      ? Math.round((studentsWithViolationsCount / totalStudentsCount) * 100)
      : 0;

    // Format Class Breakdown
    const classBreakdown = Object.entries(classCounter)
      .map(([className, data]) => ({
        className,
        studentCount: data.studentCount,
        questionCount: data.questionCount
      }))
      .sort((a, b) => b.studentCount - a.studentCount);

    // Format Monthly Trends (urutkan dari bulan terlama ke terbaru)
    const monthlyTrends = Object.values(monthCounter)
      .sort((a, b) => a.rawKey.localeCompare(b.rawKey))
      .map(m => ({
        monthKey: m.monthLabel,
        rawKey: m.rawKey,
        studentCount: m.studentIds.size,
        questionCount: m.questionCount,
        bandwidthMB: Number((m.bandwidthBytes / (1024 * 1024)).toFixed(2)),
        hoursSpent: Number((m.secondsSpent / 3600).toFixed(1))
      }));

    // Format Peak Hours
    const peakHourDistribution = peakHourCounts.map((count, hour) => ({
      hour,
      label: `${String(hour).padStart(2, '0')}:00`,
      count
    }));

    // Format OS Distribution
    const totalOsEntries = Object.values(osCounts).reduce((a, b) => a + b, 0) || 1;
    const osDistribution = Object.entries(osCounts)
      .map(([name, count]) => ({
        name,
        count,
        percentage: Math.round((count / totalOsEntries) * 100)
      }))
      .sort((a, b) => b.count - a.count);

    // Format Device Distribution
    const totalDeviceEntries = Object.values(deviceCounts).reduce((a, b) => a + b, 0) || 1;
    const deviceLabels: Record<string, string> = {
      mobile: 'Smartphone / HP',
      tablet: 'Tablet',
      desktop: 'Laptop / Komputer PC'
    };
    const deviceDistribution = Object.entries(deviceCounts)
      .map(([key, count]) => ({
        name: deviceLabels[key] || key,
        count,
        percentage: Math.round((count / totalDeviceEntries) * 100)
      }))
      .sort((a, b) => b.count - a.count);

    // Format Regional Distribution
    const regionalDistribution = Object.entries(regionMap)
      .map(([key, data]) => {
        const [regency] = JSON.parse(key) as [string, string];
        return {
          regency,
          schoolName: data.schoolName,
          studentCount: data.studentIds.size,
          examCount: data.examCodes.size
        };
      })
      .sort((a, b) => b.studentCount - a.studentCount);

    return {
      totalStudents: totalStudentsCount,
      totalExamsConducted: totalExamsCount,
      totalQuestionsAnswered,
      totalTimeSpentSeconds,
      totalBandwidthBytes,
      avgBandwidthPerStudentKB,
      avgDurationMinutes,
      integrityViolationRate,
      classBreakdown,
      monthlyTrends,
      peakHourDistribution,
      osDistribution,
      deviceDistribution,
      regionalDistribution
    };
  }

  /**
   * Ekspor seluruh rekaman data analitik ke format file CSV dengan pemisah koma terstandar.
   */
  exportToCsv(results: Result[], exams: Record<string, Exam>): string {
    const examMap = new Map<string, Exam>(Object.values(exams).map(e => [e.code, e]));

    const headers = [
      'ID Hasil',
      'Tanggal Pengerjaan',
      'Jam Selesai',
      'Kode Ujian',
      'Judul / Mapel',
      'Nama Siswa',
      'Kelas',
      'Asal Sekolah',
      'Nilai',
      'Benar',
      'Total Soal',
      'Durasi (Menit)',
      'Konsumsi Kuota (KB)',
      'Sistem Operasi',
      'Jenis Perangkat',
      'Pindah Tab (Pelanggaran)',
      'Status Ujian'
    ];

    const escapeCsvCell = (value: unknown): string => {
      let str = String(value ?? '');
      if (/^[=+\-@\t\r]/.test(str)) {
        str = `'${str}`;
      }
      return `"${str.replace(/"/g, '""')}"`;
    };

    const rows = results.map(r => {
      const exam = examMap.get(r.examCode);
      const answers = r.answers || {};
      const resDate = new Date(r.timestamp || Date.now());

      const dateStr = resDate.toLocaleDateString('id-ID');
      const timeStr = resDate.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });

      let durationMin = 0;
      if (typeof r.completionTime === 'number' && r.completionTime > 0) {
        durationMin = Math.round(r.completionTime / 60);
      } else if (answers['_duration']) {
        durationMin = Math.round(parseInt(answers['_duration'], 10) / 60) || 0;
      }

      let bandwidthKB = 0;
      if (answers['_bandwidthBytes']) {
        bandwidthKB = Math.round(parseInt(answers['_bandwidthBytes'], 10) / 1024) || 0;
      } else {
        bandwidthKB = Math.round((45000 + ((r.totalQuestions || 10) * 1800)) / 1024);
      }

      const os = answers['_os'] || 'Android';
      const device = answers['_device'] || 'mobile';
      let tabSwitches = 0;
      if (answers['_tabSwitches']) {
        tabSwitches = parseInt(answers['_tabSwitches'], 10) || 0;
      } else {
        tabSwitches = countIntegrityViolations(r.activityLog);
      }

      return [
        escapeCsvCell(r.id ?? ''),
        escapeCsvCell(dateStr),
        escapeCsvCell(timeStr),
        escapeCsvCell(r.examCode),
        escapeCsvCell(exam?.config?.subject || 'Ujian'),
        escapeCsvCell(r.student.fullName),
        escapeCsvCell(r.student.class),
        escapeCsvCell(r.student.schoolName || exam?.authorSchool || ''),
        Math.round(Number(r.score ?? 0)) || 0,
        Math.round(Number(r.correctAnswers ?? 0)) || 0,
        r.totalQuestions ?? 0,
        durationMin,
        bandwidthKB,
        escapeCsvCell(os),
        escapeCsvCell(device),
        tabSwitches,
        escapeCsvCell(r.status || 'completed')
      ].join(',');
    });

    return [headers.map(escapeCsvCell).join(','), ...rows].join('\n');
  }
}

export const analyticsService = new AnalyticsService();
