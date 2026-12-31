-- ====================================================================
-- PostgreSQL Migration & Zero-Trust Grading RPC: calculate_and_submit_exam
-- Mendukung:
-- 1. Penambahan kolom device_id untuk Single-Device Lock ujian ketat
-- 2. Evaluasi Server-Side Otoritatif ("Zero-Trust to Client") untuk semua
--    tipe soal (PG, PG Kompleks, Benar/Salah, Menjodohkan, Isian, Esai)
--    termasuk pembobotan kustom (useCustomWeights), koreksi manual, & Mode Olimpiade
-- 3. Penyelarasan skema aktual tabel results:
--    id (BIGINT), location (TEXT), device_info (JSONB), activity_log (TEXT[]), device_id (TEXT)
-- 4. Proteksi status completed/force_closed terhadap timpaan in_progress & merge _grade_*
-- 5. Proteksi Privilege Escalation pada tabel profiles (role & is_premium)
-- ====================================================================

-- 1. Migrasi idempoten kolom device_id & unlock_token pada tabel results
ALTER TABLE public.results ADD COLUMN IF NOT EXISTS device_id TEXT;
ALTER TABLE public.results ADD COLUMN IF NOT EXISTS unlock_token TEXT;

-- ====================================================================
-- Helper 1: Ekstrak atribut src gambar jika jawaban berupa tag <img>
-- ====================================================================
CREATE OR REPLACE FUNCTION public._uc_extract_img_src(raw_text TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $uc_func$
DECLARE
    v_match TEXT[];
BEGIN
    IF raw_text IS NULL OR POSITION('<img' IN LOWER(raw_text)) = 0 THEN
        RETURN NULL;
    END IF;
    v_match := REGEXP_MATCH(raw_text, 'src\s*=\s*["'']([^"'']+)["'']', 'i');
    IF v_match IS NOT NULL AND array_length(v_match, 1) >= 1 THEN
        RETURN TRIM(v_match[1]);
    END IF;
    RETURN NULL;
END;
$uc_func$;

-- ====================================================================
-- Helper 2: Normalisasi teks HTML / whitespace / LaTeX sederhana
-- ====================================================================
CREATE OR REPLACE FUNCTION public._uc_clean_text(raw_text TEXT, q_type TEXT DEFAULT '')
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $uc_func$
DECLARE
    v_s TEXT;
BEGIN
    v_s := TRIM(COALESCE(raw_text, ''));
    IF v_s = '' THEN
        RETURN '';
    END IF;

    v_s := REGEXP_REPLACE(v_s, '(&nbsp;|\u00A0)', ' ', 'gi');
    v_s := REGEXP_REPLACE(v_s, '\s+', ' ', 'g');

    IF q_type = 'FILL_IN_THE_BLANK' THEN
        v_s := REGEXP_REPLACE(v_s, '<[^>]*>', '', 'g');
        v_s := LOWER(TRIM(REGEXP_REPLACE(v_s, '\s+', ' ', 'g')));
        RETURN v_s;
    END IF;

    -- Hapus wrapper <p>...</p> tunggal jika ada
    v_s := REGEXP_REPLACE(v_s, '^<p>(.*)</p>$', '\1', 'i');
    v_s := REGEXP_REPLACE(v_s, '>\s+<', '><', 'g');
    RETURN TRIM(v_s);
END;
$uc_func$;

-- ====================================================================
-- Helper 3: Pencocokan jawaban setara isAnswerMatch() di examUtils.ts
-- ====================================================================
CREATE OR REPLACE FUNCTION public._uc_answer_match(
    ans TEXT,
    opt TEXT,
    q_type TEXT,
    opts JSONB DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
AS $uc_func$
DECLARE
    v_norm_ans TEXT;
    v_norm_opt TEXT;
    v_strip_ans TEXT;
    v_strip_opt TEXT;
    v_math_ans TEXT;
    v_math_opt TEXT;
    v_img_ans TEXT;
    v_img_opt TEXT;
    v_plain_ans TEXT;
    v_plain_opt TEXT;
    v_plain_item TEXT;
    v_ans_idx INT := -1;
    v_opt_idx INT := -1;
    v_scan_idx INT;
    v_opt_len INT;
    v_direct_idx INT;
BEGIN
    IF ans IS NULL OR opt IS NULL OR TRIM(ans) = '' OR TRIM(opt) = '' THEN
        RETURN FALSE;
    END IF;

    IF ans = opt THEN
        RETURN TRUE;
    END IF;

    v_norm_ans := public._uc_clean_text(ans, q_type);
    v_norm_opt := public._uc_clean_text(opt, q_type);

    IF v_norm_ans = v_norm_opt AND LENGTH(v_norm_ans) > 0 THEN
        RETURN TRUE;
    END IF;

    -- Hapus prefix opsi "A. ", "B) ", "1. ", dsb. tanpa memotong angka desimal (mis. 1.5, 12.25)
    v_strip_ans := TRIM(REGEXP_REPLACE(v_norm_ans, '^[A-Ea-e1-5](\.\s+|\)\s*)', ''));
    v_strip_opt := TRIM(REGEXP_REPLACE(v_norm_opt, '^[A-Ea-e1-5](\.\s+|\)\s*)', ''));
    IF v_strip_ans = v_strip_opt AND LENGTH(v_strip_ans) > 0 THEN
        RETURN TRUE;
    END IF;

    -- Normalisasi matematika & plain-text tanpa tag HTML
    v_math_ans := LOWER(TRIM(REGEXP_REPLACE(REGEXP_REPLACE(REGEXP_REPLACE(v_strip_ans, '^\$|\$$', '', 'g'), '<[^>]*>', '', 'g'), '\s+', '', 'g')));
    v_math_opt := LOWER(TRIM(REGEXP_REPLACE(REGEXP_REPLACE(REGEXP_REPLACE(v_strip_opt, '^\$|\$$', '', 'g'), '<[^>]*>', '', 'g'), '\s+', '', 'g')));
    IF v_math_ans = v_math_opt AND LENGTH(v_math_ans) > 0 THEN
        RETURN TRUE;
    END IF;

    -- Pencocokan khusus gambar
    v_img_ans := public._uc_extract_img_src(v_norm_ans);
    v_img_opt := public._uc_extract_img_src(v_norm_opt);
    IF v_img_ans IS NOT NULL AND v_img_opt IS NOT NULL AND v_img_ans = v_img_opt THEN
        RETURN TRUE;
    END IF;

    -- Pemetaan huruf opsi (A-E) atau indeks (0-4) ke isi opsi sebenarnya,
    -- dengan prioritas pencocokan langsung ke teks opsi (cegah "2" pada opsi ["1","2","3","4"] dianggap indeks 2)
    IF opts IS NOT NULL AND jsonb_typeof(opts) = 'array' AND jsonb_array_length(opts) > 0 THEN
        v_opt_len := jsonb_array_length(opts);
        v_plain_ans := TRIM(REGEXP_REPLACE(REGEXP_REPLACE(ans, '<[^>]*>', '', 'g'), '(&nbsp;|\u00A0)', ' ', 'gi'));
        v_plain_opt := TRIM(REGEXP_REPLACE(REGEXP_REPLACE(opt, '<[^>]*>', '', 'g'), '(&nbsp;|\u00A0)', ' ', 'gi'));

        IF v_plain_ans ~ '^[0-4]$' OR v_plain_ans ~ '^[A-Ea-e][\.\)]?$' THEN
            v_direct_idx := -1;
            FOR v_scan_idx IN 0 .. (v_opt_len - 1) LOOP
                v_plain_item := TRIM(REGEXP_REPLACE(REGEXP_REPLACE(COALESCE(opts->>v_scan_idx, ''), '<[^>]*>', '', 'g'), '(&nbsp;|\u00A0)', ' ', 'gi'));
                IF LOWER(v_plain_item) = LOWER(v_plain_ans) THEN
                    v_direct_idx := v_scan_idx;
                    EXIT;
                END IF;
            END LOOP;

            IF v_direct_idx >= 0 THEN
                v_ans_idx := v_direct_idx;
            ELSIF v_plain_ans ~ '^[A-Ea-e][\.\)]?$' THEN
                v_ans_idx := ASCII(UPPER(LEFT(v_plain_ans, 1))) - 65;
            ELSIF v_plain_ans ~ '^[0-4]$' THEN
                v_ans_idx := v_plain_ans::INT;
            END IF;

            IF v_ans_idx < 0 OR v_ans_idx >= v_opt_len THEN
                v_ans_idx := -1;
            END IF;
        END IF;

        IF v_plain_opt ~ '^[0-4]$' OR v_plain_opt ~ '^[A-Ea-e][\.\)]?$' THEN
            v_direct_idx := -1;
            FOR v_scan_idx IN 0 .. (v_opt_len - 1) LOOP
                v_plain_item := TRIM(REGEXP_REPLACE(REGEXP_REPLACE(COALESCE(opts->>v_scan_idx, ''), '<[^>]*>', '', 'g'), '(&nbsp;|\u00A0)', ' ', 'gi'));
                IF LOWER(v_plain_item) = LOWER(v_plain_opt) THEN
                    v_direct_idx := v_scan_idx;
                    EXIT;
                END IF;
            END LOOP;

            IF v_direct_idx >= 0 THEN
                v_opt_idx := v_direct_idx;
            ELSIF v_plain_opt ~ '^[A-Ea-e][\.\)]?$' THEN
                v_opt_idx := ASCII(UPPER(LEFT(v_plain_opt, 1))) - 65;
            ELSIF v_plain_opt ~ '^[0-4]$' THEN
                v_opt_idx := v_plain_opt::INT;
            END IF;

            IF v_opt_idx < 0 OR v_opt_idx >= v_opt_len THEN
                v_opt_idx := -1;
            END IF;
        END IF;

        IF v_ans_idx >= 0 AND v_opt_idx >= 0 THEN
            RETURN v_ans_idx = v_opt_idx;
        END IF;

        IF v_ans_idx >= 0 THEN
            IF public._uc_answer_match(opts->>v_ans_idx, opt, q_type, NULL) THEN
                RETURN TRUE;
            END IF;
        END IF;

        IF v_opt_idx >= 0 THEN
            IF public._uc_answer_match(ans, opts->>v_opt_idx, q_type, NULL) THEN
                RETURN TRUE;
            END IF;
        END IF;
    END IF;

    RETURN FALSE;
END;
$uc_func$;

-- ====================================================================
-- Helper 4: Parse daftar jawaban COMPLEX_MULTIPLE_CHOICE (JSON array, |||, atau koma)
-- ====================================================================
CREATE OR REPLACE FUNCTION public._uc_parse_list(raw_text TEXT, opts JSONB DEFAULT NULL)
RETURNS TEXT[]
LANGUAGE plpgsql
IMMUTABLE
AS $uc_func$
DECLARE
    v_trimmed TEXT;
    v_arr JSONB;
    v_item TEXT;
    v_items TEXT[] := ARRAY[]::TEXT[];
    v_res TEXT[] := ARRAY[]::TEXT[];
    v_idx INT;
    v_scan_idx INT;
    v_plain_token TEXT;
    v_plain_opt TEXT;
    v_direct_match BOOLEAN;
BEGIN
    v_trimmed := TRIM(COALESCE(raw_text, ''));
    IF v_trimmed = '' THEN
        RETURN v_res;
    END IF;

    IF v_trimmed ~ '^\[' THEN
        BEGIN
            v_arr := v_trimmed::JSONB;
            IF jsonb_typeof(v_arr) = 'array' THEN
                FOR v_item IN SELECT jsonb_array_elements_text(v_arr)
                LOOP
                    v_items := array_append(v_items, TRIM(COALESCE(v_item, '')));
                END LOOP;
            END IF;
        EXCEPTION WHEN OTHERS THEN
            v_items := ARRAY[]::TEXT[];
        END;
    END IF;

    IF array_length(v_items, 1) IS NULL THEN
        IF POSITION('|||' IN v_trimmed) > 0 THEN
            v_items := string_to_array(v_trimmed, '|||');
        ELSE
            v_items := regexp_split_to_array(v_trimmed, '[,;]+');
        END IF;
    END IF;

    FOREACH v_item IN ARRAY v_items
    LOOP
        v_item := TRIM(COALESCE(v_item, ''));
        IF v_item = '' THEN
            CONTINUE;
        END IF;

        IF opts IS NOT NULL AND jsonb_typeof(opts) = 'array' AND jsonb_array_length(opts) > 0 THEN
            v_plain_token := TRIM(REGEXP_REPLACE(REGEXP_REPLACE(v_item, '<[^>]*>', '', 'g'), '(&nbsp;|\u00A0)', ' ', 'gi'));
            v_direct_match := FALSE;
            FOR v_scan_idx IN 0 .. (jsonb_array_length(opts) - 1) LOOP
                v_plain_opt := TRIM(REGEXP_REPLACE(REGEXP_REPLACE(COALESCE(opts->>v_scan_idx, ''), '<[^>]*>', '', 'g'), '(&nbsp;|\u00A0)', ' ', 'gi'));
                IF (opts->>v_scan_idx) = v_item OR LOWER(REGEXP_REPLACE(v_plain_opt, '\s+', ' ', 'g')) = LOWER(REGEXP_REPLACE(v_plain_token, '\s+', ' ', 'g')) THEN
                    v_direct_match := TRUE;
                    EXIT;
                END IF;
            END LOOP;

            IF NOT v_direct_match THEN
                IF v_plain_token ~ '^[A-Ea-e][\.\)]?$' THEN
                    v_idx := ASCII(UPPER(LEFT(v_plain_token, 1))) - 65;
                    IF v_idx >= 0 AND v_idx < jsonb_array_length(opts) THEN
                        v_item := opts->>v_idx;
                    END IF;
                ELSIF v_plain_token ~ '^[0-4]$' THEN
                    v_idx := v_plain_token::INT;
                    IF v_idx >= 0 AND v_idx < jsonb_array_length(opts) THEN
                        v_item := opts->>v_idx;
                    END IF;
                END IF;
            END IF;
        END IF;

        v_res := array_append(v_res, v_item);
    END LOOP;

    RETURN v_res;
END;
$uc_func$;

-- Hapus overload lama p_result_id UUID jika sebelumnya pernah terpasang
DROP FUNCTION IF EXISTS public.calculate_and_submit_exam(
    TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, JSONB, TEXT, JSONB, UUID
);
DROP FUNCTION IF EXISTS public.calculate_and_submit_exam(
    TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, JSONB, JSONB, JSONB, UUID
);

-- ====================================================================
-- Helper 4b: Parsing Boolean & Numerik Aman (bebas error casting)
-- ====================================================================
CREATE OR REPLACE FUNCTION public._uc_parse_bool(raw_val TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $uc_func$
DECLARE
    v_norm TEXT := LOWER(TRIM(COALESCE(raw_val, '')));
BEGIN
    IF v_norm IN ('true', 't', '1', 'yes', 'y', 'benar', 'b', 'ya') THEN
        RETURN TRUE;
    ELSIF v_norm IN ('false', 'f', '0', 'no', 'n', 'salah', 's', 'tidak') THEN
        RETURN FALSE;
    END IF;
    RETURN NULL;
END;
$uc_func$;

CREATE OR REPLACE FUNCTION public._uc_safe_numeric(
    raw_val TEXT,
    fallback_val NUMERIC DEFAULT 0
)
RETURNS NUMERIC
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $uc_func$
DECLARE
    v_norm TEXT := TRIM(COALESCE(raw_val, ''));
BEGIN
    IF v_norm = '' THEN
        RETURN fallback_val;
    END IF;
    RETURN v_norm::NUMERIC;
EXCEPTION WHEN OTHERS THEN
    RETURN fallback_val;
END;
$uc_func$;

CREATE OR REPLACE FUNCTION public._uc_safe_int(
    raw_val TEXT,
    fallback_val INT DEFAULT 0
)
RETURNS INT
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $uc_func$
DECLARE
    v_norm TEXT := TRIM(COALESCE(raw_val, ''));
BEGIN
    IF v_norm = '' THEN
        RETURN fallback_val;
    END IF;
    RETURN ROUND(v_norm::NUMERIC)::INT;
EXCEPTION WHEN OTHERS THEN
    RETURN fallback_val;
END;
$uc_func$;

-- ====================================================================
-- Helper 5: Evaluasi Skor Ujian Terpadu (mendukung bobot kustom, Olimpiade, & _grade_*)
-- ====================================================================
CREATE OR REPLACE FUNCTION public._uc_compute_exam_score(
    p_questions JSONB,
    p_config JSONB,
    p_answers JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $uc_func$
DECLARE
    v_question JSONB;
    v_q_id TEXT;
    v_q_type TEXT;
    v_weight NUMERIC;
    v_use_custom_weights BOOLEAN;
    v_correct_ans_text TEXT;
    v_student_ans TEXT;
    v_manual_grade TEXT;
    v_options JSONB;
    v_opt_weights JSONB;
    v_tf_rows JSONB;
    v_match_pairs JSONB;

    v_is_olympiad BOOLEAN := FALSE;
    v_use_bank_soal BOOLEAN := FALSE;
    v_q_order_raw TEXT;
    v_q_order_json JSONB;
    v_selected_ids TEXT[] := ARRAY[]::TEXT[];
    v_has_q_order BOOLEAN := FALSE;
    v_correct_mult NUMERIC := 4;
    v_wrong_mult NUMERIC := -1;
    v_empty_mult NUMERIC := 0;

    v_correct_count NUMERIC := 0;
    v_wrong_count NUMERIC := 0;
    v_unanswered_count INT := 0;
    v_total_questions INT := 0;
    v_rounded_unanswered INT := 0;
    v_attempted INT := 0;
    v_rounded_correct INT := 0;
    v_rounded_wrong INT := 0;
    v_max_score NUMERIC := 0;
    v_min_score NUMERIC := 0;
    v_total_score NUMERIC := 0;
    v_final_score NUMERIC := 0;

    v_is_correct BOOLEAN;
    v_is_empty BOOLEAN;
    v_q_max NUMERIC;
    v_q_score NUMERIC;
    v_idx INT;
    v_arr_len INT;
    v_ans_obj JSONB;
    v_student_list TEXT[];
    v_correct_list TEXT[];
    v_all_matched BOOLEAN;
    v_all_keys_matched BOOLEAN;
    v_row JSONB;
    v_pair JSONB;
    v_ans_val TEXT;
    v_row_ans BOOLEAN;
    v_item_s TEXT;
    v_item_c TEXT;
    v_found BOOLEAN;
    v_w NUMERIC;
    v_answers JSONB := COALESCE(p_answers, '{}'::jsonb);
BEGIN
    IF p_config IS NOT NULL THEN
        v_is_olympiad := COALESCE(public._uc_parse_bool(p_config->>'isOlympiadMode'), FALSE);
        v_use_bank_soal := COALESCE(public._uc_parse_bool(p_config->>'useBankSoal'), FALSE);
        IF v_is_olympiad AND p_config->'olympiadScoring' IS NOT NULL THEN
            v_correct_mult := public._uc_safe_numeric(p_config->'olympiadScoring'->>'correctMultiplier', 4);
            v_wrong_mult := public._uc_safe_numeric(p_config->'olympiadScoring'->>'wrongMultiplier', -1);
            v_empty_mult := public._uc_safe_numeric(p_config->'olympiadScoring'->>'emptyMultiplier', 0);
        END IF;
    END IF;

    IF v_use_bank_soal THEN
        v_q_order_raw := NULLIF(TRIM(COALESCE(v_answers->>'_qOrder', '')), '');
        IF v_q_order_raw IS NOT NULL THEN
            BEGIN
                v_q_order_json := v_q_order_raw::JSONB;
                IF jsonb_typeof(v_q_order_json) = 'array' THEN
                    SELECT COALESCE(array_agg(DISTINCT TRIM(val)), ARRAY[]::TEXT[])
                    INTO v_selected_ids
                    FROM jsonb_array_elements_text(v_q_order_json) AS val
                    WHERE TRIM(val) <> '';
                    IF COALESCE(array_length(v_selected_ids, 1), 0) > 0 THEN
                        v_has_q_order := TRUE;
                    END IF;
                END IF;
            EXCEPTION WHEN OTHERS THEN
                v_has_q_order := FALSE;
                v_selected_ids := ARRAY[]::TEXT[];
            END;
        END IF;
    END IF;

    FOR v_question IN SELECT * FROM jsonb_array_elements(COALESCE(p_questions, '[]'::jsonb))
    LOOP
        v_q_type := COALESCE(v_question->>'questionType', '');
        IF v_q_type IN ('INFO', 'QUESTIONNAIRE') THEN
            CONTINUE;
        END IF;

        v_q_id := v_question->>'id';
        IF v_use_bank_soal AND v_has_q_order AND NOT (COALESCE(v_q_id, '') = ANY(v_selected_ids)) THEN
            CONTINUE;
        END IF;

        v_total_questions := v_total_questions + 1;
        v_weight := public._uc_safe_numeric(v_question->>'scoreWeight', 1);
        IF v_weight <= 0 THEN v_weight := 1; END IF;

        v_use_custom_weights := COALESCE(public._uc_parse_bool(v_question->>'useCustomWeights'), FALSE);
        v_options := v_question->'options';
        v_opt_weights := v_question->'optionWeights';
        v_tf_rows := v_question->'trueFalseRows';
        v_match_pairs := v_question->'matchingPairs';
        v_correct_ans_text := COALESCE(v_question->>'correctAnswer', '');
        v_student_ans := TRIM(COALESCE(v_answers->>v_q_id, ''));
        v_manual_grade := v_answers->>('_grade_' || v_q_id);

        IF v_q_type = 'TRUE_FALSE'
           AND (v_tf_rows IS NULL OR jsonb_typeof(v_tf_rows) <> 'array' OR jsonb_array_length(v_tf_rows) = 0)
           AND v_correct_ans_text <> '' THEN
            BEGIN
                IF jsonb_typeof(v_correct_ans_text::JSONB) = 'array' THEN
                    v_tf_rows := v_correct_ans_text::JSONB;
                END IF;
            EXCEPTION WHEN OTHERS THEN
                NULL;
            END;
        END IF;

        IF v_q_type = 'MATCHING'
           AND (v_match_pairs IS NULL OR jsonb_typeof(v_match_pairs) <> 'array' OR jsonb_array_length(v_match_pairs) = 0)
           AND v_correct_ans_text <> '' THEN
            BEGIN
                IF jsonb_typeof(v_correct_ans_text::JSONB) = 'array' THEN
                    v_match_pairs := v_correct_ans_text::JSONB;
                END IF;
            EXCEPTION WHEN OTHERS THEN
                NULL;
            END;
        END IF;

        v_is_empty := FALSE;
        IF v_student_ans = '' THEN
            v_is_empty := TRUE;
        ELSIF v_q_type = 'COMPLEX_MULTIPLE_CHOICE' THEN
            IF COALESCE(array_length(public._uc_parse_list(v_student_ans, v_options), 1), 0) = 0 THEN
                v_is_empty := TRUE;
            END IF;
        ELSIF v_q_type IN ('TRUE_FALSE', 'MATCHING') THEN
            BEGIN
                v_ans_obj := v_student_ans::JSONB;
                IF jsonb_typeof(v_ans_obj) <> 'object'
                   OR NOT EXISTS (
                       SELECT 1
                       FROM jsonb_each_text(v_ans_obj) AS kv
                       WHERE TRIM(COALESCE(kv.value, '')) <> ''
                   ) THEN
                    v_is_empty := TRUE;
                END IF;
            EXCEPTION WHEN OTHERS THEN
                v_is_empty := TRUE;
            END;
        END IF;

        -- Cabang 1: Pembobotan kustom per jawaban (useCustomWeights)
        IF v_use_custom_weights THEN
            IF v_q_type = 'MULTIPLE_CHOICE' THEN
                v_q_max := 0;
                IF v_opt_weights IS NOT NULL AND jsonb_typeof(v_opt_weights) = 'array' AND jsonb_array_length(v_opt_weights) > 0 THEN
                    SELECT COALESCE(MAX(public._uc_safe_numeric(val, 0)), 0) INTO v_q_max
                    FROM jsonb_array_elements_text(v_opt_weights) AS val;
                ELSE
                    v_q_max := v_weight;
                END IF;
                v_max_score := v_max_score + v_q_max;

                IF v_manual_grade IS NOT NULL AND v_manual_grade <> '' THEN
                    IF v_manual_grade = 'CORRECT' THEN
                        v_total_score := v_total_score + v_q_max;
                        v_correct_count := v_correct_count + 1;
                    ELSE
                        v_wrong_count := v_wrong_count + 1;
                    END IF;
                ELSIF v_is_empty THEN
                    v_unanswered_count := v_unanswered_count + 1;
                ELSIF v_options IS NOT NULL AND jsonb_typeof(v_options) = 'array' THEN
                    v_found := FALSE;
                    v_q_score := 0;
                    v_arr_len := jsonb_array_length(v_options);
                    FOR v_idx IN 0 .. (v_arr_len - 1) LOOP
                        IF public._uc_answer_match(v_options->>v_idx, v_student_ans, v_q_type, v_options) THEN
                            v_found := TRUE;
                            v_q_score := public._uc_safe_numeric(v_opt_weights->>v_idx, 0);
                            EXIT;
                        END IF;
                    END LOOP;
                    v_total_score := v_total_score + v_q_score;
                    IF v_found AND v_q_max > 0 THEN
                        IF v_q_score >= v_q_max THEN
                            v_correct_count := v_correct_count + 1;
                        ELSIF v_q_score > 0 THEN
                            v_correct_count := v_correct_count + (v_q_score / v_q_max);
                            v_wrong_count := v_wrong_count + (1 - (v_q_score / v_q_max));
                        ELSE
                            v_wrong_count := v_wrong_count + 1;
                        END IF;
                    ELSE
                        v_wrong_count := v_wrong_count + 1;
                    END IF;
                ELSE
                    v_wrong_count := v_wrong_count + 1;
                END IF;

            ELSIF v_q_type = 'COMPLEX_MULTIPLE_CHOICE' THEN
                v_q_max := 0;
                IF v_opt_weights IS NOT NULL AND jsonb_typeof(v_opt_weights) = 'array' THEN
                    SELECT COALESCE(SUM(CASE WHEN public._uc_safe_numeric(val, 0) > 0 THEN public._uc_safe_numeric(val, 0) ELSE 0 END), 0)
                    INTO v_q_max FROM jsonb_array_elements_text(v_opt_weights) AS val;
                END IF;
                IF v_q_max = 0 THEN v_q_max := v_weight; END IF;
                v_max_score := v_max_score + v_q_max;

                IF v_manual_grade IS NOT NULL AND v_manual_grade <> '' THEN
                    IF v_manual_grade = 'CORRECT' THEN
                        v_total_score := v_total_score + v_q_max;
                        v_correct_count := v_correct_count + 1;
                    ELSE
                        v_wrong_count := v_wrong_count + 1;
                    END IF;
                ELSIF v_is_empty THEN
                    v_unanswered_count := v_unanswered_count + 1;
                ELSIF v_options IS NOT NULL AND jsonb_typeof(v_options) = 'array' THEN
                    v_student_list := public._uc_parse_list(v_student_ans, v_options);
                    v_q_score := 0;
                    v_arr_len := jsonb_array_length(v_options);
                    FOR v_idx IN 0 .. (v_arr_len - 1) LOOP
                        v_found := FALSE;
                        FOREACH v_item_s IN ARRAY v_student_list LOOP
                            IF public._uc_answer_match(v_item_s, v_options->>v_idx, v_q_type, v_options) THEN
                                v_found := TRUE;
                                EXIT;
                            END IF;
                        END LOOP;
                        IF v_found THEN
                            v_q_score := v_q_score + public._uc_safe_numeric(v_opt_weights->>v_idx, 0);
                        END IF;
                    END LOOP;
                    v_total_score := v_total_score + v_q_score;
                    IF v_q_score >= v_q_max AND v_q_max > 0 THEN
                        v_correct_count := v_correct_count + 1;
                    ELSIF v_q_score > 0 AND v_q_max > 0 THEN
                        v_correct_count := v_correct_count + (v_q_score / v_q_max);
                        v_wrong_count := v_wrong_count + (1 - (v_q_score / v_q_max));
                    ELSE
                        v_wrong_count := v_wrong_count + 1;
                    END IF;
                ELSE
                    v_wrong_count := v_wrong_count + 1;
                END IF;

            ELSIF v_q_type = 'TRUE_FALSE' THEN
                v_q_max := 0;
                IF v_tf_rows IS NOT NULL AND jsonb_typeof(v_tf_rows) = 'array' THEN
                    SELECT COALESCE(SUM(GREATEST(public._uc_safe_numeric(r->>'trueWeight', 0), public._uc_safe_numeric(r->>'falseWeight', 0))), 0)
                    INTO v_q_max FROM jsonb_array_elements(v_tf_rows) AS r;
                END IF;
                IF v_q_max = 0 THEN v_q_max := v_weight; END IF;
                v_max_score := v_max_score + v_q_max;

                IF v_manual_grade IS NOT NULL AND v_manual_grade <> '' THEN
                    IF v_manual_grade = 'CORRECT' THEN
                        v_total_score := v_total_score + v_q_max;
                        v_correct_count := v_correct_count + 1;
                    ELSE
                        v_wrong_count := v_wrong_count + 1;
                    END IF;
                ELSIF v_is_empty THEN
                    v_unanswered_count := v_unanswered_count + 1;
                ELSIF v_tf_rows IS NOT NULL AND jsonb_typeof(v_tf_rows) = 'array' THEN
                    BEGIN
                        v_ans_obj := v_student_ans::JSONB;
                        v_q_score := 0;
                        v_arr_len := jsonb_array_length(v_tf_rows);
                        FOR v_idx IN 0 .. (v_arr_len - 1) LOOP
                            v_row := v_tf_rows->v_idx;
                            v_row_ans := public._uc_parse_bool(v_ans_obj->>v_idx::TEXT);
                            IF v_row_ans IS TRUE THEN
                                v_q_score := v_q_score + public._uc_safe_numeric(v_row->>'trueWeight', 0);
                            ELSIF v_row_ans IS FALSE THEN
                                v_q_score := v_q_score + public._uc_safe_numeric(v_row->>'falseWeight', 0);
                            END IF;
                        END LOOP;
                        v_total_score := v_total_score + v_q_score;
                        IF v_q_score >= v_q_max AND v_q_max > 0 THEN
                            v_correct_count := v_correct_count + 1;
                        ELSIF v_q_score > 0 AND v_q_max > 0 THEN
                            v_correct_count := v_correct_count + (v_q_score / v_q_max);
                            v_wrong_count := v_wrong_count + (1 - (v_q_score / v_q_max));
                        ELSE
                            v_wrong_count := v_wrong_count + 1;
                        END IF;
                    EXCEPTION WHEN OTHERS THEN
                        v_wrong_count := v_wrong_count + 1;
                    END;
                ELSE
                    v_wrong_count := v_wrong_count + 1;
                END IF;

            ELSIF v_q_type = 'MATCHING' THEN
                v_q_max := 0;
                IF v_match_pairs IS NOT NULL AND jsonb_typeof(v_match_pairs) = 'array' THEN
                    SELECT COALESCE(SUM(public._uc_safe_numeric(p->>'weight', 0)), 0)
                    INTO v_q_max FROM jsonb_array_elements(v_match_pairs) AS p;
                END IF;
                IF v_q_max = 0 THEN v_q_max := v_weight; END IF;
                v_max_score := v_max_score + v_q_max;

                IF v_manual_grade IS NOT NULL AND v_manual_grade <> '' THEN
                    IF v_manual_grade = 'CORRECT' THEN
                        v_total_score := v_total_score + v_q_max;
                        v_correct_count := v_correct_count + 1;
                    ELSE
                        v_wrong_count := v_wrong_count + 1;
                    END IF;
                ELSIF v_is_empty THEN
                    v_unanswered_count := v_unanswered_count + 1;
                ELSIF v_match_pairs IS NOT NULL AND jsonb_typeof(v_match_pairs) = 'array' THEN
                    BEGIN
                        v_ans_obj := v_student_ans::JSONB;
                        v_q_score := 0;
                        v_arr_len := jsonb_array_length(v_match_pairs);
                        FOR v_idx IN 0 .. (v_arr_len - 1) LOOP
                            v_pair := v_match_pairs->v_idx;
                            IF v_ans_obj ? v_idx::TEXT AND public._uc_answer_match(v_pair->>'right', v_ans_obj->>v_idx::TEXT, v_q_type, NULL) THEN
                                v_q_score := v_q_score + public._uc_safe_numeric(v_pair->>'weight', 0);
                            END IF;
                        END LOOP;
                        v_total_score := v_total_score + v_q_score;
                        IF v_q_score >= v_q_max AND v_q_max > 0 THEN
                            v_correct_count := v_correct_count + 1;
                        ELSIF v_q_score > 0 AND v_q_max > 0 THEN
                            v_correct_count := v_correct_count + (v_q_score / v_q_max);
                            v_wrong_count := v_wrong_count + (1 - (v_q_score / v_q_max));
                        ELSE
                            v_wrong_count := v_wrong_count + 1;
                        END IF;
                    EXCEPTION WHEN OTHERS THEN
                        v_wrong_count := v_wrong_count + 1;
                    END;
                ELSE
                    v_wrong_count := v_wrong_count + 1;
                END IF;

            ELSE
                -- Soal Esai / Isian Singkat / fallback tetap menghormati koreksi manual _grade_*
                v_max_score := v_max_score + v_weight;
                IF v_q_type IN ('ESSAY', 'FILL_IN_THE_BLANK') AND v_manual_grade IS NOT NULL AND v_manual_grade <> '' THEN
                    IF v_manual_grade = 'CORRECT' THEN
                        v_total_score := v_total_score + v_weight;
                        v_correct_count := v_correct_count + 1;
                    ELSE
                        v_wrong_count := v_wrong_count + 1;
                    END IF;
                ELSIF v_is_empty THEN
                    v_unanswered_count := v_unanswered_count + 1;
                ELSIF v_correct_ans_text <> '' AND public._uc_answer_match(v_correct_ans_text, v_student_ans, v_q_type, v_options) THEN
                    v_total_score := v_total_score + v_weight;
                    v_correct_count := v_correct_count + 1;
                ELSE
                    v_wrong_count := v_wrong_count + 1;
                END IF;
            END IF;
            CONTINUE;
        END IF;

        -- Cabang 2: Penilaian standar / Olimpiade
        IF v_is_olympiad THEN
            v_max_score := v_max_score + (v_correct_mult * v_weight);
            v_min_score := v_min_score + (v_wrong_mult * v_weight);
        ELSE
            v_max_score := v_max_score + v_weight;
        END IF;

        IF v_manual_grade IS NOT NULL AND v_manual_grade <> '' THEN
            IF v_manual_grade = 'CORRECT' THEN
                v_correct_count := v_correct_count + 1;
                v_total_score := v_total_score + (CASE WHEN v_is_olympiad THEN (v_correct_mult * v_weight) ELSE v_weight END);
            ELSE
                v_wrong_count := v_wrong_count + 1;
                IF v_is_olympiad THEN
                    v_total_score := v_total_score + (v_wrong_mult * v_weight);
                END IF;
            END IF;
            CONTINUE;
        END IF;

        IF v_is_empty THEN
            v_unanswered_count := v_unanswered_count + 1;
            IF v_is_olympiad THEN
                v_total_score := v_total_score + (v_empty_mult * v_weight);
            END IF;
            CONTINUE;
        END IF;

        v_is_correct := FALSE;

        IF v_q_type IN ('MULTIPLE_CHOICE', 'FILL_IN_THE_BLANK') THEN
            IF v_correct_ans_text <> '' AND public._uc_answer_match(v_correct_ans_text, v_student_ans, v_q_type, v_options) THEN
                v_is_correct := TRUE;
            END IF;

        ELSIF v_q_type = 'COMPLEX_MULTIPLE_CHOICE' THEN
            v_student_list := public._uc_parse_list(v_student_ans, v_options);
            v_correct_list := public._uc_parse_list(v_correct_ans_text, v_options);
            IF COALESCE(array_length(v_student_list, 1), 0) > 0
               AND COALESCE(array_length(v_correct_list, 1), 0) > 0 THEN
                v_all_matched := TRUE;
                FOREACH v_item_s IN ARRAY v_student_list LOOP
                    v_found := FALSE;
                    FOREACH v_item_c IN ARRAY v_correct_list LOOP
                        IF public._uc_answer_match(v_item_s, v_item_c, v_q_type, v_options) THEN
                            v_found := TRUE;
                            EXIT;
                        END IF;
                    END LOOP;
                    IF NOT v_found THEN
                        v_all_matched := FALSE;
                        EXIT;
                    END IF;
                END LOOP;

                v_all_keys_matched := TRUE;
                IF v_all_matched THEN
                    FOREACH v_item_c IN ARRAY v_correct_list LOOP
                        v_found := FALSE;
                        FOREACH v_item_s IN ARRAY v_student_list LOOP
                            IF public._uc_answer_match(v_item_s, v_item_c, v_q_type, v_options) THEN
                                v_found := TRUE;
                                EXIT;
                            END IF;
                        END LOOP;
                        IF NOT v_found THEN
                            v_all_keys_matched := FALSE;
                            EXIT;
                        END IF;
                    END LOOP;
                ELSE
                    v_all_keys_matched := FALSE;
                END IF;

                IF v_all_matched AND v_all_keys_matched THEN
                    v_is_correct := TRUE;
                END IF;
            END IF;

        ELSIF v_q_type = 'TRUE_FALSE' THEN
            IF v_tf_rows IS NOT NULL AND jsonb_typeof(v_tf_rows) = 'array' AND jsonb_array_length(v_tf_rows) > 0 THEN
                BEGIN
                    v_ans_obj := v_student_ans::JSONB;
                    v_all_matched := TRUE;
                    v_arr_len := jsonb_array_length(v_tf_rows);
                    FOR v_idx IN 0 .. (v_arr_len - 1) LOOP
                        IF NOT (v_ans_obj ? v_idx::TEXT) THEN
                            v_all_matched := FALSE;
                            EXIT;
                        END IF;
                        v_row_ans := public._uc_parse_bool(v_tf_rows->v_idx->>'answer');
                        IF v_row_ans IS NULL OR public._uc_parse_bool(v_ans_obj->>v_idx::TEXT) IS DISTINCT FROM v_row_ans THEN
                            v_all_matched := FALSE;
                            EXIT;
                        END IF;
                    END LOOP;
                    IF v_all_matched THEN
                        v_is_correct := TRUE;
                    END IF;
                EXCEPTION WHEN OTHERS THEN
                    v_is_correct := FALSE;
                END;
            END IF;

        ELSIF v_q_type = 'MATCHING' THEN
            IF v_match_pairs IS NOT NULL AND jsonb_typeof(v_match_pairs) = 'array' AND jsonb_array_length(v_match_pairs) > 0 THEN
                BEGIN
                    v_ans_obj := v_student_ans::JSONB;
                    v_all_matched := TRUE;
                    v_arr_len := jsonb_array_length(v_match_pairs);
                    FOR v_idx IN 0 .. (v_arr_len - 1) LOOP
                        IF NOT (v_ans_obj ? v_idx::TEXT) THEN
                            v_all_matched := FALSE;
                            EXIT;
                        END IF;
                        IF NOT public._uc_answer_match(v_match_pairs->v_idx->>'right', v_ans_obj->>v_idx::TEXT, v_q_type, NULL) THEN
                            v_all_matched := FALSE;
                            EXIT;
                        END IF;
                    END LOOP;
                    IF v_all_matched THEN
                        v_is_correct := TRUE;
                    END IF;
                EXCEPTION WHEN OTHERS THEN
                    v_is_correct := FALSE;
                END;
            END IF;
        END IF;

        IF v_is_correct THEN
            v_correct_count := v_correct_count + 1;
            v_total_score := v_total_score + (CASE WHEN v_is_olympiad THEN (v_correct_mult * v_weight) ELSE v_weight END);
        ELSE
            v_wrong_count := v_wrong_count + 1;
            IF v_is_olympiad THEN
                v_total_score := v_total_score + (v_wrong_mult * v_weight);
            END IF;
        END IF;
    END LOOP;

    IF v_is_olympiad THEN
        v_final_score := v_total_score;
    ELSE
        IF v_max_score > 0 THEN
            v_final_score := GREATEST(0, ROUND((v_total_score / v_max_score) * 100));
        ELSE
            v_final_score := 0;
        END IF;
    END IF;

    v_rounded_unanswered := GREATEST(0, COALESCE(v_unanswered_count, 0));
    v_attempted := GREATEST(0, v_total_questions - v_rounded_unanswered);
    v_rounded_correct := LEAST(v_attempted, GREATEST(0, ROUND(v_correct_count)::INT));
    v_rounded_wrong := GREATEST(0, v_attempted - v_rounded_correct);

    RETURN jsonb_build_object(
        'score', ROUND(v_final_score)::INT,
        'correct_answers', v_rounded_correct,
        'wrong_answers', v_rounded_wrong,
        'unanswered_questions', v_rounded_unanswered,
        'total_questions', v_total_questions,
        'max_score', ROUND(v_max_score)::INT,
        'min_score', ROUND(v_min_score)::INT,
        'is_olympiad', v_is_olympiad
    );
END;
$uc_func$;

-- ====================================================================
-- RPC Utama: calculate_and_submit_exam (p_result_id BIGINT)
-- ====================================================================
CREATE OR REPLACE FUNCTION public.calculate_and_submit_exam(
    p_exam_code TEXT,
    p_student_id TEXT,
    p_student_name TEXT,
    p_class_name TEXT,
    p_school_name TEXT,
    p_answers JSONB,
    p_status TEXT DEFAULT 'completed',
    p_device_info JSONB DEFAULT NULL,
    p_location TEXT DEFAULT NULL,
    p_activity_log JSONB DEFAULT '[]'::jsonb,
    p_result_id BIGINT DEFAULT NULL,
    p_device_id TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $uc_func$
DECLARE
    v_exam RECORD;
    v_question JSONB;
    v_q_id TEXT;
    v_q_type TEXT;
    v_weight NUMERIC;
    v_use_custom_weights BOOLEAN;
    v_correct_ans_text TEXT;
    v_student_ans TEXT;
    v_manual_grade TEXT;
    v_options JSONB;
    v_opt_weights JSONB;
    v_tf_rows JSONB;
    v_match_pairs JSONB;

    -- Mode Olimpiade
    v_is_olympiad BOOLEAN := FALSE;
    v_correct_mult NUMERIC := 4;
    v_wrong_mult NUMERIC := -1;
    v_empty_mult NUMERIC := 0;

    v_correct_count NUMERIC := 0;
    v_wrong_count INT := 0;
    v_unanswered_count INT := 0;
    v_total_questions INT := 0;
    v_max_score NUMERIC := 0;
    v_min_score NUMERIC := 0;
    v_total_score NUMERIC := 0;
    v_final_score NUMERIC := 0;

    v_result_id BIGINT := p_result_id;
    v_existing_answers JSONB := '{}'::jsonb;
    v_existing_status TEXT;
    v_existing_log TEXT[] := ARRAY[]::TEXT[];
    v_existing_score INT;
    v_existing_correct INT;
    v_existing_total INT;
    v_activity_log_arr TEXT[] := ARRAY[]::TEXT[];
    v_kv RECORD;
    v_is_author BOOLEAN := FALSE;

    v_class_full TEXT;
    v_is_correct BOOLEAN;
    v_is_empty BOOLEAN;
    v_device_id TEXT;
    v_answers JSONB;

    -- Variabel per-butir untuk tipe kompleks & pembobotan
    v_q_max NUMERIC;
    v_q_score NUMERIC;
    v_idx INT;
    v_arr_len INT;
    v_ans_obj JSONB;
    v_student_list TEXT[];
    v_correct_list TEXT[];
    v_all_matched BOOLEAN;
    v_row JSONB;
    v_pair JSONB;
    v_ans_val TEXT;
    v_row_ans BOOLEAN;
    v_item_s TEXT;
    v_item_c TEXT;
    v_found BOOLEAN;
    v_w NUMERIC;
    v_clean_code TEXT := UPPER(TRIM(COALESCE(p_exam_code, '')));
    v_exam_code TEXT;
BEGIN
    PERFORM set_config('app.trusted_rpc', '1', true);

    IF v_clean_code = '' THEN
        RAISE EXCEPTION 'EXAM_NOT_FOUND: Kode ujian wajib diisi';
    END IF;

    IF p_status IS NULL OR p_status NOT IN ('in_progress', 'completed', 'force_closed') THEN
        RAISE EXCEPTION 'INVALID_STATUS: Status ujian tidak valid.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_exam
    FROM public.exams
    WHERE code = v_clean_code OR UPPER(TRIM(code)) = v_clean_code
    LIMIT 1;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'EXAM_NOT_FOUND: Ujian dengan kode % tidak ditemukan', p_exam_code;
    END IF;

    v_exam_code := v_exam.code;
    v_is_author := (auth.uid() IS NOT NULL AND v_exam.author_id = auth.uid());

    -- Serialisasi akses per pasangan (exam_code, student_id) dalam transaksi untuk cegah duplikasi / race condition
    PERFORM pg_advisory_xact_lock(
        hashtext(COALESCE(v_exam_code, '') || '::' || COALESCE(p_student_id, ''))
    );

    -- Ambil data result sebelumnya jika sudah ada (wajib cocok dengan exam_code + student_id untuk cegah IDOR)
    IF v_result_id IS NOT NULL THEN
        SELECT id, answers, status, activity_log, score, correct_answers, total_questions
        INTO v_result_id, v_existing_answers, v_existing_status, v_existing_log, v_existing_score, v_existing_correct, v_existing_total
        FROM public.results
        WHERE id = v_result_id
          AND (exam_code = v_exam_code OR UPPER(TRIM(exam_code)) = v_clean_code)
          AND student_id = p_student_id
        LIMIT 1
        FOR UPDATE;
    END IF;

    IF v_result_id IS NULL THEN
        SELECT id, answers, status, activity_log, score, correct_answers, total_questions
        INTO v_result_id, v_existing_answers, v_existing_status, v_existing_log, v_existing_score, v_existing_correct, v_existing_total
        FROM public.results
        WHERE (exam_code = v_exam_code OR UPPER(TRIM(exam_code)) = v_clean_code)
          AND student_id = p_student_id
        ORDER BY updated_at DESC NULLS LAST, id DESC
        LIMIT 1
        FOR UPDATE;
    END IF;

    IF v_exam.config IS NOT NULL THEN
        v_is_olympiad := COALESCE(public._uc_parse_bool(v_exam.config->>'isOlympiadMode'), FALSE);
        IF v_is_olympiad AND v_exam.config->'olympiadScoring' IS NOT NULL THEN
            v_correct_mult := public._uc_safe_numeric(v_exam.config->'olympiadScoring'->>'correctMultiplier', 4);
            v_wrong_mult := public._uc_safe_numeric(v_exam.config->'olympiadScoring'->>'wrongMultiplier', -1);
            v_empty_mult := public._uc_safe_numeric(v_exam.config->'olympiadScoring'->>'emptyMultiplier', 0);
        END IF;
    END IF;

    -- Proteksi: cegah auto-save / pemanggil non-author menimpa hasil yang sudah completed atau force_closed
    IF v_existing_status IN ('completed', 'force_closed') AND (
        p_status = 'in_progress' OR NOT v_is_author
    ) THEN
        RETURN jsonb_build_object(
            'id', v_result_id,
            'score', COALESCE(v_existing_score, 0),
            'correct_answers', COALESCE(v_existing_correct, 0),
            'wrong_answers', 0,
            'unanswered_questions', 0,
            'total_questions', COALESCE(v_existing_total, 0),
            'max_score', 0,
            'min_score', 0,
            'is_olympiad', v_is_olympiad,
            'status', v_existing_status
        );
    END IF;

    v_answers := COALESCE(p_answers, '{}'::jsonb);

    -- Zero-Trust: jika pemanggil bukan guru pembuat ujian, abaikan klaim _grade_* dari payload klien
    IF NOT v_is_author THEN
        FOR v_kv IN SELECT key FROM jsonb_each(v_answers)
        LOOP
            IF LEFT(v_kv.key, 7) = '_grade_' THEN
                v_answers := v_answers - v_kv.key;
            END IF;
        END LOOP;
    END IF;

    -- Gabungkan koreksi manual guru (_grade_*) serta kunci _qOrder (Bank Soal) agar tidak dapat ditukar klien
    IF v_existing_answers IS NOT NULL AND jsonb_typeof(v_existing_answers) = 'object' THEN
        FOR v_kv IN SELECT * FROM jsonb_each(v_existing_answers)
        LOOP
            IF LEFT(v_kv.key, 7) = '_grade_' AND (NOT v_is_author OR NOT (v_answers ? v_kv.key)) THEN
                v_answers := jsonb_set(v_answers, ARRAY[v_kv.key], v_kv.value);
            ELSIF v_kv.key = '_qOrder' AND NOT v_is_author THEN
                IF v_kv.value IS NOT NULL AND jsonb_typeof(v_kv.value) = 'string' AND TRIM(v_kv.value #>> '{}') <> '' THEN
                    v_answers := jsonb_set(v_answers, ARRAY['_qOrder'], v_kv.value);
                END IF;
            END IF;
        END LOOP;
    END IF;

    v_device_id := NULLIF(COALESCE(NULLIF(TRIM(p_device_id), ''), NULLIF(TRIM(v_answers->>'_deviceId'), '')), '');

    -- Konversi aman p_activity_log (JSONB array) -> TEXT[] sesuai tipe kolom results.activity_log
    -- Jangan timpa log server yang sudah ada bila klien mengirim array kosong []
    IF p_activity_log IS NOT NULL
       AND jsonb_typeof(p_activity_log) = 'array'
       AND jsonb_array_length(p_activity_log) > 0 THEN
        SELECT COALESCE(array_agg(val), ARRAY[]::TEXT[])
        INTO v_activity_log_arr
        FROM jsonb_array_elements_text(p_activity_log) AS val;
    ELSE
        v_activity_log_arr := COALESCE(v_existing_log, ARRAY[]::TEXT[]);
    END IF;

    -- Hitung skor akhir terpadu lewat helper server-side
    SELECT
        (v_eval->>'score')::INT,
        (v_eval->>'correct_answers')::INT,
        (v_eval->>'wrong_answers')::INT,
        (v_eval->>'unanswered_questions')::INT,
        (v_eval->>'total_questions')::INT,
        (v_eval->>'max_score')::NUMERIC,
        (v_eval->>'min_score')::NUMERIC,
        (v_eval->>'is_olympiad')::BOOLEAN
    INTO
        v_final_score,
        v_correct_count,
        v_wrong_count,
        v_unanswered_count,
        v_total_questions,
        v_max_score,
        v_min_score,
        v_is_olympiad
    FROM (SELECT public._uc_compute_exam_score(v_exam.questions, v_exam.config, v_answers) AS v_eval) AS eval_sub;

    -- Format nama kelas dengan sekolah
    IF p_school_name IS NOT NULL AND p_school_name <> '' THEN
        v_class_full := p_school_name || '::' || p_class_name;
    ELSE
        v_class_full := p_class_name;
    END IF;

    IF v_result_id IS NOT NULL THEN
        UPDATE public.results SET
            score = ROUND(v_final_score)::INT,
            correct_answers = ROUND(v_correct_count)::INT,
            total_questions = v_total_questions,
            answers = v_answers,
            status = p_status,
            activity_log = v_activity_log_arr,
            location = COALESCE(p_location, location),
            device_info = COALESCE(p_device_info, device_info),
            device_id = COALESCE(v_device_id, device_id),
            unlock_token = CASE WHEN p_status IN ('force_closed', 'completed') THEN NULL ELSE unlock_token END,
            updated_at = NOW()
        WHERE id = v_result_id
          AND (exam_code = v_exam_code OR UPPER(TRIM(exam_code)) = v_clean_code)
          AND student_id = p_student_id
          AND (v_is_author OR status NOT IN ('completed', 'force_closed'));
    ELSE
        BEGIN
            INSERT INTO public.results (
                exam_code,
                student_id,
                student_name,
                class_name,
                answers,
                status,
                activity_log,
                score,
                correct_answers,
                total_questions,
                location,
                device_info,
                device_id,
                unlock_token,
                updated_at
            ) VALUES (
                v_exam_code,
                p_student_id,
                p_student_name,
                v_class_full,
                v_answers,
                p_status,
                v_activity_log_arr,
                ROUND(v_final_score)::INT,
                ROUND(v_correct_count)::INT,
                v_total_questions,
                p_location,
                p_device_info,
                v_device_id,
                NULL,
                NOW()
            )
            RETURNING id INTO v_result_id;
        EXCEPTION WHEN unique_violation THEN
            SELECT id INTO v_result_id
            FROM public.results
            WHERE (exam_code = v_exam_code OR UPPER(TRIM(exam_code)) = v_clean_code)
              AND student_id = p_student_id
            ORDER BY updated_at DESC NULLS LAST, id DESC
            LIMIT 1
            FOR UPDATE;

            IF v_result_id IS NOT NULL THEN
                UPDATE public.results SET
                    score = ROUND(v_final_score)::INT,
                    correct_answers = ROUND(v_correct_count)::INT,
                    total_questions = v_total_questions,
                    answers = v_answers,
                    status = p_status,
                    activity_log = v_activity_log_arr,
                    location = COALESCE(p_location, location),
                    device_info = COALESCE(p_device_info, device_info),
                    device_id = COALESCE(v_device_id, device_id),
                    unlock_token = CASE WHEN p_status IN ('force_closed', 'completed') THEN NULL ELSE unlock_token END,
                    updated_at = NOW()
                WHERE id = v_result_id
                  AND (v_is_author OR status NOT IN ('completed', 'force_closed'));
            END IF;
        END;
    END IF;

    RETURN jsonb_build_object(
        'id', v_result_id,
        'score', ROUND(v_final_score)::INT,
        'correct_answers', ROUND(v_correct_count)::INT,
        'wrong_answers', v_wrong_count,
        'unanswered_questions', v_unanswered_count,
        'total_questions', v_total_questions,
        'max_score', ROUND(v_max_score)::INT,
        'min_score', ROUND(v_min_score)::INT,
        'is_olympiad', v_is_olympiad,
        'status', p_status
    );
END;
$uc_func$;

GRANT EXECUTE ON FUNCTION public.calculate_and_submit_exam(
    TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, JSONB, TEXT, JSONB, BIGINT, TEXT
) TO anon, authenticated;

-- ====================================================================
-- Security Hardening: Proteksi Eskalasi Role & Premium pada Tabel profiles
-- ====================================================================
CREATE OR REPLACE FUNCTION public.prevent_profile_privilege_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $uc_func$
DECLARE
    v_caller_role TEXT;
BEGIN
    -- Izinkan migrasi admin / SQL Editor / service_role backend
    IF auth.uid() IS NULL OR auth.role() = 'service_role' OR current_user IN ('postgres', 'supabase_admin') THEN
        RETURN NEW;
    END IF;

    SELECT role INTO v_caller_role FROM public.profiles WHERE id = auth.uid() LIMIT 1;

    IF TG_OP = 'INSERT' THEN
        IF COALESCE(v_caller_role, '') <> 'super_admin' THEN
            NEW.role := 'guru';
            NEW.is_premium := FALSE;
        END IF;
        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF COALESCE(v_caller_role, '') <> 'super_admin' THEN
            IF NEW.role IS DISTINCT FROM OLD.role OR NEW.is_premium IS DISTINCT FROM OLD.is_premium THEN
                RAISE EXCEPTION 'PRIVILEGE_ESCALATION_BLOCKED: Anda tidak memiliki izin mengubah role atau status premium.';
            END IF;
        END IF;
        RETURN NEW;
    END IF;

    RETURN NEW;
END;
$uc_func$;

DROP TRIGGER IF EXISTS trg_prevent_profile_privilege_escalation ON public.profiles;
CREATE TRIGGER trg_prevent_profile_privilege_escalation
BEFORE INSERT OR UPDATE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.prevent_profile_privilege_escalation();

-- ====================================================================
-- Security Hardening (WAJIB DIJALANKAN SETELAH SUPABASE_SERVICE_ROLE_KEY DISET DI VERCEL/SERVER):
-- Menutup pembacaan kolom questions secara langsung dari client anonim sehingga
-- paket soal bersih & kunci jawaban hanya diakses server Edge/Vercel (service_role)
-- dan perhitungan nilai tetap berjalan melalui RPC SECURITY DEFINER tanpa siswa login.
-- ====================================================================
ALTER TABLE public.exams ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read exams" ON public.exams;
DROP POLICY IF EXISTS "Allow anon read exam metadata" ON public.exams;
CREATE POLICY "Allow anon read exam metadata"
ON public.exams FOR SELECT TO anon
USING (status <> 'DRAFT');

DROP POLICY IF EXISTS "Authenticated authors can manage own exams" ON public.exams;
CREATE POLICY "Authenticated authors can manage own exams"
ON public.exams FOR ALL TO authenticated
USING (auth.uid() = author_id)
WITH CHECK (auth.uid() = author_id);

-- Cabut hak SELECT seluruh kolom dari anon, lalu berikan kembali HANYA kolom metadata aman (tanpa kolom questions dan config mentah yang berisi token kolaborator!)
-- Akses publik ke config yang sudah dibersihkan dari token kolaborator dilayani melalui RPC get_exam_public_metadata().
REVOKE SELECT ON public.exams FROM anon;
GRANT SELECT (code, author_id, school, status, created_at) ON public.exams TO anon;

-- ====================================================================
-- Helper Keamanan: Verifikasi otorisasi Guru Pemilik, Admin, atau Pengawas Eksternal (proctorToken)
-- ====================================================================
CREATE OR REPLACE FUNCTION public._uc_is_authorized_proctor_or_teacher(
    p_exam_code TEXT,
    p_proctor_token TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $uc_func$
DECLARE
    v_exam RECORD;
    v_caller_role TEXT;
    v_caller_school TEXT;
    v_clean_token TEXT;
    v_clean_code TEXT := UPPER(TRIM(COALESCE(p_exam_code, '')));
BEGIN
    IF auth.role() = 'service_role' OR current_user IN ('postgres', 'supabase_admin') THEN
        RETURN TRUE;
    END IF;

    IF v_clean_code = '' THEN
        RETURN FALSE;
    END IF;

    SELECT author_id, school, config
    INTO v_exam
    FROM public.exams
    WHERE code = v_clean_code OR UPPER(TRIM(code)) = v_clean_code
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN FALSE;
    END IF;

    IF auth.uid() IS NOT NULL THEN
        IF v_exam.author_id = auth.uid() THEN
            RETURN TRUE;
        END IF;

        SELECT role, school
        INTO v_caller_role, v_caller_school
        FROM public.profiles
        WHERE id = auth.uid()
        LIMIT 1;

        IF v_caller_role = 'super_admin' THEN
            RETURN TRUE;
        END IF;

        IF v_caller_role = 'admin_sekolah'
           AND NULLIF(TRIM(COALESCE(v_caller_school, '')), '') IS NOT NULL
           AND LOWER(TRIM(v_caller_school)) = LOWER(TRIM(COALESCE(v_exam.school, ''))) THEN
            RETURN TRUE;
        END IF;
    END IF;

    v_clean_token := NULLIF(TRIM(COALESCE(p_proctor_token, '')), '');
    IF v_clean_token IS NOT NULL
       AND v_exam.config IS NOT NULL
       AND jsonb_typeof(v_exam.config->'collaborators') = 'array' THEN
        IF EXISTS (
            SELECT 1
            FROM jsonb_array_elements(v_exam.config->'collaborators') AS c
            WHERE NULLIF(TRIM(COALESCE(c->>'token', '')), '') = v_clean_token
              AND (c->>'role') IN ('viewer', 'editor')
        ) THEN
            RETURN TRUE;
        END IF;
    END IF;

    RETURN FALSE;
END;
$uc_func$;

-- ====================================================================
-- RPC 2: Pembuatan Unlock Token 4 Angka oleh Guru atau Pengawas Eksternal
-- ====================================================================
CREATE OR REPLACE FUNCTION public.generate_unlock_token(
    p_exam_code TEXT,
    p_student_id TEXT,
    p_proctor_token TEXT DEFAULT NULL
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $uc_func$
DECLARE
    v_token TEXT;
    v_clean_code TEXT := UPPER(TRIM(COALESCE(p_exam_code, '')));
BEGIN
    IF v_clean_code = '' THEN
        RAISE EXCEPTION 'EXAM_CODE_REQUIRED: Kode ujian wajib diisi.';
    END IF;

    IF NOT public._uc_is_authorized_proctor_or_teacher(v_clean_code, p_proctor_token) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Anda tidak memiliki izin membuat token akses.' USING ERRCODE = '42501';
    END IF;

    PERFORM set_config('app.trusted_rpc', '1', true);

    v_token := (1000 + floor(random() * 9000))::INT::TEXT;

    UPDATE public.results
    SET unlock_token = v_token,
        updated_at = NOW()
    WHERE id = (
        SELECT id
        FROM public.results
        WHERE (exam_code = v_clean_code OR UPPER(TRIM(exam_code)) = v_clean_code)
          AND student_id = p_student_id
        ORDER BY updated_at DESC NULLS LAST, id DESC
        LIMIT 1
    );

    IF NOT FOUND THEN
        RAISE EXCEPTION 'RESULT_NOT_FOUND: Sesi siswa belum tersedia untuk dibuatkan token.';
    END IF;

    RETURN v_token;
END;
$uc_func$;

GRANT EXECUTE ON FUNCTION public.generate_unlock_token(TEXT, TEXT, TEXT) TO anon, authenticated;

-- ====================================================================
-- RPC 3: Verifikasi Unlock Token 4 Angka Sepenuhnya di Server (Tanpa Batas Percobaan/Kadaluarsa)
-- ====================================================================
CREATE OR REPLACE FUNCTION public.verify_unlock_token(
    p_exam_code TEXT,
    p_student_id TEXT,
    p_token TEXT,
    p_new_device_id TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $uc_func$
DECLARE
    v_row RECORD;
    v_clean_token TEXT;
    v_new_dev TEXT;
    v_answers JSONB;
    v_log TEXT[];
    v_clean_code TEXT := UPPER(TRIM(COALESCE(p_exam_code, '')));
BEGIN
    v_clean_token := TRIM(COALESCE(p_token, ''));
    IF v_clean_code = '' OR v_clean_token !~ '^\d{4}$' THEN
        RETURN jsonb_build_object('success', FALSE);
    END IF;

    SELECT id, unlock_token, activity_log, answers
    INTO v_row
    FROM public.results
    WHERE (exam_code = v_clean_code OR UPPER(TRIM(exam_code)) = v_clean_code)
      AND student_id = p_student_id
    ORDER BY updated_at DESC NULLS LAST, id DESC
    LIMIT 1;

    IF NOT FOUND OR v_row.unlock_token IS NULL OR TRIM(v_row.unlock_token) <> v_clean_token THEN
        RETURN jsonb_build_object('success', FALSE);
    END IF;

    PERFORM set_config('app.trusted_rpc', '1', true);

    v_new_dev := NULLIF(TRIM(COALESCE(p_new_device_id, '')), '');
    v_answers := COALESCE(v_row.answers, '{}'::jsonb);
    IF v_new_dev IS NOT NULL THEN
        v_answers := jsonb_set(v_answers, ARRAY['_deviceId'], to_jsonb(v_new_dev));
    END IF;

    v_log := COALESCE(v_row.activity_log, ARRAY[]::TEXT[]) ||
        ('[' || to_char(NOW() AT TIME ZONE 'Asia/Jakarta', 'HH24:MI:SS') || '] Akses dibuka siswa dengan token');

    UPDATE public.results
    SET unlock_token = NULL,
        status = 'in_progress',
        answers = v_answers,
        activity_log = v_log,
        device_id = COALESCE(v_new_dev, device_id),
        updated_at = NOW()
    WHERE id = v_row.id;

    RETURN jsonb_build_object('success', TRUE, 'result_id', v_row.id);
END;
$uc_func$;

GRANT EXECUTE ON FUNCTION public.verify_unlock_token(TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

-- ====================================================================
-- RPC 4: Pengelolaan Sesi Siswa oleh Guru atau Pengawas Eksternal (Buka Kunci / Hentikan Ujian)
-- ====================================================================
CREATE OR REPLACE FUNCTION public.teacher_manage_student_session(
    p_exam_code TEXT,
    p_student_id TEXT,
    p_action TEXT,
    p_proctor_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $uc_func$
DECLARE
    v_exam RECORD;
    v_row RECORD;
    v_log TEXT[];
    v_eval JSONB;
BEGIN
    SELECT code, questions, config
    INTO v_exam
    FROM public.exams
    WHERE code = p_exam_code OR UPPER(TRIM(code)) = UPPER(TRIM(COALESCE(p_exam_code, '')))
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'EXAM_NOT_FOUND');
    END IF;

    IF NOT public._uc_is_authorized_proctor_or_teacher(v_exam.code, p_proctor_token) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Anda tidak memiliki izin mengelola sesi peserta.' USING ERRCODE = '42501';
    END IF;

    SELECT id, status, answers, activity_log
    INTO v_row
    FROM public.results
    WHERE exam_code = v_exam.code
      AND student_id = p_student_id
    ORDER BY updated_at DESC NULLS LAST, id DESC
    LIMIT 1
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'RESULT_NOT_FOUND');
    END IF;

    PERFORM set_config('app.trusted_rpc', '1', true);

    IF p_action = 'unlock' THEN
        IF v_row.status = 'completed' THEN
            RETURN jsonb_build_object('success', FALSE, 'error', 'ALREADY_COMPLETED');
        END IF;
        v_log := COALESCE(v_row.activity_log, ARRAY[]::TEXT[]) ||
            ('[' || to_char(NOW() AT TIME ZONE 'Asia/Jakarta', 'HH24:MI:SS') || '] Pengawas/Guru membuka kunci');
        UPDATE public.results
        SET status = 'in_progress',
            unlock_token = NULL,
            device_id = NULL,
            answers = COALESCE(answers, '{}'::jsonb) - '_deviceId',
            activity_log = v_log,
            updated_at = NOW()
        WHERE id = v_row.id
          AND status <> 'completed';

        IF NOT FOUND THEN
            RETURN jsonb_build_object('success', FALSE, 'error', 'ALREADY_COMPLETED');
        END IF;

        RETURN jsonb_build_object('success', TRUE, 'result_id', v_row.id, 'action', p_action);
    ELSIF p_action = 'finish' THEN
        v_eval := public._uc_compute_exam_score(
            v_exam.questions,
            v_exam.config,
            COALESCE(v_row.answers, '{}'::jsonb)
        );
        v_log := COALESCE(v_row.activity_log, ARRAY[]::TEXT[]) ||
            ('[' || to_char(NOW() AT TIME ZONE 'Asia/Jakarta', 'HH24:MI:SS') || '] Ujian dihentikan oleh Guru');
        UPDATE public.results
        SET status = 'completed',
            score = COALESCE((v_eval->>'score')::INT, 0),
            correct_answers = COALESCE((v_eval->>'correct_answers')::INT, 0),
            total_questions = COALESCE((v_eval->>'total_questions')::INT, 0),
            unlock_token = NULL,
            activity_log = v_log,
            updated_at = NOW()
        WHERE id = v_row.id;

        RETURN jsonb_build_object(
            'success', TRUE,
            'result_id', v_row.id,
            'action', p_action,
            'score', COALESCE((v_eval->>'score')::INT, 0),
            'correct_answers', COALESCE((v_eval->>'correct_answers')::INT, 0),
            'total_questions', COALESCE((v_eval->>'total_questions')::INT, 0)
        );
    ELSE
        RAISE EXCEPTION 'INVALID_ACTION: Aksi tidak dikenali.';
    END IF;
END;
$uc_func$;

GRANT EXECUTE ON FUNCTION public.teacher_manage_student_session(TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

-- ====================================================================
-- RPC 5: Penilaian Manual Esai & Isian Singkat oleh Guru Pembuat / Admin Sekolah / Super Admin
-- ====================================================================
CREATE OR REPLACE FUNCTION public.teacher_grade_manual_question(
    p_exam_code TEXT,
    p_student_id TEXT,
    p_question_id TEXT,
    p_grade TEXT,
    p_result_id BIGINT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $uc_func$
DECLARE
    v_exam RECORD;
    v_caller_role TEXT;
    v_caller_school TEXT;
    v_authorized BOOLEAN := FALSE;
    v_clean_exam_code TEXT := UPPER(TRIM(COALESCE(p_exam_code, '')));
    v_clean_q_id TEXT := TRIM(COALESCE(p_question_id, ''));
    v_clean_grade TEXT := UPPER(TRIM(COALESCE(p_grade, '')));
    v_row RECORD;
    v_found_row BOOLEAN := FALSE;
    v_new_answers JSONB;
    v_eval JSONB;
BEGIN
    IF v_clean_exam_code = '' OR v_clean_q_id = '' OR v_clean_grade NOT IN ('CORRECT', 'WRONG') THEN
        RAISE EXCEPTION 'INVALID_INPUT: Parameter penilaian manual tidak valid.';
    END IF;

    SELECT code, author_id, school, config, questions
    INTO v_exam
    FROM public.exams
    WHERE code = p_exam_code OR UPPER(TRIM(code)) = v_clean_exam_code
    LIMIT 1;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'EXAM_NOT_FOUND: Ujian dengan kode % tidak ditemukan.', p_exam_code;
    END IF;

    IF auth.role() = 'service_role' OR current_user IN ('postgres', 'supabase_admin') THEN
        v_authorized := TRUE;
    ELSIF auth.uid() IS NOT NULL THEN
        IF v_exam.author_id = auth.uid() THEN
            v_authorized := TRUE;
        ELSE
            SELECT role, school
            INTO v_caller_role, v_caller_school
            FROM public.profiles
            WHERE id = auth.uid()
            LIMIT 1;

            IF v_caller_role = 'super_admin' THEN
                v_authorized := TRUE;
            ELSIF v_caller_role = 'admin_sekolah'
               AND NULLIF(TRIM(COALESCE(v_caller_school, '')), '') IS NOT NULL
               AND LOWER(TRIM(v_caller_school)) = LOWER(TRIM(COALESCE(v_exam.school, ''))) THEN
                v_authorized := TRUE;
            END IF;
        END IF;
    END IF;

    IF NOT v_authorized THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Hanya guru pembuat ujian, admin sekolah terkait, atau super admin yang dapat menilai soal.' USING ERRCODE = '42501';
    END IF;

    PERFORM set_config('app.trusted_rpc', '1', true);

    IF p_result_id IS NOT NULL THEN
        SELECT id, answers
        INTO v_row
        FROM public.results
        WHERE id = p_result_id
          AND exam_code = v_exam.code
        FOR UPDATE;
        IF FOUND THEN
            v_found_row := TRUE;
        END IF;
    END IF;

    IF NOT v_found_row THEN
        SELECT id, answers
        INTO v_row
        FROM public.results
        WHERE exam_code = v_exam.code
          AND student_id = p_student_id
        ORDER BY updated_at DESC NULLS LAST, id DESC
        LIMIT 1
        FOR UPDATE;
        IF FOUND THEN
            v_found_row := TRUE;
        END IF;
    END IF;

    IF NOT v_found_row THEN
        RAISE EXCEPTION 'RESULT_NOT_FOUND: Data hasil siswa tidak ditemukan.';
    END IF;

    v_new_answers := jsonb_set(
        COALESCE(v_row.answers, '{}'::jsonb),
        ARRAY['_grade_' || v_clean_q_id],
        to_jsonb(v_clean_grade),
        TRUE
    );

    v_eval := public._uc_compute_exam_score(v_exam.questions, v_exam.config, v_new_answers);

    UPDATE public.results
    SET answers = v_new_answers,
        score = (v_eval->>'score')::INT,
        correct_answers = (v_eval->>'correct_answers')::INT,
        total_questions = (v_eval->>'total_questions')::INT,
        updated_at = NOW()
    WHERE id = v_row.id;

    RETURN jsonb_build_object(
        'success', TRUE,
        'id', v_row.id,
        'answers', v_new_answers,
        'score', (v_eval->>'score')::INT,
        'correct_answers', (v_eval->>'correct_answers')::INT,
        'total_questions', (v_eval->>'total_questions')::INT
    );
END;
$uc_func$;

GRANT EXECUTE ON FUNCTION public.teacher_grade_manual_question(TEXT, TEXT, TEXT, TEXT, BIGINT) TO authenticated;

-- ====================================================================
-- Security Hardening: Proteksi Kolom Sensitif Tabel results (Score, Unlock Token, & Status)
-- Tetap mengizinkan auto-save jawaban ringan & cadangan jawaban mentah saat status in_progress.
-- ====================================================================
CREATE OR REPLACE FUNCTION public.protect_results_sensitive_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $uc_func$
DECLARE
    v_kv RECORD;
    v_clean_answers JSONB;
BEGIN
    IF current_setting('app.trusted_rpc', true) = '1'
       OR auth.role() = 'service_role'
       OR current_user IN ('postgres', 'supabase_admin')
       OR public._uc_is_authorized_proctor_or_teacher(NEW.exam_code, NULL) THEN
        RETURN NEW;
    END IF;

    -- Bersihkan klaim _grade_* yang mungkin disuntikkan klien non-guru
    v_clean_answers := COALESCE(NEW.answers, '{}'::jsonb);
    IF jsonb_typeof(v_clean_answers) = 'object' THEN
        FOR v_kv IN SELECT key FROM jsonb_each(v_clean_answers) LOOP
            IF LEFT(v_kv.key, 7) = '_grade_' THEN
                v_clean_answers := v_clean_answers - v_kv.key;
            END IF;
        END LOOP;
    END IF;

    IF TG_OP = 'INSERT' THEN
        NEW.score := 0;
        NEW.correct_answers := 0;
        NEW.total_questions := 0;
        NEW.unlock_token := NULL;
        NEW.answers := v_clean_answers;
        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        -- Sesi yang sudah selesai atau ditutup paksa bersifat final bagi klien non-guru/non-RPC
        IF OLD.status IN ('force_closed', 'completed') THEN
            IF NEW.status = 'in_progress' THEN
                RAISE EXCEPTION 'UNLOCK_REQUIRES_SERVER_RPC: Pembukaan kunci sesi harus melalui verifikasi token server.' USING ERRCODE = '42501';
            END IF;
            IF OLD.status = 'force_closed' AND NEW.status IS DISTINCT FROM 'force_closed' THEN
                RAISE EXCEPTION 'SESSION_LOCKED: Status sesi yang sudah ditutup tidak dapat diubah klien.' USING ERRCODE = '42501';
            END IF;
            IF OLD.status = 'completed' AND NEW.status IS DISTINCT FROM 'completed' THEN
                RAISE EXCEPTION 'SESSION_FINALIZED: Status sesi yang sudah selesai tidak dapat diubah klien.' USING ERRCODE = '42501';
            END IF;

            NEW.exam_code := OLD.exam_code;
            NEW.student_id := OLD.student_id;
            NEW.student_name := OLD.student_name;
            NEW.class_name := OLD.class_name;
            NEW.status := OLD.status;
            NEW.score := OLD.score;
            NEW.correct_answers := OLD.correct_answers;
            NEW.total_questions := OLD.total_questions;
            NEW.unlock_token := OLD.unlock_token;
            NEW.device_id := OLD.device_id;
            NEW.answers := OLD.answers;
            NEW.activity_log := OLD.activity_log;
            NEW.location := OLD.location;
            RETURN NEW;
        END IF;

        -- Pertahankan koreksi manual guru (_grade_*) yang sudah ada di server
        IF OLD.answers IS NOT NULL AND jsonb_typeof(OLD.answers) = 'object' THEN
            FOR v_kv IN SELECT * FROM jsonb_each(OLD.answers) LOOP
                IF LEFT(v_kv.key, 7) = '_grade_' THEN
                    v_clean_answers := jsonb_set(v_clean_answers, ARRAY[v_kv.key], v_kv.value);
                END IF;
            END LOOP;
        END IF;

        -- Cegah pengambilalihan kunci perangkat tunggal lewat UPDATE langsung
        IF OLD.device_id IS NOT NULL AND BTRIM(OLD.device_id) <> '' THEN
            NEW.device_id := OLD.device_id;
        END IF;

        NEW.exam_code := OLD.exam_code;
        NEW.student_id := OLD.student_id;
        NEW.score := OLD.score;
        NEW.correct_answers := OLD.correct_answers;
        NEW.total_questions := OLD.total_questions;
        NEW.unlock_token := OLD.unlock_token;
        NEW.answers := v_clean_answers;
        RETURN NEW;
    END IF;

    RETURN NEW;
END;
$uc_func$;

DROP TRIGGER IF EXISTS trg_protect_results_sensitive_columns ON public.results;
CREATE TRIGGER trg_protect_results_sensitive_columns
BEFORE INSERT OR UPDATE ON public.results
FOR EACH ROW
EXECUTE FUNCTION public.protect_results_sensitive_columns();

-- Cabut hak SELECT kolom unlock_token dari anon agar kombinasi 4 angka tidak pernah terbaca browser siswa
REVOKE SELECT ON public.results FROM anon;
GRANT SELECT (
    id, exam_code, student_id, student_name, class_name,
    status, score, correct_answers, total_questions,
    answers, activity_log, updated_at, location, device_id
) ON public.results TO anon;

-- Helper normalisasi tag target kelas agar format "Sekolah-Kelas", "Sekolah - Kelas", dan "(jumlah)" dianggap setara
CREATE OR REPLACE FUNCTION public._uc_norm_class_target(raw_text TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $uc_func$
DECLARE
    v_s TEXT;
BEGIN
    v_s := TRIM(COALESCE(raw_text, ''));
    IF v_s = '' THEN
        RETURN '';
    END IF;
    v_s := REGEXP_REPLACE(v_s, '(\s*\(\s*\d+\s*\)|:\s*\d+)\s*$', '', 'g');
    v_s := REGEXP_REPLACE(v_s, '\s*::\s*', '-', 'g');
    v_s := REGEXP_REPLACE(v_s, '\s*-\s*', '-', 'g');
    v_s := REGEXP_REPLACE(v_s, '\s+', ' ', 'g');
    RETURN LOWER(TRIM(v_s));
END;
$uc_func$;

-- ====================================================================
-- RPC 6: Pendaftaran Sekolah Peserta & Pengaturan Sesi (Tanpa Melemahkan RLS exams)
-- Mengizinkan guru tamu / pengguna non-author mendaftarkan sekolah, siswa, & sesi
-- secara atomik (hanya memodifikasi config & menyisipkan registered_students).
-- ====================================================================
CREATE OR REPLACE FUNCTION public.register_school_for_exam(
    p_exam_code TEXT,
    p_school_name TEXT,
    p_classes TEXT[] DEFAULT ARRAY[]::TEXT[],
    p_students JSONB DEFAULT '[]'::jsonb,
    p_assignments JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $uc_func$
DECLARE
    v_exam RECORD;
    v_clean_code TEXT := UPPER(TRIM(COALESCE(p_exam_code, '')));
    v_school_name TEXT := LEFT(REGEXP_REPLACE(TRIM(COALESCE(p_school_name, '')), '\s+', ' ', 'g'), 160);
    v_config JSONB;
    v_tz TEXT;
    v_tz_hours INT := 7;
    v_raw_start TEXT;
    v_raw_end TEXT;
    v_exam_start_date TEXT := '';
    v_exam_end_date TEXT := '';
    v_default_start TEXT;
    v_default_end TEXT;
    v_classes TEXT[] := ARRAY[]::TEXT[];
    v_cls TEXT;
    v_full_cls TEXT;
    v_existing_targets TEXT[] := ARRAY[]::TEXT[];
    v_student JSONB;
    v_st_name TEXT;
    v_st_class TEXT;
    v_st_absent TEXT;
    v_st_school TEXT;
    v_existing_students JSONB := '[]'::jsonb;
    v_seen_student_keys TEXT[] := ARRAY[]::TEXT[];
    v_st_key TEXT;
    v_existing_sessions JSONB := '[]'::jsonb;
    v_assignment JSONB;
    v_mode TEXT;
    v_sess_id TEXT;
    v_s_date TEXT;
    v_s_start TEXT;
    v_s_end TEXT;
    v_start_mins INT;
    v_end_mins INT;
    v_sess_name TEXT;
    v_new_sess JSONB;
    v_sess JSONB;
    v_idx INT;
    v_found_idx INT;
    v_sess_targets JSONB;
    v_next_version INT;
    v_updated_config JSONB;
BEGIN
    IF v_clean_code = '' THEN
        RAISE EXCEPTION 'EXAM_CODE_REQUIRED: Kode ujian wajib diisi.';
    END IF;
    IF v_school_name = '' THEN
        RAISE EXCEPTION 'SCHOOL_NAME_REQUIRED: Nama sekolah tidak boleh kosong.';
    END IF;

    SELECT code, status, config
    INTO v_exam
    FROM public.exams
    WHERE UPPER(TRIM(code)) = v_clean_code
    LIMIT 1
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'EXAM_NOT_FOUND: Ujian dengan kode % tidak ditemukan.', v_clean_code;
    END IF;

    v_config := COALESCE(v_exam.config, '{}'::jsonb);

    IF v_exam.status IN ('DRAFT', 'closed') OR COALESCE(public._uc_parse_bool(v_config->>'isFinished'), FALSE) THEN
        RAISE EXCEPTION 'EXAM_CLOSED_OR_DRAFT: Ujian sedang draf atau sudah ditutup sehingga tidak menerima pendaftaran.';
    END IF;

    -- Ekstrak rentang tanggal aman dalam timezone ujian
    v_tz := UPPER(TRIM(COALESCE(v_config->>'timezone', 'WIB')));
    IF v_tz = 'WITA' THEN
        v_tz_hours := 8;
    ELSIF v_tz = 'WIT' THEN
        v_tz_hours := 9;
    END IF;

    v_raw_start := TRIM(COALESCE(v_config->>'startDate', v_config->>'date', ''));
    IF v_raw_start ~ '^\d{4}-\d{2}-\d{2}$' THEN
        v_exam_start_date := v_raw_start;
    ELSIF POSITION('T' IN v_raw_start) > 0 THEN
        BEGIN
            v_exam_start_date := to_char((v_raw_start::TIMESTAMPTZ + (v_tz_hours || ' hours')::INTERVAL), 'YYYY-MM-DD');
        EXCEPTION WHEN OTHERS THEN
            v_exam_start_date := LEFT(v_raw_start, 10);
        END;
    ELSIF v_raw_start ~ '^\d{4}-\d{2}-\d{2}' THEN
        v_exam_start_date := LEFT(v_raw_start, 10);
    END IF;

    v_raw_end := TRIM(COALESCE(v_config->>'endDate', v_config->>'date', ''));
    IF v_raw_end ~ '^\d{4}-\d{2}-\d{2}$' THEN
        v_exam_end_date := v_raw_end;
    ELSIF POSITION('T' IN v_raw_end) > 0 THEN
        BEGIN
            v_exam_end_date := to_char((v_raw_end::TIMESTAMPTZ + (v_tz_hours || ' hours')::INTERVAL), 'YYYY-MM-DD');
        EXCEPTION WHEN OTHERS THEN
            v_exam_end_date := LEFT(v_raw_end, 10);
        END;
    ELSIF v_raw_end ~ '^\d{4}-\d{2}-\d{2}' THEN
        v_exam_end_date := LEFT(v_raw_end, 10);
    END IF;
    IF v_exam_end_date = '' OR (v_exam_start_date <> '' AND v_exam_end_date < v_exam_start_date) THEN
        v_exam_end_date := v_exam_start_date;
    END IF;

    v_default_start := COALESCE(NULLIF(TRIM(v_config->>'startTime'), ''), '08:00');
    v_default_end := COALESCE(NULLIF(TRIM(v_config->>'endTime'), ''), '10:00');

    -- Kumpulkan kelas unik dari p_classes & p_students
    IF p_classes IS NOT NULL THEN
        FOREACH v_cls IN ARRAY p_classes LOOP
            v_cls := LEFT(REGEXP_REPLACE(TRIM(COALESCE(v_cls, '')), '\s+', ' ', 'g'), 80);
            IF v_cls <> '' AND NOT (v_cls = ANY(v_classes)) THEN
                v_classes := array_append(v_classes, v_cls);
            END IF;
        END LOOP;
    END IF;

    IF p_students IS NOT NULL AND jsonb_typeof(p_students) = 'array' THEN
        IF jsonb_array_length(p_students) > 2500 THEN
            RAISE EXCEPTION 'TOO_MANY_STUDENTS: Maksimal 2500 siswa per pendaftaran.';
        END IF;
        FOR v_student IN SELECT value FROM jsonb_array_elements(p_students) LOOP
            v_st_class := LEFT(REGEXP_REPLACE(TRIM(COALESCE(v_student->>'className', v_student->>'class_name', '')), '\s+', ' ', 'g'), 80);
            IF v_st_class <> '' AND NOT (v_st_class = ANY(v_classes)) THEN
                v_classes := array_append(v_classes, v_st_class);
            END IF;
        END LOOP;
    END IF;

    -- Bangun targetClasses tanpa duplikat (setara meski beda spasi tanda hubung atau kapasitas)
    IF jsonb_typeof(v_config->'targetClasses') = 'array' THEN
        SELECT COALESCE(array_agg(elem), ARRAY[]::TEXT[])
        INTO v_existing_targets
        FROM jsonb_array_elements_text(v_config->'targetClasses') AS elem;
    END IF;

    FOREACH v_cls IN ARRAY v_classes LOOP
        v_full_cls := v_school_name || ' - ' || v_cls;
        IF NOT EXISTS (
            SELECT 1 FROM unnest(v_existing_targets) AS existing_t
            WHERE public._uc_norm_class_target(existing_t) = public._uc_norm_class_target(v_full_cls)
        ) THEN
            v_existing_targets := array_append(v_existing_targets, v_full_cls);
        END IF;
    END LOOP;

    -- Bangun daftar siswa registeredStudents & insert ke tabel registered_students tanpa duplikat
    IF jsonb_typeof(v_config->'registeredStudents') = 'array' THEN
        v_existing_students := v_config->'registeredStudents';
        FOR v_student IN SELECT value FROM jsonb_array_elements(v_existing_students) LOOP
            v_st_key := LOWER(TRIM(COALESCE(v_student->>'schoolName', v_student->>'school_name', ''))) || '|' ||
                        LOWER(TRIM(COALESCE(v_student->>'className', v_student->>'class_name', ''))) || '|' ||
                        LOWER(TRIM(COALESCE(v_student->>'fullName', v_student->>'student_name', ''))) || '|' ||
                        LOWER(REGEXP_REPLACE(TRIM(COALESCE(v_student->>'absentNumber', v_student->>'absent_number', '')), '^0+', ''));
            v_seen_student_keys := array_append(v_seen_student_keys, v_st_key);
        END LOOP;
    END IF;

    IF p_students IS NOT NULL AND jsonb_typeof(p_students) = 'array' AND jsonb_array_length(p_students) > 0 THEN
        FOR v_student IN SELECT value FROM jsonb_array_elements(p_students) LOOP
            v_st_name := LEFT(REGEXP_REPLACE(TRIM(COALESCE(v_student->>'fullName', v_student->>'student_name', '')), '\s+', ' ', 'g'), 160);
            IF v_st_name = '' THEN CONTINUE; END IF;
            v_st_class := LEFT(REGEXP_REPLACE(TRIM(COALESCE(v_student->>'className', v_student->>'class_name', '')), '\s+', ' ', 'g'), 80);
            v_st_absent := LEFT(TRIM(COALESCE(v_student->>'absentNumber', v_student->>'absent_number', '')), 30);
            v_st_school := COALESCE(NULLIF(LEFT(REGEXP_REPLACE(TRIM(COALESCE(v_student->>'schoolName', v_student->>'school_name', '')), '\s+', ' ', 'g'), 160), ''), v_school_name);
            v_st_key := LOWER(v_st_school) || '|' || LOWER(v_st_class) || '|' || LOWER(v_st_name) || '|' || LOWER(REGEXP_REPLACE(v_st_absent, '^0+', ''));

            IF NOT (v_st_key = ANY(v_seen_student_keys)) THEN
                v_seen_student_keys := array_append(v_seen_student_keys, v_st_key);
                v_existing_students := v_existing_students || jsonb_build_array(jsonb_build_object(
                    'fullName', v_st_name,
                    'student_name', v_st_name,
                    'absentNumber', v_st_absent,
                    'absent_number', NULLIF(v_st_absent, ''),
                    'className', v_st_class,
                    'class_name', v_st_class,
                    'schoolName', v_st_school,
                    'school_name', v_st_school
                ));

                INSERT INTO public.registered_students (exam_code, school_name, class_name, student_name, absent_number, is_active)
                SELECT v_exam.code, v_st_school, NULLIF(v_st_class, ''), v_st_name, NULLIF(v_st_absent, ''), FALSE
                WHERE NOT EXISTS (
                    SELECT 1 FROM public.registered_students rs
                    WHERE rs.exam_code = v_exam.code
                      AND LOWER(TRIM(COALESCE(rs.school_name, ''))) = LOWER(v_st_school)
                      AND LOWER(TRIM(COALESCE(rs.class_name, ''))) = LOWER(v_st_class)
                      AND LOWER(TRIM(COALESCE(rs.student_name, ''))) = LOWER(v_st_name)
                      AND LOWER(REGEXP_REPLACE(TRIM(COALESCE(rs.absent_number, '')), '^0+', '')) = LOWER(REGEXP_REPLACE(v_st_absent, '^0+', ''))
                );
            END IF;
        END LOOP;
    ELSIF COALESCE(array_length(v_classes, 1), 0) > 0 THEN
        FOREACH v_cls IN ARRAY v_classes LOOP
            INSERT INTO public.registered_students (exam_code, school_name, class_name, student_name, absent_number, is_active)
            SELECT v_exam.code, v_school_name, v_cls, NULL, NULL, FALSE
            WHERE NOT EXISTS (
                SELECT 1 FROM public.registered_students rs
                WHERE rs.exam_code = v_exam.code
                  AND LOWER(TRIM(COALESCE(rs.school_name, ''))) = LOWER(v_school_name)
                  AND LOWER(TRIM(COALESCE(rs.class_name, ''))) = LOWER(v_cls)
                  AND rs.student_name IS NULL
            );
        END LOOP;
    ELSE
        INSERT INTO public.registered_students (exam_code, school_name, class_name, student_name, absent_number, is_active)
        SELECT v_exam.code, v_school_name, NULL, NULL, NULL, FALSE
        WHERE NOT EXISTS (
            SELECT 1 FROM public.registered_students rs
            WHERE rs.exam_code = v_exam.code
              AND LOWER(TRIM(COALESCE(rs.school_name, ''))) = LOWER(v_school_name)
              AND rs.class_name IS NULL
              AND rs.student_name IS NULL
        );
    END IF;

    -- Bangun / gabungkan dailySessions
    IF jsonb_typeof(v_config->'dailySessions') = 'array' THEN
        v_existing_sessions := v_config->'dailySessions';
    END IF;

    FOREACH v_cls IN ARRAY v_classes LOOP
        v_full_cls := v_school_name || ' - ' || v_cls;
        v_assignment := CASE
            WHEN p_assignments IS NOT NULL AND jsonb_typeof(p_assignments) = 'object' AND (p_assignments ? v_cls)
                THEN p_assignments->v_cls
            ELSE NULL
        END;

        v_mode := COALESCE(v_assignment->>'mode', CASE WHEN jsonb_array_length(v_existing_sessions) > 0 THEN 'existing' ELSE 'new' END);

        IF v_mode = 'existing' THEN
            v_sess_id := COALESCE(NULLIF(TRIM(v_assignment->>'existingSessionId'), ''), v_existing_sessions->0->>'id', '');
            IF v_sess_id = '' THEN
                RAISE EXCEPTION 'SESSION_REQUIRED: Silakan pilih sesi untuk kelas %.', v_cls;
            END IF;

            FOR v_idx IN 0 .. (jsonb_array_length(v_existing_sessions) - 1) LOOP
                v_sess := v_existing_sessions->v_idx;
                IF v_sess->>'id' = v_sess_id THEN
                    v_sess_targets := CASE
                        WHEN jsonb_typeof(v_sess->'targetClasses') = 'array' THEN v_sess->'targetClasses'
                        ELSE '[]'::jsonb
                    END;
                    IF NOT EXISTS (
                        SELECT 1 FROM jsonb_array_elements_text(v_sess_targets) AS st
                        WHERE public._uc_norm_class_target(st) = public._uc_norm_class_target(v_full_cls)
                    ) THEN
                        v_sess_targets := v_sess_targets || to_jsonb(v_full_cls);
                        v_sess := jsonb_set(v_sess, '{targetClasses}', v_sess_targets, TRUE);
                        v_existing_sessions := jsonb_set(v_existing_sessions, ARRAY[v_idx::TEXT], v_sess, TRUE);
                    END IF;
                END IF;
            END LOOP;
        ELSE
            v_s_date := COALESCE(NULLIF(TRIM(v_assignment->>'newSessionDate'), ''), v_exam_start_date);
            v_s_start := COALESCE(NULLIF(TRIM(v_assignment->>'newSessionStartTime'), ''), v_default_start);
            v_s_end := COALESCE(NULLIF(TRIM(v_assignment->>'newSessionEndTime'), ''), v_default_end);

            IF v_s_date <> '' AND v_s_date !~ '^\d{4}-\d{2}-\d{2}$' THEN
                RAISE EXCEPTION 'INVALID_SESSION_DATE: Format tanggal sesi untuk kelas % tidak valid.', v_cls;
            END IF;

            IF v_exam_start_date <> '' AND v_exam_end_date <> '' AND v_s_date <> '' THEN
                IF v_s_date < v_exam_start_date OR v_s_date > v_exam_end_date THEN
                    RAISE EXCEPTION 'SESSION_DATE_OUT_OF_RANGE: Tanggal sesi untuk kelas % (%) harus di antara % s.d. %.', v_cls, v_s_date, v_exam_start_date, v_exam_end_date;
                END IF;
            END IF;

            IF v_s_start !~ '^\d{1,2}:\d{2}$' OR v_s_end !~ '^\d{1,2}:\d{2}$' THEN
                RAISE EXCEPTION 'INVALID_SESSION_TIME: Format jam sesi untuk kelas % tidak valid.', v_cls;
            END IF;

            v_start_mins := SPLIT_PART(v_s_start, ':', 1)::INT * 60 + SPLIT_PART(v_s_start, ':', 2)::INT;
            v_end_mins := SPLIT_PART(v_s_end, ':', 1)::INT * 60 + SPLIT_PART(v_s_end, ':', 2)::INT;
            IF v_end_mins <= v_start_mins THEN
                RAISE EXCEPTION 'INVALID_SESSION_TIME: Jam selesai harus setelah jam mulai untuk kelas %.', v_cls;
            END IF;

            v_sess_name := v_school_name || ' - ' || v_s_start || '-' || v_s_end;
            v_found_idx := -1;

            IF jsonb_array_length(v_existing_sessions) > 0 THEN
                FOR v_idx IN 0 .. (jsonb_array_length(v_existing_sessions) - 1) LOOP
                    v_sess := v_existing_sessions->v_idx;
                    IF LOWER(TRIM(COALESCE(v_sess->>'name', ''))) = LOWER(v_sess_name)
                       AND COALESCE(v_sess->>'date', '') = COALESCE(v_s_date, '')
                       AND COALESCE(v_sess->>'startTime', '') = v_s_start
                       AND COALESCE(v_sess->>'endTime', '') = v_s_end
                       AND COALESCE(public._uc_parse_bool(v_sess->>'isGeneral'), FALSE) = FALSE THEN
                        v_found_idx := v_idx;
                        EXIT;
                    END IF;
                END LOOP;
            END IF;

            IF v_found_idx >= 0 THEN
                v_sess := v_existing_sessions->v_found_idx;
                v_sess_targets := CASE
                    WHEN jsonb_typeof(v_sess->'targetClasses') = 'array' THEN v_sess->'targetClasses'
                    ELSE '[]'::jsonb
                END;
                IF NOT EXISTS (
                    SELECT 1 FROM jsonb_array_elements_text(v_sess_targets) AS st
                    WHERE public._uc_norm_class_target(st) = public._uc_norm_class_target(v_full_cls)
                ) THEN
                    v_sess_targets := v_sess_targets || to_jsonb(v_full_cls);
                    v_sess := jsonb_set(v_sess, '{targetClasses}', v_sess_targets, TRUE);
                    v_existing_sessions := jsonb_set(v_existing_sessions, ARRAY[v_found_idx::TEXT], v_sess, TRUE);
                END IF;
            ELSE
                v_new_sess := jsonb_build_object(
                    'id', 'session_' || FLOOR(EXTRACT(EPOCH FROM clock_timestamp()) * 1000)::BIGINT::TEXT || '_' || SUBSTRING(md5(random()::TEXT), 1, 5),
                    'name', v_sess_name,
                    'dateMode', CASE WHEN v_s_date <> '' THEN 'SPECIFIC_DATE' ELSE 'ALL_DAYS' END,
                    'date', NULLIF(v_s_date, ''),
                    'startTime', v_s_start,
                    'endTime', v_s_end,
                    'targetClasses', jsonb_build_array(v_full_cls),
                    'isGeneral', FALSE
                );
                v_existing_sessions := v_existing_sessions || jsonb_build_array(v_new_sess);
            END IF;
        END IF;
    END LOOP;

    v_next_version := public._uc_safe_int(v_config->>'version', 1) + 1;

    v_updated_config := v_config
        || jsonb_build_object('targetClasses', to_jsonb(v_existing_targets))
        || jsonb_build_object('registeredStudents', v_existing_students)
        || jsonb_build_object('dailySessions', v_existing_sessions)
        || jsonb_build_object('version', v_next_version)
        || jsonb_build_object(
            'enableDailyWindow',
            CASE WHEN jsonb_array_length(v_existing_sessions) > 0 THEN TRUE ELSE COALESCE(public._uc_parse_bool(v_config->>'enableDailyWindow'), FALSE) END
        );

    UPDATE public.exams
    SET config = v_updated_config
    WHERE code = v_exam.code;

    RETURN jsonb_build_object(
        'success', TRUE,
        'code', v_exam.code,
        'config', v_updated_config,
        'version', v_next_version
    );
END;
$uc_func$;

GRANT EXECUTE ON FUNCTION public.register_school_for_exam(TEXT, TEXT, TEXT[], JSONB, JSONB) TO anon, authenticated;

-- ====================================================================
-- RPC Publik: Mengambil daftar Kisi-Kisi Materi aman (tanpa naskah soal/kunci jawaban)
-- Memungkinkan siswa, guru lain, maupun tamu membaca kisi-kisi pada undangan ujian.
-- ====================================================================
CREATE OR REPLACE FUNCTION public.get_exam_kisi_kisi(p_exam_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $uc_func$
DECLARE
    v_code TEXT := UPPER(TRIM(COALESCE(p_exam_code, '')));
    v_exam RECORD;
    v_items JSONB := '[]'::jsonb;
    v_q JSONB;
    v_idx INT := 0;
BEGIN
    IF v_code = '' THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'EXAM_CODE_REQUIRED');
    END IF;

    SELECT code, status, config, questions
    INTO v_exam
    FROM public.exams
    WHERE code = v_code;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'EXAM_NOT_FOUND');
    END IF;

    IF v_exam.status = 'DRAFT' THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'EXAM_IS_DRAFT');
    END IF;

    FOR v_q IN
        SELECT * FROM jsonb_array_elements(COALESCE(v_exam.questions, '[]'::jsonb))
    LOOP
        v_idx := v_idx + 1;
        IF UPPER(TRIM(COALESCE(v_q->>'questionType', v_q->>'type', ''))) NOT IN ('INFO', 'KETERANGAN', 'INFORMASI') THEN
            v_items := v_items || jsonb_build_array(
                jsonb_build_object(
                    'id', COALESCE(NULLIF(v_q->>'id', ''), 'kisi_' || v_idx::TEXT),
                    'questionType', COALESCE(NULLIF(TRIM(v_q->>'questionType'), ''), NULLIF(TRIM(v_q->>'type'), ''), 'MULTIPLE_CHOICE'),
                    'level', COALESCE(v_q->>'level', ''),
                    'category', COALESCE(v_q->>'category', ''),
                    'kisiKisi', COALESCE(v_q->>'kisiKisi', '')
                )
            );
        END IF;
    END LOOP;

    RETURN jsonb_build_object(
        'success', TRUE,
        'code', v_exam.code,
        'status', v_exam.status,
        'version', public._uc_safe_int(v_exam.config->>'version', 1),
        'subject', COALESCE(v_exam.config->>'subject', ''),
        'items', v_items
    );
END;
$uc_func$;

GRANT EXECUTE ON FUNCTION public.get_exam_kisi_kisi(TEXT) TO anon, authenticated;

-- ====================================================================
-- RPC 7: Mengakhiri Seluruh Sesi Peserta & Menghitung Nilai di Server
-- Menggantikan UPDATE langsung status='completed' agar score tidak tertinggal 0.
-- ====================================================================
CREATE OR REPLACE FUNCTION public.teacher_finish_all_exams(
    p_exam_code TEXT,
    p_proctor_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $uc_func$
DECLARE
    v_clean_code TEXT := UPPER(TRIM(COALESCE(p_exam_code, '')));
    v_exam RECORD;
    v_row RECORD;
    v_eval JSONB;
    v_log TEXT[];
    v_updated_count INT := 0;
BEGIN
    IF v_clean_code = '' THEN
        RAISE EXCEPTION 'EXAM_CODE_REQUIRED: Kode ujian wajib diisi.';
    END IF;

    SELECT code, questions, config
    INTO v_exam
    FROM public.exams
    WHERE code = p_exam_code OR UPPER(TRIM(code)) = v_clean_code
    LIMIT 1;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'EXAM_NOT_FOUND: Ujian dengan kode % tidak ditemukan.', p_exam_code;
    END IF;

    IF NOT public._uc_is_authorized_proctor_or_teacher(v_exam.code, p_proctor_token) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Anda tidak memiliki izin mengakhiri seluruh sesi ujian.' USING ERRCODE = '42501';
    END IF;

    PERFORM set_config('app.trusted_rpc', '1', true);

    FOR v_row IN
        SELECT id, answers, activity_log
        FROM public.results
        WHERE exam_code = v_exam.code
          AND status IN ('in_progress', 'force_closed')
        FOR UPDATE
    LOOP
        v_eval := public._uc_compute_exam_score(
            v_exam.questions,
            v_exam.config,
            COALESCE(v_row.answers, '{}'::jsonb)
        );
        v_log := COALESCE(v_row.activity_log, ARRAY[]::TEXT[]) ||
            ('[' || to_char(NOW() AT TIME ZONE 'Asia/Jakarta', 'HH24:MI:SS') || '] Ujian diakhiri oleh Guru');

        UPDATE public.results
        SET status = 'completed',
            score = COALESCE((v_eval->>'score')::INT, 0),
            correct_answers = COALESCE((v_eval->>'correct_answers')::INT, 0),
            total_questions = COALESCE((v_eval->>'total_questions')::INT, 0),
            unlock_token = NULL,
            activity_log = v_log,
            updated_at = NOW()
        WHERE id = v_row.id;

        v_updated_count := v_updated_count + 1;
    END LOOP;

    RETURN jsonb_build_object(
        'success', TRUE,
        'exam_code', v_exam.code,
        'updated_count', v_updated_count
    );
END;
$uc_func$;

GRANT EXECUTE ON FUNCTION public.teacher_finish_all_exams(TEXT, TEXT) TO anon, authenticated;

-- ====================================================================
-- Helper Waktu & RPC 8: Auto-Finalisasi & Penilaian Otomatis Server
-- Untuk peserta in_progress yang kehabisan waktu tanpa sempat submit ulang.
-- ====================================================================
CREATE OR REPLACE FUNCTION public._uc_parse_exam_timestamp(
    p_raw_date TEXT,
    p_time_str TEXT DEFAULT '23:59',
    p_tz TEXT DEFAULT 'WIB',
    p_is_end BOOLEAN DEFAULT FALSE
)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
IMMUTABLE
AS $uc_func$
DECLARE
    v_raw_date TEXT := TRIM(COALESCE(p_raw_date, ''));
    v_tz TEXT := UPPER(TRIM(COALESCE(p_tz, 'WIB')));
    v_offset TEXT;
    v_iana_tz TEXT;
    v_date_part TEXT;
    v_time_clean TEXT := TRIM(COALESCE(p_time_str, ''));
    v_match TEXT[];
    v_hh INT;
    v_mm INT;
    v_raw_hh INT;
    v_raw_mm INT;
    v_total_mins INT;
    v_days_add INT := 0;
    v_sec TEXT;
    v_iso_ts TIMESTAMPTZ := NULL;
    v_local_ts TIMESTAMPTZ := NULL;
BEGIN
    IF v_raw_date = '' THEN
        RETURN NULL;
    END IF;

    v_offset := CASE
        WHEN v_tz = 'WITA' THEN '+08:00'
        WHEN v_tz = 'WIT' THEN '+09:00'
        ELSE '+07:00'
    END;

    v_iana_tz := CASE
        WHEN v_tz = 'WITA' THEN 'Asia/Makassar'
        WHEN v_tz = 'WIT' THEN 'Asia/Jayapura'
        ELSE 'Asia/Jakarta'
    END;

    IF v_time_clean = '' THEN
        v_time_clean := CASE WHEN p_is_end THEN '23:59' ELSE '00:00' END;
    END IF;

    v_match := REGEXP_MATCH(v_time_clean, '^(\d{1,2}):(\d{2})');
    IF v_match IS NOT NULL AND array_length(v_match, 1) >= 2 THEN
        v_raw_hh := GREATEST(0, v_match[1]::INT);
        v_raw_mm := LEAST(59, GREATEST(0, v_match[2]::INT));
        IF v_raw_hh = 24 AND v_raw_mm = 0 AND p_is_end THEN
            v_hh := 23;
            v_mm := 59;
            v_sec := '59';
            v_days_add := 0;
        ELSE
            v_total_mins := (v_raw_hh * 60) + v_raw_mm;
            v_days_add := v_total_mins / 1440;
            v_hh := (v_total_mins % 1440) / 60;
            v_mm := (v_total_mins % 1440) % 60;
            v_sec := CASE WHEN p_is_end THEN '59' ELSE '00' END;
        END IF;
        v_date_part := LEFT(v_raw_date, 10);
        IF POSITION('T' IN v_raw_date) > 0 AND v_raw_date ~* '(Z|[+-]\d{2}:?\d{2})$' THEN
            BEGIN
                v_iso_ts := v_raw_date::TIMESTAMPTZ;
                v_date_part := to_char(v_iso_ts AT TIME ZONE v_iana_tz, 'YYYY-MM-DD');
            EXCEPTION WHEN OTHERS THEN
                v_iso_ts := NULL;
            END;
        END IF;

        IF v_date_part ~ '^\d{4}-\d{2}-\d{2}$' THEN
            BEGIN
                v_local_ts := ((
                    v_date_part || ' ' ||
                    LPAD(v_hh::TEXT, 2, '0') || ':' ||
                    LPAD(v_mm::TEXT, 2, '0') || ':' ||
                    v_sec || v_offset
                )::TIMESTAMPTZ) + (v_days_add * INTERVAL '1 day');
            EXCEPTION WHEN OTHERS THEN
                v_local_ts := NULL;
            END;
        END IF;
    END IF;

    IF POSITION('T' IN v_raw_date) > 0 THEN
        IF v_iso_ts IS NULL THEN
            BEGIN
                v_iso_ts := v_raw_date::TIMESTAMPTZ;
            EXCEPTION WHEN OTHERS THEN
                v_iso_ts := NULL;
            END;
        END IF;
        IF v_iso_ts IS NOT NULL AND v_local_ts IS NOT NULL THEN
            RETURN GREATEST(v_iso_ts, v_local_ts);
        END IF;
        RETURN COALESCE(v_iso_ts, v_local_ts);
    END IF;

    RETURN v_local_ts;
END;
$uc_func$;

CREATE OR REPLACE FUNCTION public._uc_compute_student_deadline(
    p_config JSONB,
    p_answers JSONB
)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
IMMUTABLE
AS $uc_func$
DECLARE
    v_mode TEXT := UPPER(TRIM(COALESCE(p_config->>'examMode', 'UJIAN')));
    v_is_pr BOOLEAN := (v_mode = 'PR');
    v_tz TEXT := COALESCE(NULLIF(TRIM(p_config->>'timezone'), ''), 'WIB');
    v_raw_end_date TEXT := COALESCE(NULLIF(TRIM(p_config->>'endDate'), ''), NULLIF(TRIM(p_config->>'date'), ''), '');
    v_end_time TEXT := COALESCE(NULLIF(TRIM(p_config->>'endTime'), ''), '23:59');
    v_global_end TIMESTAMPTZ;
    v_raw_limit TEXT := TRIM(COALESCE(p_config->>'timeLimit', ''));
    v_time_limit_min NUMERIC := 0;
    v_allow_overtime BOOLEAN := FALSE;
    v_raw_start TEXT := TRIM(COALESCE(p_answers->>'_startTime', ''));
    v_start_ms NUMERIC := 0;
    v_start_ts TIMESTAMPTZ := NULL;
    v_personal_end TIMESTAMPTZ := NULL;
BEGIN
    v_global_end := public._uc_parse_exam_timestamp(v_raw_end_date, v_end_time, v_tz, TRUE);
    IF v_is_pr THEN
        RETURN v_global_end;
    END IF;

    IF v_raw_limit ~ '^\d+(\.\d+)?$' THEN
        v_time_limit_min := v_raw_limit::NUMERIC;
    END IF;

    v_allow_overtime := (v_time_limit_min > 0) AND COALESCE(public._uc_parse_bool(p_config->>'allowOvertime'), FALSE);

    IF v_raw_start ~ '^\d{10,16}$' THEN
        v_start_ms := v_raw_start::NUMERIC;
        IF v_start_ms > 0 THEN
            v_start_ts := to_timestamp(v_start_ms / 1000.0);
        END IF;
    END IF;

    IF v_time_limit_min > 0 AND v_start_ts IS NOT NULL THEN
        v_personal_end := v_start_ts + (v_time_limit_min * INTERVAL '1 minute');
    END IF;

    IF v_allow_overtime THEN
        RETURN v_personal_end;
    END IF;

    IF v_personal_end IS NOT NULL AND v_global_end IS NOT NULL THEN
        RETURN LEAST(v_personal_end, v_global_end);
    END IF;

    RETURN COALESCE(v_personal_end, v_global_end);
END;
$uc_func$;

CREATE OR REPLACE FUNCTION public.auto_finalize_expired_exams(
    p_exam_code TEXT DEFAULT NULL,
    p_limit INT DEFAULT 200
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $uc_func$
DECLARE
    v_clean_code TEXT := UPPER(TRIM(COALESCE(p_exam_code, '')));
    v_safe_limit INT := GREATEST(1, LEAST(COALESCE(p_limit, 200), 1000));
    v_row RECORD;
    v_eval JSONB;
    v_log TEXT[];
    v_scanned_count INT := 0;
    v_finalized_count INT := 0;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND current_user NOT IN ('postgres', 'supabase_admin') THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Fungsi auto-finalisasi hanya dapat dipanggil oleh server atau cron.' USING ERRCODE = '42501';
    END IF;

    PERFORM set_config('app.trusted_rpc', '1', true);

    FOR v_row IN
        SELECT
            r.id,
            r.answers,
            r.activity_log,
            e.questions,
            e.config,
            e.status AS exam_status
        FROM public.results r
        JOIN public.exams e ON e.code = r.exam_code
        WHERE r.status = 'in_progress'
          AND e.status <> 'DRAFT'
          AND (v_clean_code = '' OR UPPER(TRIM(e.code)) = v_clean_code)
          AND (
              e.status = 'closed'
              OR COALESCE(public._uc_parse_bool(e.config->>'isFinished'), FALSE)
              -- Tambahkan masa tenggang 2 menit agar tidak berbenturan dengan auto-submit sisi klien
              OR NOW() > (public._uc_compute_student_deadline(e.config, COALESCE(r.answers, '{}'::jsonb)) + INTERVAL '2 minutes')
          )
        ORDER BY r.updated_at ASC
        LIMIT v_safe_limit
        FOR UPDATE OF r SKIP LOCKED
    LOOP
        v_scanned_count := v_scanned_count + 1;
        v_eval := public._uc_compute_exam_score(
            v_row.questions,
            v_row.config,
            COALESCE(v_row.answers, '{}'::jsonb)
        );
        v_log := COALESCE(v_row.activity_log, ARRAY[]::TEXT[]) ||
            ('[' || to_char(NOW() AT TIME ZONE 'Asia/Jakarta', 'HH24:MI:SS') || '] Dikumpulkan & dinilai otomatis oleh server (waktu ujian habis)');

        UPDATE public.results
        SET status = 'completed',
            score = COALESCE((v_eval->>'score')::INT, 0),
            correct_answers = COALESCE((v_eval->>'correct_answers')::INT, 0),
            total_questions = COALESCE((v_eval->>'total_questions')::INT, 0),
            unlock_token = NULL,
            activity_log = v_log,
            updated_at = NOW()
        WHERE id = v_row.id;

        v_finalized_count := v_finalized_count + 1;
        EXIT WHEN v_finalized_count >= v_safe_limit;
    END LOOP;

    RETURN jsonb_build_object(
        'success', TRUE,
        'scanned_count', v_scanned_count,
        'finalized_count', v_finalized_count,
        'executed_at', NOW()
    );
END;
$uc_func$;

REVOKE ALL ON FUNCTION public.auto_finalize_expired_exams(TEXT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_finalize_expired_exams(TEXT, INT) TO service_role;

-- Penjadwalan otomatis via pg_cron jika ekstensi pg_cron sudah diaktifkan di Supabase (aman & idempoten)
DO $uc_cron$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        BEGIN
            PERFORM cron.unschedule('uc_auto_finalize_expired_exams');
        EXCEPTION WHEN OTHERS THEN
            NULL;
        END;

        PERFORM cron.schedule(
            'uc_auto_finalize_expired_exams',
            '*/5 * * * *',
            $$SELECT public.auto_finalize_expired_exams(NULL, 300);$$
        );
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'pg_cron belum aktif di database ini; penjadwalan SQL dilewati (%).', SQLERRM;
END;
$uc_cron$;

-- ====================================================================
-- RPC 7: Penghapusan Ujian Secara Atomik & Terotorisasi
-- Menghapus anak tabel (registered_students, results) dan baris exams
-- dalam satu transaksi aman untuk pembuat soal, super_admin, atau admin_sekolah.
-- ====================================================================
CREATE OR REPLACE FUNCTION public.teacher_delete_exam(
    p_exam_code TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $uc_func$
DECLARE
    v_clean_code TEXT := UPPER(TRIM(COALESCE(p_exam_code, '')));
    v_exam RECORD;
    v_caller_role TEXT;
    v_caller_school TEXT;
    v_is_allowed BOOLEAN := FALSE;
    v_deleted_students INT := 0;
    v_deleted_results INT := 0;
    v_deleted_exams INT := 0;
BEGIN
    IF v_clean_code = '' THEN
        RAISE EXCEPTION 'Kode ujian wajib diisi.' USING ERRCODE = '22023';
    END IF;

    SELECT code, author_id, school
    INTO v_exam
    FROM public.exams
    WHERE UPPER(TRIM(code)) = v_clean_code
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'success', TRUE,
            'already_deleted', TRUE,
            'deleted_code', v_clean_code
        );
    END IF;

    IF auth.role() = 'service_role' OR current_user IN ('postgres', 'supabase_admin') THEN
        v_is_allowed := TRUE;
    ELSIF auth.uid() IS NOT NULL THEN
        IF v_exam.author_id = auth.uid() THEN
            v_is_allowed := TRUE;
        ELSE
            SELECT role, school
            INTO v_caller_role, v_caller_school
            FROM public.profiles
            WHERE id = auth.uid()
            LIMIT 1;

            IF v_caller_role = 'super_admin' THEN
                v_is_allowed := TRUE;
            ELSIF v_caller_role = 'admin_sekolah'
               AND NULLIF(TRIM(COALESCE(v_caller_school, '')), '') IS NOT NULL
               AND LOWER(TRIM(v_caller_school)) = LOWER(TRIM(COALESCE(v_exam.school, ''))) THEN
                v_is_allowed := TRUE;
            END IF;
        END IF;
    END IF;

    IF NOT v_is_allowed THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Anda tidak memiliki izin untuk menghapus ujian ini.' USING ERRCODE = '42501';
    END IF;

    DELETE FROM public.registered_students WHERE UPPER(TRIM(exam_code)) = v_clean_code;
    GET DIAGNOSTICS v_deleted_students = ROW_COUNT;

    DELETE FROM public.results WHERE UPPER(TRIM(exam_code)) = v_clean_code;
    GET DIAGNOSTICS v_deleted_results = ROW_COUNT;

    DELETE FROM public.exams WHERE UPPER(TRIM(code)) = v_clean_code;
    GET DIAGNOSTICS v_deleted_exams = ROW_COUNT;

    RETURN jsonb_build_object(
        'success', TRUE,
        'deleted_code', v_clean_code,
        'deleted_students', v_deleted_students,
        'deleted_results', v_deleted_results,
        'deleted_exams', v_deleted_exams
    );
END;
$uc_func$;

REVOKE ALL ON FUNCTION public.teacher_delete_exam(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.teacher_delete_exam(TEXT) TO authenticated, service_role;

-- ====================================================================
-- Security Hardening: Sanitasi config publik & verifikasi token kolaborator di server
-- Mencegah pembacaan plaintext collaborators[].token oleh pengguna anonim.
-- ====================================================================
CREATE OR REPLACE FUNCTION public._uc_sanitize_public_config(
    p_config JSONB,
    p_status TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
IMMUTABLE
AS $uc_func$
DECLARE
    v_clean JSONB := COALESCE(p_config, '{}'::jsonb);
    v_sanitized_collabs JSONB := '[]'::jsonb;
BEGIN
    IF jsonb_typeof(v_clean) <> 'object' THEN
        v_clean := '{}'::jsonb;
    END IF;

    IF jsonb_typeof(v_clean->'collaborators') = 'array' THEN
        SELECT COALESCE(
            jsonb_agg(
                jsonb_build_object(
                    'label', c->>'label',
                    'role', c->>'role',
                    'createdAt', c->>'createdAt'
                )
            ),
            '[]'::jsonb
        )
        INTO v_sanitized_collabs
        FROM jsonb_array_elements(v_clean->'collaborators') AS c;

        v_clean := jsonb_set(v_clean, '{collaborators}', v_sanitized_collabs, TRUE);
    END IF;

    v_clean := v_clean - 'removedTargetClasses';

    IF p_status = 'closed' THEN
        v_clean := jsonb_set(v_clean, '{isFinished}', 'true'::jsonb, TRUE);
    END IF;

    RETURN v_clean;
END;
$uc_func$;

CREATE OR REPLACE FUNCTION public.get_exam_public_metadata(p_exam_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $uc_func$
DECLARE
    v_code TEXT := UPPER(TRIM(COALESCE(p_exam_code, '')));
    v_exam RECORD;
BEGIN
    IF v_code = '' THEN
        RETURN NULL;
    END IF;

    SELECT code, author_id, school, status, created_at, config
    INTO v_exam
    FROM public.exams
    WHERE code = v_code OR UPPER(TRIM(code)) = v_code
    LIMIT 1;

    IF NOT FOUND OR v_exam.status = 'DRAFT' THEN
        RETURN NULL;
    END IF;

    RETURN jsonb_build_object(
        'code', v_exam.code,
        'author_id', v_exam.author_id,
        'school', v_exam.school,
        'status', v_exam.status,
        'created_at', v_exam.created_at,
        'config', public._uc_sanitize_public_config(v_exam.config, v_exam.status)
    );
END;
$uc_func$;

GRANT EXECUTE ON FUNCTION public.get_exam_public_metadata(TEXT) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_exam_by_collaborator_token(
    p_exam_code TEXT,
    p_token TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $uc_func$
DECLARE
    v_code TEXT := UPPER(TRIM(COALESCE(p_exam_code, '')));
    v_token TEXT := TRIM(COALESCE(p_token, ''));
    v_exam RECORD;
    v_role TEXT := NULL;
BEGIN
    IF v_code = '' OR v_token = '' THEN
        RETURN NULL;
    END IF;

    SELECT code, author_id, school, status, config, questions
    INTO v_exam
    FROM public.exams
    WHERE code = v_code OR UPPER(TRIM(code)) = v_code
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    IF v_exam.config IS NOT NULL AND jsonb_typeof(v_exam.config->'collaborators') = 'array' THEN
        SELECT c->>'role'
        INTO v_role
        FROM jsonb_array_elements(v_exam.config->'collaborators') AS c
        WHERE NULLIF(TRIM(COALESCE(c->>'token', '')), '') = v_token
          AND (c->>'role') IN ('editor', 'viewer', 'public')
        LIMIT 1;
    END IF;

    IF v_role IS NULL THEN
        RETURN NULL;
    END IF;

    IF v_role = 'public' AND v_exam.status = 'DRAFT' THEN
        RETURN NULL;
    END IF;

    RETURN jsonb_build_object(
        'role', v_role,
        'code', v_exam.code,
        'author_id', v_exam.author_id,
        'school', v_exam.school,
        'status', v_exam.status,
        'config', public._uc_sanitize_public_config(v_exam.config, v_exam.status),
        'questions', CASE WHEN v_role = 'editor' THEN COALESCE(v_exam.questions, '[]'::jsonb) ELSE '[]'::jsonb END
    );
END;
$uc_func$;

GRANT EXECUTE ON FUNCTION public.get_exam_by_collaborator_token(TEXT, TEXT) TO anon, authenticated;

-- Hapus versi lama bila return type berbeda (cegah PostgreSQL ERROR 42P13)
DROP FUNCTION IF EXISTS public.save_collaborator_exam(TEXT, TEXT, JSONB, JSONB);

CREATE OR REPLACE FUNCTION public.save_collaborator_exam(
    p_exam_code TEXT,
    p_token TEXT,
    p_new_config JSONB,
    p_new_questions JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $uc_func$
DECLARE
    v_code TEXT := UPPER(TRIM(COALESCE(p_exam_code, '')));
    v_token TEXT := TRIM(COALESCE(p_token, ''));
    v_exam RECORD;
    v_is_editor BOOLEAN := FALSE;
    v_existing_collabs JSONB := '[]'::jsonb;
    v_next_version INT;
    v_merged_config JSONB;
BEGIN
    IF v_code = '' OR v_token = '' THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Token kolaborator wajib diisi.' USING ERRCODE = '42501';
    END IF;

    SELECT code, config
    INTO v_exam
    FROM public.exams
    WHERE code = v_code OR UPPER(TRIM(code)) = v_code
    LIMIT 1
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'EXAM_NOT_FOUND: Ujian tidak ditemukan.';
    END IF;

    IF v_exam.config IS NOT NULL AND jsonb_typeof(v_exam.config->'collaborators') = 'array' THEN
        v_existing_collabs := v_exam.config->'collaborators';
        SELECT EXISTS (
            SELECT 1
            FROM jsonb_array_elements(v_existing_collabs) AS c
            WHERE NULLIF(TRIM(COALESCE(c->>'token', '')), '') = v_token
              AND (c->>'role') = 'editor'
        )
        INTO v_is_editor;
    END IF;

    IF NOT v_is_editor THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Token tidak valid atau tidak memiliki izin editor.' USING ERRCODE = '42501';
    END IF;

    IF p_new_questions IS NULL OR jsonb_typeof(p_new_questions) <> 'array' THEN
        RAISE EXCEPTION 'INVALID_QUESTIONS: Format daftar soal harus berupa array JSON.' USING ERRCODE = '22023';
    END IF;

    IF p_new_config IS NOT NULL AND jsonb_typeof(p_new_config) <> 'object' THEN
        RAISE EXCEPTION 'INVALID_CONFIG: Format konfigurasi ujian harus berupa objek JSON.' USING ERRCODE = '22023';
    END IF;

    v_next_version := GREATEST(
        public._uc_safe_int(v_exam.config->>'version', 1) + 1,
        public._uc_safe_int(COALESCE(p_new_config, '{}'::jsonb)->>'version', 1)
    );

    -- Selalu pertahankan daftar collaborators asli dari server agar editor tidak dapat menyuntikkan/mengubah token
    v_merged_config := COALESCE(v_exam.config, '{}'::jsonb)
        || (COALESCE(p_new_config, '{}'::jsonb) - 'collaborators')
        || jsonb_build_object(
            'collaborators', v_existing_collabs,
            'version', v_next_version
        );

    UPDATE public.exams
    SET config = v_merged_config,
        questions = p_new_questions
    WHERE code = v_exam.code;

    RETURN jsonb_build_object(
        'success', TRUE,
        'code', v_exam.code,
        'version', v_next_version
    );
END;
$uc_func$;

GRANT EXECUTE ON FUNCTION public.save_collaborator_exam(TEXT, TEXT, JSONB, JSONB) TO anon, authenticated;

