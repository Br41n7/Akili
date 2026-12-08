-- REBUILD SCRIPT (generated 2026-12-08) from supabase/migrations.
-- Use this ONLY to rebuild a project whose public schema is empty (profiles missing).
-- It runs 0001 -> 0020, then 0023, then 0024, then supabase/backfill_profiles.sql, in one transaction.
-- Do not run it on a database that already has the app tables.

BEGIN;

-- ============================================================================
-- 0001_schema.sql
-- ============================================================================
-- ═══════════════════════════════════════════════════════════════
-- SHARED SCHEMA — Powers both PastQ and Akili
-- Run this in Supabase SQL Editor (Dashboard → SQL Editor → New Query)
-- ═══════════════════════════════════════════════════════════════
-- FIRST-RUN ONLY. This file uses plain CREATE TABLE, so running it again on a database that already
-- has these tables fails. The storage-policy section at the very bottom is safe to re-run.

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ── Profiles (auto-created on signup) ────────────────────────
CREATE TABLE profiles (
  id UUID REFERENCES auth.users(id) ON DELETE CASCADE PRIMARY KEY,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  role TEXT DEFAULT 'student' CHECK (role IN ('student', 'vendor', 'admin')),
  school TEXT,
  phone TEXT,
  paystack_subaccount TEXT,           -- vendor Paystack subaccount code
  total_earnings NUMERIC DEFAULT 0,   -- vendor lifetime earnings
  total_paid_out NUMERIC DEFAULT 0,   -- manually paid out so far
  pending_payout NUMERIC DEFAULT 0,   -- owed but not yet paid
  avatar_url TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ── Question Banks (PastQ marketplace listings) ───────────────
CREATE TABLE question_banks (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  vendor_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  subject TEXT NOT NULL,
  exam_type TEXT NOT NULL CHECK (exam_type IN ('WAEC','JAMB','NECO','KCSE','WASSCE','BECE','UTME','POST-UTME','OTHER')),
  year_start INTEGER,
  year_end INTEGER,
  school TEXT,
  country TEXT DEFAULT 'Nigeria',
  question_count INTEGER DEFAULT 0,
  price NUMERIC NOT NULL DEFAULT 0,   -- in kobo (smallest unit) for Paystack
  preview_count INTEGER DEFAULT 5,    -- how many questions visible before purchase
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending','approved','live','rejected')),
  total_sales INTEGER DEFAULT 0,
  rating NUMERIC DEFAULT 0,
  rating_count INTEGER DEFAULT 0,
  thumbnail_url TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ── Questions (individual questions inside a bank) ────────────
CREATE TABLE questions (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  bank_id UUID REFERENCES question_banks(id) ON DELETE CASCADE NOT NULL,
  vendor_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  question_number INTEGER NOT NULL,
  year INTEGER,
  question_text TEXT NOT NULL,
  option_a TEXT,
  option_b TEXT,
  option_c TEXT,
  option_d TEXT,
  option_e TEXT,
  correct_answer TEXT NOT NULL,       -- 'A', 'B', 'C', 'D', or 'E'
  explanation TEXT,
  topic TEXT,
  difficulty TEXT DEFAULT 'medium' CHECK (difficulty IN ('easy','medium','hard')),
  is_preview BOOLEAN DEFAULT FALSE,   -- visible without purchase
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ── Purchases / Unlocks ───────────────────────────────────────
CREATE TABLE purchases (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  bank_id UUID REFERENCES question_banks(id) ON DELETE CASCADE NOT NULL,
  amount_paid NUMERIC NOT NULL,       -- in kobo
  paystack_reference TEXT UNIQUE NOT NULL,
  paystack_status TEXT DEFAULT 'pending' CHECK (paystack_status IN ('pending','success','failed')),
  vendor_share NUMERIC,               -- 70% of amount_paid
  platform_share NUMERIC,             -- 30% of amount_paid
  imported_to_akili BOOLEAN DEFAULT FALSE,
  akili_project_id UUID,              -- if imported, which project
  purchased_at TIMESTAMPTZ DEFAULT NOW()
);

-- ── Reviews / Ratings ─────────────────────────────────────────
CREATE TABLE reviews (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  bank_id UUID REFERENCES question_banks(id) ON DELETE CASCADE NOT NULL,
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(bank_id, user_id)
);

-- ── Payout Requests (manual process) ─────────────────────────
CREATE TABLE payout_requests (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  vendor_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  amount NUMERIC NOT NULL,
  bank_name TEXT NOT NULL,
  account_number TEXT NOT NULL,
  account_name TEXT NOT NULL,
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending','processing','paid','rejected')),
  admin_note TEXT,
  requested_at TIMESTAMPTZ DEFAULT NOW(),
  processed_at TIMESTAMPTZ
);

-- ════════════════════════════════════════════════════════════════
-- AKILI TABLES
-- ════════════════════════════════════════════════════════════════

-- ── Projects (study workspaces) ───────────────────────────────
CREATE TABLE projects (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  subject TEXT,
  exam_type TEXT,
  source TEXT DEFAULT 'manual' CHECK (source IN ('manual','pastq','upload')),
  source_bank_id UUID REFERENCES question_banks(id),
  -- Project context (see supabase-project-context-migration.sql)
  education_level TEXT CHECK (education_level IS NULL OR education_level IN ('university','secondary')),
  exam_board TEXT,
  class_level TEXT,
  institution TEXT,
  department TEXT,
  course_code TEXT,
  study_year TEXT,
  study_goal TEXT CHECK (study_goal IS NULL OR study_goal IN ('exam_prep','coursework','self_study')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ── Project Documents ─────────────────────────────────────────
CREATE TABLE documents (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE NOT NULL,
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  name TEXT NOT NULL,
  content TEXT,
  chunks TEXT[],
  source_type TEXT DEFAULT 'upload',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ── Generated Courses ─────────────────────────────────────────
CREATE TABLE courses (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE NOT NULL,
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  subject TEXT,
  exam_type TEXT,
  modules JSONB NOT NULL DEFAULT '[]',
  topic_frequency JSONB DEFAULT '[]',   -- analysis from PastQ questions
  predicted_topics JSONB DEFAULT '[]',  -- AI exam predictions
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ── Course Progress ───────────────────────────────────────────
CREATE TABLE course_progress (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  course_id UUID REFERENCES courses(id) ON DELETE CASCADE NOT NULL,
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  completed_lessons TEXT[] DEFAULT '{}',
  quiz_scores JSONB DEFAULT '{}',
  last_accessed_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(course_id, user_id)
);

-- ── Quiz / Exam Attempts ──────────────────────────────────────
CREATE TABLE exam_attempts (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE NOT NULL,
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  type TEXT DEFAULT 'quiz' CHECK (type IN ('quiz','exam','practice')),
  questions JSONB NOT NULL,
  answers JSONB NOT NULL DEFAULT '{}',
  score INTEGER,
  total INTEGER,
  analysis JSONB,
  time_taken_seconds INTEGER,
  completed_at TIMESTAMPTZ DEFAULT NOW()
);

-- ── Flashcards ────────────────────────────────────────────────
CREATE TABLE flashcards (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE NOT NULL,
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  concept TEXT NOT NULL,
  mnemonic TEXT,
  explanation TEXT,
  style TEXT DEFAULT 'story',
  review_count INTEGER DEFAULT 0,
  next_review_at TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ── AI Usage Quota ────────────────────────────────────────────
CREATE TABLE ai_usage (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  usage_date DATE NOT NULL DEFAULT CURRENT_DATE,
  count INTEGER DEFAULT 1,
  UNIQUE(user_id, usage_date)
);

-- ════════════════════════════════════════════════════════════════
-- ROW LEVEL SECURITY
-- ════════════════════════════════════════════════════════════════

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE question_banks ENABLE ROW LEVEL SECURITY;
ALTER TABLE questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE payout_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE exam_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE flashcards ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_usage ENABLE ROW LEVEL SECURITY;

-- Profiles
CREATE POLICY "profiles_own" ON profiles FOR ALL USING (auth.uid() = id);
CREATE POLICY "profiles_read_public" ON profiles FOR SELECT USING (true);

-- Question Banks — vendors manage, students see approved ones
CREATE POLICY "banks_vendor_all" ON question_banks FOR ALL USING (auth.uid() = vendor_id);
CREATE POLICY "banks_student_read" ON question_banks FOR SELECT USING (status = 'live');

-- Questions — preview visible to all, full content only to purchasers
CREATE POLICY "questions_vendor" ON questions FOR ALL USING (auth.uid() = vendor_id);
CREATE POLICY "questions_preview" ON questions FOR SELECT USING (is_preview = true);
CREATE POLICY "questions_purchased" ON questions FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM purchases p
    WHERE p.bank_id = questions.bank_id
    AND p.user_id = auth.uid()
    AND p.paystack_status = 'success'
  )
);

-- Purchases
CREATE POLICY "purchases_own" ON purchases FOR ALL USING (auth.uid() = user_id);

-- Reviews
CREATE POLICY "reviews_read" ON reviews FOR SELECT USING (true);
CREATE POLICY "reviews_own" ON reviews FOR ALL USING (auth.uid() = user_id);

-- Payouts
CREATE POLICY "payouts_vendor" ON payout_requests FOR ALL USING (auth.uid() = vendor_id);

-- Akili tables — user owns their own data
CREATE POLICY "projects_own" ON projects FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "documents_own" ON documents FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "courses_own" ON courses FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "progress_own" ON course_progress FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "attempts_own" ON exam_attempts FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "flashcards_own" ON flashcards FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "usage_own" ON ai_usage FOR ALL USING (auth.uid() = user_id);



-- ════════════════════════════════════════════════════════════════
-- AKILI ADAPTIVE LEARNING LAYER
-- ════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS learner_concepts (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE NOT NULL,
  concept TEXT NOT NULL,
  parent_concept TEXT,
  mastery_score NUMERIC NOT NULL DEFAULT 0.20 CHECK (mastery_score >= 0 AND mastery_score <= 1),
  confidence NUMERIC NOT NULL DEFAULT 0.20 CHECK (confidence >= 0 AND confidence <= 1),
  exposure_count INTEGER NOT NULL DEFAULT 0,
  correct_count INTEGER NOT NULL DEFAULT 0,
  incorrect_count INTEGER NOT NULL DEFAULT 0,
  consecutive_correct INTEGER NOT NULL DEFAULT 0,
  consecutive_incorrect INTEGER NOT NULL DEFAULT 0,
  difficulty_level TEXT NOT NULL DEFAULT 'foundational' CHECK (difficulty_level IN ('foundational','developing','intermediate','advanced')),
  learning_stage TEXT NOT NULL DEFAULT 'unseen' CHECK (learning_stage IN ('unseen','introduced','familiar','developing','proficient','mastered')),
  misconception TEXT,
  last_assessed_at TIMESTAMPTZ,
  last_practiced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, project_id, concept)
);

CREATE TABLE IF NOT EXISTS learning_evidence (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE NOT NULL,
  concept TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('chat','quiz','exam','lesson','practice','flashcard')),
  interaction_type TEXT NOT NULL,
  prompt TEXT,
  learner_response TEXT,
  correctness BOOLEAN,
  confidence NUMERIC CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
  difficulty TEXT,
  misconception TEXT,
  evidence TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS learner_concepts_project_idx ON learner_concepts(user_id, project_id);
CREATE INDEX IF NOT EXISTS learner_concepts_mastery_idx ON learner_concepts(user_id, project_id, mastery_score);
CREATE INDEX IF NOT EXISTS learning_evidence_project_idx ON learning_evidence(user_id, project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS learning_evidence_concept_idx ON learning_evidence(user_id, project_id, concept, created_at DESC);

ALTER TABLE learner_concepts ENABLE ROW LEVEL SECURITY;
ALTER TABLE learning_evidence ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "learner_concepts_own" ON learner_concepts;
CREATE POLICY "learner_concepts_own" ON learner_concepts
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "learning_evidence_own" ON learning_evidence;
CREATE POLICY "learning_evidence_own" ON learning_evidence
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION update_adaptive_concept(
  p_user_id UUID,
  p_project_id UUID,
  p_concept TEXT,
  p_correct BOOLEAN,
  p_misconception TEXT DEFAULT NULL,
  p_difficulty TEXT DEFAULT 'foundational'
) RETURNS learner_concepts AS $$
DECLARE
  r learner_concepts;
  old_score NUMERIC;
  new_score NUMERIC;
BEGIN
  IF auth.uid() IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  SELECT * INTO r FROM learner_concepts
  WHERE user_id = p_user_id AND project_id = p_project_id AND lower(concept) = lower(trim(p_concept))
  LIMIT 1;

  IF NOT FOUND THEN
    INSERT INTO learner_concepts (user_id, project_id, concept, mastery_score, confidence, exposure_count, correct_count, incorrect_count, consecutive_correct, consecutive_incorrect, difficulty_level, learning_stage, misconception, last_assessed_at, last_practiced_at)
    VALUES (p_user_id, p_project_id, trim(p_concept), CASE WHEN p_correct THEN 0.55 ELSE 0.15 END, 0.25, 1, CASE WHEN p_correct THEN 1 ELSE 0 END, CASE WHEN p_correct THEN 0 ELSE 1 END, CASE WHEN p_correct THEN 1 ELSE 0 END, CASE WHEN p_correct THEN 0 ELSE 1 END, COALESCE(p_difficulty, 'foundational'), CASE WHEN p_correct THEN 'familiar' ELSE 'introduced' END, p_misconception, NOW(), NOW())
    RETURNING * INTO r;
    RETURN r;
  END IF;

  old_score := r.mastery_score;
  IF p_correct THEN
    new_score := LEAST(1, old_score + (0.10 + LEAST(r.consecutive_correct, 3) * 0.025));
  ELSE
    new_score := GREATEST(0, old_score - 0.14);
  END IF;

  UPDATE learner_concepts SET
    mastery_score = new_score,
    confidence = LEAST(1, GREATEST(0, confidence + CASE WHEN p_correct THEN 0.08 ELSE -0.04 END)),
    exposure_count = exposure_count + 1,
    correct_count = correct_count + CASE WHEN p_correct THEN 1 ELSE 0 END,
    incorrect_count = incorrect_count + CASE WHEN p_correct THEN 0 ELSE 1 END,
    consecutive_correct = CASE WHEN p_correct THEN consecutive_correct + 1 ELSE 0 END,
    consecutive_incorrect = CASE WHEN p_correct THEN 0 ELSE consecutive_incorrect + 1 END,
    difficulty_level = COALESCE(NULLIF(p_difficulty, ''), difficulty_level),
    learning_stage = CASE
      WHEN new_score >= 0.85 THEN 'mastered'
      WHEN new_score >= 0.70 THEN 'proficient'
      WHEN new_score >= 0.45 THEN 'developing'
      WHEN exposure_count > 0 THEN 'familiar'
      ELSE 'introduced'
    END,
    misconception = COALESCE(NULLIF(p_misconception, ''), misconception),
    last_assessed_at = NOW(),
    last_practiced_at = NOW(),
    updated_at = NOW()
  WHERE id = r.id
  RETURNING * INTO r;

  RETURN r;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- ════════════════════════════════════════════════════════════════
-- FUNCTIONS & TRIGGERS
-- ════════════════════════════════════════════════════════════════

-- Auto-create profile on signup
CREATE OR REPLACE FUNCTION handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO profiles (id, full_name, email)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
    NEW.email
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION handle_new_user();

-- Update question bank rating when review added
CREATE OR REPLACE FUNCTION update_bank_rating()
RETURNS TRIGGER AS $$
BEGIN
  UPDATE question_banks SET
    rating = (SELECT AVG(rating) FROM reviews WHERE bank_id = NEW.bank_id),
    rating_count = (SELECT COUNT(*) FROM reviews WHERE bank_id = NEW.bank_id)
  WHERE id = NEW.bank_id;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE TRIGGER on_review_added
  AFTER INSERT OR UPDATE ON reviews
  FOR EACH ROW EXECUTE FUNCTION update_bank_rating();

-- Update vendor earnings on successful purchase
CREATE OR REPLACE FUNCTION handle_successful_purchase()
RETURNS TRIGGER AS $$
DECLARE
  vendor UUID;
  vendor_amount NUMERIC;
BEGIN
  IF NEW.paystack_status = 'success' AND OLD.paystack_status = 'pending' THEN
    SELECT vendor_id INTO vendor FROM question_banks WHERE id = NEW.bank_id;
    vendor_amount := NEW.amount_paid * 0.70;

    UPDATE profiles SET
      total_earnings = total_earnings + vendor_amount,
      pending_payout = pending_payout + vendor_amount
    WHERE id = vendor;

    UPDATE question_banks SET total_sales = total_sales + 1 WHERE id = NEW.bank_id;

    NEW.vendor_share := vendor_amount;
    NEW.platform_share := NEW.amount_paid * 0.30;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE TRIGGER on_purchase_success
  BEFORE UPDATE ON purchases
  FOR EACH ROW EXECUTE FUNCTION handle_successful_purchase();

-- ════════════════════════════════════════════════════════════════
-- SUPABASE STORAGE
-- ════════════════════════════════════════════════════════════════

-- Run in Supabase Dashboard → Storage → Create buckets:
-- 1. "question-banks" (private) — vendor uploaded PDFs/docs
-- 2. "akili-documents" (private) — student uploaded study materials
-- 3. "thumbnails" (public) — bank preview images

-- Storage policies (run in SQL Editor). Safe to re-run: each policy is dropped first.
INSERT INTO storage.buckets (id, name, public) VALUES
  ('question-banks', 'question-banks', false),
  ('akili-documents', 'akili-documents', false),
  ('thumbnails', 'thumbnails', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "vendors_upload_banks" ON storage.objects;
CREATE POLICY "vendors_upload_banks" ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'question-banks'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

DROP POLICY IF EXISTS "vendors_read_banks" ON storage.objects;
CREATE POLICY "vendors_read_banks" ON storage.objects
  FOR SELECT USING (
    bucket_id = 'question-banks'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

DROP POLICY IF EXISTS "students_read_purchased" ON storage.objects;
CREATE POLICY "students_read_purchased" ON storage.objects
  FOR SELECT USING (
    bucket_id = 'question-banks'
    AND EXISTS (
      SELECT 1 FROM purchases p
      JOIN question_banks b ON b.id = p.bank_id
      WHERE p.user_id = auth.uid()
      AND p.paystack_status = 'success'
      AND (storage.foldername(name))[1] = b.vendor_id::text
    )
  );

DROP POLICY IF EXISTS "akili_docs_own" ON storage.objects;
CREATE POLICY "akili_docs_own" ON storage.objects
  FOR ALL USING (
    bucket_id = 'akili-documents'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

DROP POLICY IF EXISTS "thumbnails_public_read" ON storage.objects;
CREATE POLICY "thumbnails_public_read" ON storage.objects
  FOR SELECT USING (bucket_id = 'thumbnails');

DROP POLICY IF EXISTS "vendors_upload_thumbnails" ON storage.objects;
CREATE POLICY "vendors_upload_thumbnails" ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'thumbnails'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );


-- ============================================================================
-- 0002_adaptive.sql
-- ============================================================================
-- ════════════════════════════════════════════════════════════════
-- AKILI ADAPTIVE LEARNING LAYER
-- ════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS learner_concepts (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE NOT NULL,
  concept TEXT NOT NULL,
  parent_concept TEXT,
  mastery_score NUMERIC NOT NULL DEFAULT 0.20 CHECK (mastery_score >= 0 AND mastery_score <= 1),
  confidence NUMERIC NOT NULL DEFAULT 0.20 CHECK (confidence >= 0 AND confidence <= 1),
  exposure_count INTEGER NOT NULL DEFAULT 0,
  correct_count INTEGER NOT NULL DEFAULT 0,
  incorrect_count INTEGER NOT NULL DEFAULT 0,
  consecutive_correct INTEGER NOT NULL DEFAULT 0,
  consecutive_incorrect INTEGER NOT NULL DEFAULT 0,
  difficulty_level TEXT NOT NULL DEFAULT 'foundational' CHECK (difficulty_level IN ('foundational','developing','intermediate','advanced')),
  learning_stage TEXT NOT NULL DEFAULT 'unseen' CHECK (learning_stage IN ('unseen','introduced','familiar','developing','proficient','mastered')),
  misconception TEXT,
  last_assessed_at TIMESTAMPTZ,
  last_practiced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, project_id, concept)
);

CREATE TABLE IF NOT EXISTS learning_evidence (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE NOT NULL,
  concept TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('chat','quiz','exam','lesson','practice','flashcard')),
  interaction_type TEXT NOT NULL,
  prompt TEXT,
  learner_response TEXT,
  correctness BOOLEAN,
  confidence NUMERIC CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
  difficulty TEXT,
  misconception TEXT,
  evidence TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS learner_concepts_project_idx ON learner_concepts(user_id, project_id);
CREATE INDEX IF NOT EXISTS learner_concepts_mastery_idx ON learner_concepts(user_id, project_id, mastery_score);
CREATE INDEX IF NOT EXISTS learning_evidence_project_idx ON learning_evidence(user_id, project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS learning_evidence_concept_idx ON learning_evidence(user_id, project_id, concept, created_at DESC);

ALTER TABLE learner_concepts ENABLE ROW LEVEL SECURITY;
ALTER TABLE learning_evidence ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "learner_concepts_own" ON learner_concepts;
CREATE POLICY "learner_concepts_own" ON learner_concepts
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "learning_evidence_own" ON learning_evidence;
CREATE POLICY "learning_evidence_own" ON learning_evidence
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION update_adaptive_concept(
  p_user_id UUID,
  p_project_id UUID,
  p_concept TEXT,
  p_correct BOOLEAN,
  p_misconception TEXT DEFAULT NULL,
  p_difficulty TEXT DEFAULT 'foundational'
) RETURNS learner_concepts AS $$
DECLARE
  r learner_concepts;
  old_score NUMERIC;
  new_score NUMERIC;
BEGIN
  IF auth.uid() IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  SELECT * INTO r FROM learner_concepts
  WHERE user_id = p_user_id AND project_id = p_project_id AND lower(concept) = lower(trim(p_concept))
  LIMIT 1;

  IF NOT FOUND THEN
    INSERT INTO learner_concepts (user_id, project_id, concept, mastery_score, confidence, exposure_count, correct_count, incorrect_count, consecutive_correct, consecutive_incorrect, difficulty_level, learning_stage, misconception, last_assessed_at, last_practiced_at)
    VALUES (p_user_id, p_project_id, trim(p_concept), CASE WHEN p_correct THEN 0.55 ELSE 0.15 END, 0.25, 1, CASE WHEN p_correct THEN 1 ELSE 0 END, CASE WHEN p_correct THEN 0 ELSE 1 END, CASE WHEN p_correct THEN 1 ELSE 0 END, CASE WHEN p_correct THEN 0 ELSE 1 END, COALESCE(p_difficulty, 'foundational'), CASE WHEN p_correct THEN 'familiar' ELSE 'introduced' END, p_misconception, NOW(), NOW())
    RETURNING * INTO r;
    RETURN r;
  END IF;

  old_score := r.mastery_score;
  IF p_correct THEN
    new_score := LEAST(1, old_score + (0.10 + LEAST(r.consecutive_correct, 3) * 0.025));
  ELSE
    new_score := GREATEST(0, old_score - 0.14);
  END IF;

  UPDATE learner_concepts SET
    mastery_score = new_score,
    confidence = LEAST(1, GREATEST(0, confidence + CASE WHEN p_correct THEN 0.08 ELSE -0.04 END)),
    exposure_count = exposure_count + 1,
    correct_count = correct_count + CASE WHEN p_correct THEN 1 ELSE 0 END,
    incorrect_count = incorrect_count + CASE WHEN p_correct THEN 0 ELSE 1 END,
    consecutive_correct = CASE WHEN p_correct THEN consecutive_correct + 1 ELSE 0 END,
    consecutive_incorrect = CASE WHEN p_correct THEN 0 ELSE consecutive_incorrect + 1 END,
    difficulty_level = COALESCE(NULLIF(p_difficulty, ''), difficulty_level),
    learning_stage = CASE
      WHEN new_score >= 0.85 THEN 'mastered'
      WHEN new_score >= 0.70 THEN 'proficient'
      WHEN new_score >= 0.45 THEN 'developing'
      WHEN exposure_count > 0 THEN 'familiar'
      ELSE 'introduced'
    END,
    misconception = COALESCE(NULLIF(p_misconception, ''), misconception),
    last_assessed_at = NOW(),
    last_practiced_at = NOW(),
    updated_at = NOW()
  WHERE id = r.id
  RETURNING * INTO r;

  RETURN r;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;
-- Akili enhancements: adaptive context, upload quotas, facts and optional provider settings.
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS region TEXT DEFAULT 'Nigeria';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS persona TEXT DEFAULT 'friendly';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS custom_agent_prompt TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS preferred_model TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS region_context JSONB DEFAULT '{}'::jsonb;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS preferred_language TEXT DEFAULT 'English';

CREATE TABLE IF NOT EXISTS ai_facts (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE NOT NULL,
  topic TEXT NOT NULL,
  fact_type TEXT NOT NULL DEFAULT 'scientific',
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE ai_facts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "ai_facts_own" ON ai_facts;
CREATE POLICY "ai_facts_own" ON ai_facts FOR ALL USING (auth.uid() = user_id);

-- Optional: tune per-user upload quota without changing application code.
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS max_documents INTEGER DEFAULT 20;

-- Notes used by the Materials workspace.
CREATE TABLE IF NOT EXISTS notes (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE NOT NULL,
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS notes_project_idx ON notes(user_id, project_id, created_at DESC);
ALTER TABLE notes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "notes_own" ON notes;
CREATE POLICY "notes_own" ON notes
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);


-- ============================================================================
-- 0003_notes.sql
-- ============================================================================
-- Akili personal notes enhancements.
-- Run this in Supabase SQL Editor after the existing schema/migrations.

ALTER TABLE notes ADD COLUMN IF NOT EXISTS title TEXT NOT NULL DEFAULT '';
ALTER TABLE notes ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS notes_user_updated_idx
  ON notes(user_id, project_id, updated_at DESC);

CREATE OR REPLACE FUNCTION update_notes_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS notes_updated_at ON notes;
CREATE TRIGGER notes_updated_at
BEFORE UPDATE ON notes
FOR EACH ROW EXECUTE FUNCTION update_notes_updated_at();

ALTER TABLE notes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "notes_own" ON notes;
CREATE POLICY "notes_own" ON notes
  FOR ALL USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);


-- ============================================================================
-- 0004_project_context.sql
-- ============================================================================
-- ════════════════════════════════════════════════════════════════
-- AKILI: PROJECT CONTEXT (University vs Secondary / O-Level)
-- Run once in the Supabase SQL Editor, after the existing schema and migrations.
-- Safe to re-run.
-- ════════════════════════════════════════════════════════════════

ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS education_level TEXT,
  ADD COLUMN IF NOT EXISTS exam_board      TEXT,
  ADD COLUMN IF NOT EXISTS class_level     TEXT,
  ADD COLUMN IF NOT EXISTS institution     TEXT,
  ADD COLUMN IF NOT EXISTS department      TEXT,
  ADD COLUMN IF NOT EXISTS course_code     TEXT,
  ADD COLUMN IF NOT EXISTS study_year      TEXT,
  ADD COLUMN IF NOT EXISTS study_goal      TEXT;

ALTER TABLE projects DROP CONSTRAINT IF EXISTS projects_education_level_check;
ALTER TABLE projects ADD CONSTRAINT projects_education_level_check
  CHECK (education_level IS NULL OR education_level IN ('university', 'secondary'));

ALTER TABLE projects DROP CONSTRAINT IF EXISTS projects_study_goal_check;
ALTER TABLE projects ADD CONSTRAINT projects_study_goal_check
  CHECK (study_goal IS NULL OR study_goal IN ('exam_prep', 'coursework', 'self_study'));

-- Backfill existing rows from the old free-text exam_type.
-- Secondary exams
UPDATE projects
SET education_level = 'secondary',
    exam_board = CASE UPPER(exam_type)
      WHEN 'WAEC'      THEN 'WAEC'
      WHEN 'WASSCE'    THEN 'WAEC'
      WHEN 'NECO'      THEN 'NECO'
      WHEN 'JAMB'      THEN 'JAMB'
      WHEN 'UTME'      THEN 'JAMB'
      WHEN 'POST-UTME' THEN 'JAMB'
      WHEN 'KCSE'      THEN 'KCSE'
      WHEN 'GCE'       THEN 'GCE'
      WHEN 'IGCSE'     THEN 'IGCSE'
      ELSE 'SCHOOL'
    END
WHERE education_level IS NULL
  AND UPPER(COALESCE(exam_type, '')) IN ('WAEC','WASSCE','NECO','JAMB','UTME','POST-UTME','KCSE','BECE','GCE','IGCSE');

-- University / self-study / professional
UPDATE projects
SET education_level = 'university'
WHERE education_level IS NULL
  AND (exam_type IS NULL OR exam_type IN ('University / Self-study', 'Professional / Certification', 'UNIVERSITY'));

-- Anything else (for example an old "OTHER") stays NULL; the app treats it as university.

CREATE INDEX IF NOT EXISTS projects_user_level_idx ON projects(user_id, education_level);


-- ============================================================================
-- 0005_security_hardening.sql
-- ============================================================================
-- AKILI SECURITY HARDENING
-- Safe to run after the original schema + adaptive migrations.
-- Fixes Supabase linter warnings without breaking the app's intended behavior.

-- 1) Public thumbnail buckets do not need a SELECT policy.
-- Public object URLs are served by Storage itself; a broad SELECT policy
-- unnecessarily permits object listing through the storage API.
DROP POLICY IF EXISTS "thumbnails_public_read" ON storage.objects;
DROP POLICY IF EXISTS "thumbnails_public_object_read" ON storage.objects;

-- 2) Harden SECURITY DEFINER functions and remove direct RPC access from
-- anonymous/signed-in roles unless the function is explicitly an application RPC.
DO $$
DECLARE
  f RECORD;
BEGIN
  FOR f IN
    SELECT p.oid,
           n.nspname AS schema_name,
           p.proname,
           pg_get_function_identity_arguments(p.oid) AS args,
           p.prosecdef
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'handle_new_user',
        'update_bank_rating',
        'handle_successful_purchase',
        'rls_auto_enable',
        'update_adaptive_concept'
      )
  LOOP
    -- SECURITY DEFINER functions use a fixed search path so a caller cannot
    -- redirect unqualified object names through a hostile schema/temp object.
    IF f.prosecdef THEN
      EXECUTE format(
        'ALTER FUNCTION %I.%I(%s) SET search_path = public, pg_temp',
        f.schema_name, f.proname, f.args
      );
    END IF;

    -- Revoke inherited/default RPC execution.
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %I.%I(%s) FROM PUBLIC', f.schema_name, f.proname, f.args);
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %I.%I(%s) FROM anon', f.schema_name, f.proname, f.args);
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %I.%I(%s) FROM authenticated', f.schema_name, f.proname, f.args);
  END LOOP;

  -- update_adaptive_concept is the only one intentionally called by the app.
  -- Grant authenticated users access to every overload so this migration also
  -- handles databases where an earlier version used a slightly different signature.
  FOR f IN
    SELECT p.oid,
           n.nspname AS schema_name,
           p.proname,
           pg_get_function_identity_arguments(p.oid) AS args
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'update_adaptive_concept'
  LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %I.%I(%s) TO authenticated', f.schema_name, f.proname, f.args);
  END LOOP;
END $$;

-- 3) Defense in depth: replace the canonical adaptive RPC with a version that
-- also verifies project ownership. Any older overloads remain revoked above.
CREATE OR REPLACE FUNCTION public.update_adaptive_concept(
  p_user_id UUID,
  p_project_id UUID,
  p_concept TEXT,
  p_correct BOOLEAN,
  p_misconception TEXT DEFAULT NULL,
  p_difficulty TEXT DEFAULT 'foundational'
) RETURNS public.learner_concepts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $body$
DECLARE
  r public.learner_concepts;
  old_score NUMERIC;
  new_score NUMERIC;
  project_owner UUID;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  SELECT user_id INTO project_owner
  FROM public.projects
  WHERE id = p_project_id;

  IF project_owner IS NULL OR project_owner IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Project not owned by current user';
  END IF;

  SELECT * INTO r
  FROM public.learner_concepts
  WHERE user_id = p_user_id
    AND project_id = p_project_id
    AND lower(concept) = lower(trim(p_concept))
  LIMIT 1;

  IF NOT FOUND THEN
    INSERT INTO public.learner_concepts (
      user_id, project_id, concept, mastery_score, confidence,
      exposure_count, correct_count, incorrect_count,
      consecutive_correct, consecutive_incorrect,
      difficulty_level, learning_stage, misconception,
      last_assessed_at, last_practiced_at
    ) VALUES (
      p_user_id, p_project_id, trim(p_concept),
      CASE WHEN p_correct THEN 0.55 ELSE 0.15 END,
      0.25, 1,
      CASE WHEN p_correct THEN 1 ELSE 0 END,
      CASE WHEN p_correct THEN 0 ELSE 1 END,
      CASE WHEN p_correct THEN 1 ELSE 0 END,
      CASE WHEN p_correct THEN 0 ELSE 1 END,
      COALESCE(NULLIF(p_difficulty, ''), 'foundational'),
      CASE WHEN p_correct THEN 'familiar' ELSE 'introduced' END,
      p_misconception, NOW(), NOW()
    ) RETURNING * INTO r;
    RETURN r;
  END IF;

  old_score := r.mastery_score;
  IF p_correct THEN
    new_score := LEAST(1, old_score + (0.10 + LEAST(r.consecutive_correct, 3) * 0.025));
  ELSE
    new_score := GREATEST(0, old_score - 0.14);
  END IF;

  UPDATE public.learner_concepts SET
    mastery_score = new_score,
    confidence = LEAST(1, GREATEST(0, confidence + CASE WHEN p_correct THEN 0.08 ELSE -0.04 END)),
    exposure_count = exposure_count + 1,
    correct_count = correct_count + CASE WHEN p_correct THEN 1 ELSE 0 END,
    incorrect_count = incorrect_count + CASE WHEN p_correct THEN 0 ELSE 1 END,
    consecutive_correct = CASE WHEN p_correct THEN consecutive_correct + 1 ELSE 0 END,
    consecutive_incorrect = CASE WHEN p_correct THEN 0 ELSE consecutive_incorrect + 1 END,
    difficulty_level = COALESCE(NULLIF(p_difficulty, ''), difficulty_level),
    learning_stage = CASE
      WHEN new_score >= 0.85 THEN 'mastered'
      WHEN new_score >= 0.70 THEN 'proficient'
      WHEN new_score >= 0.45 THEN 'developing'
      WHEN exposure_count > 0 THEN 'familiar'
      ELSE 'introduced'
    END,
    misconception = COALESCE(NULLIF(p_misconception, ''), misconception),
    last_assessed_at = NOW(),
    last_practiced_at = NOW(),
    updated_at = NOW()
  WHERE id = r.id
  RETURNING * INTO r;

  RETURN r;
END;
$body$;

GRANT EXECUTE ON FUNCTION public.update_adaptive_concept(uuid, uuid, text, boolean, text, text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.update_adaptive_concept(uuid, uuid, text, boolean, text, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.update_adaptive_concept(uuid, uuid, text, boolean, text, text) FROM PUBLIC;


-- ============================================================================
-- 0006_ai_usage_atomic.sql
-- ============================================================================
-- Atomic daily AI quota.
-- The old route read the counter, then wrote read+1, so concurrent requests could
-- undercount. This does the check and the increment in one statement.
-- Returns the new count, or -1 when the limit for that day is already reached.
-- Called only by the server with the service role key.

CREATE OR REPLACE FUNCTION public.increment_ai_usage(p_user UUID, p_date DATE, p_limit INTEGER)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  new_count INTEGER;
BEGIN
  INSERT INTO ai_usage (user_id, usage_date, count)
  VALUES (p_user, p_date, 1)
  ON CONFLICT (user_id, usage_date)
  DO UPDATE SET count = ai_usage.count + 1
  WHERE ai_usage.count < p_limit
  RETURNING count INTO new_count;

  RETURN COALESCE(new_count, -1);
END;
$$;

REVOKE ALL ON FUNCTION public.increment_ai_usage(UUID, DATE, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_ai_usage(UUID, DATE, INTEGER) TO service_role;


-- ============================================================================
-- 0007_study_artifacts.sql
-- ============================================================================
-- Generated study material per project: study guides and slide decks now; mind maps,
-- knowledge graphs and concept battles later (the kind list is ready for them).
-- One generic table instead of one per feature. Content is JSONB, validated by the app.

CREATE TABLE IF NOT EXISTS study_artifacts (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE NOT NULL,
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('study_guide', 'slide_deck', 'mind_map', 'knowledge_graph', 'concept_battle')),
  title TEXT NOT NULL,
  content JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS study_artifacts_project_idx
  ON study_artifacts (user_id, project_id, kind, created_at DESC);

ALTER TABLE study_artifacts ENABLE ROW LEVEL SECURITY;

-- Own rows only. An insert must also point at one of the user's own projects.
DROP POLICY IF EXISTS "study_artifacts_select_own" ON study_artifacts;
CREATE POLICY "study_artifacts_select_own" ON study_artifacts
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "study_artifacts_insert_own" ON study_artifacts;
CREATE POLICY "study_artifacts_insert_own" ON study_artifacts
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM projects p WHERE p.id = project_id AND p.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "study_artifacts_update_own" ON study_artifacts;
CREATE POLICY "study_artifacts_update_own" ON study_artifacts
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "study_artifacts_delete_own" ON study_artifacts;
CREATE POLICY "study_artifacts_delete_own" ON study_artifacts
  FOR DELETE USING (auth.uid() = user_id);


-- ============================================================================
-- 0008_infographic_kind.sql
-- ============================================================================
-- Allow one-page infographics in study_artifacts.
ALTER TABLE study_artifacts DROP CONSTRAINT IF EXISTS study_artifacts_kind_check;
ALTER TABLE study_artifacts ADD CONSTRAINT study_artifacts_kind_check
  CHECK (kind IN ('study_guide', 'slide_deck', 'mind_map', 'knowledge_graph', 'concept_battle', 'infographic'));


-- ============================================================================
-- 0009_push_reminders.sql
-- ============================================================================
-- Push reminders: where to send (push_subscriptions) and when (profile columns).
-- Sending is done by the server with the service role; clients can only read and remove their own rows.

ALTER TABLE profiles ADD COLUMN IF NOT EXISTS reminders_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS reminder_hour SMALLINT NOT NULL DEFAULT 18 CHECK (reminder_hour BETWEEN 0 AND 23);
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS reminder_tz TEXT NOT NULL DEFAULT 'Africa/Lagos';
-- The local calendar day of the last reminder, so one is sent per day at most.
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS last_reminder_on DATE;

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  failure_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_success_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON push_subscriptions (user_id);
CREATE INDEX IF NOT EXISTS profiles_reminders_idx ON profiles (reminder_hour) WHERE reminders_enabled;

ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "push_subscriptions_select_own" ON push_subscriptions;
CREATE POLICY "push_subscriptions_select_own" ON push_subscriptions FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "push_subscriptions_delete_own" ON push_subscriptions;
CREATE POLICY "push_subscriptions_delete_own" ON push_subscriptions FOR DELETE USING (auth.uid() = user_id);
-- No insert or update policy on purpose: subscriptions are stored by /api/push/subscribe after validation.


-- ============================================================================
-- 0010_study_plans.sql
-- ============================================================================
-- Study planner: one plan per learner per project. The plan itself is JSON built by lib/study-plan.ts.
CREATE TABLE IF NOT EXISTS study_plans (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE NOT NULL,
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  exam_date DATE NOT NULL,
  minutes_per_day SMALLINT NOT NULL CHECK (minutes_per_day BETWEEN 15 AND 480),
  days_off SMALLINT[] NOT NULL DEFAULT '{}',
  plan JSONB NOT NULL,
  done_task_ids TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (project_id, user_id)
);

ALTER TABLE study_plans ENABLE ROW LEVEL SECURITY;

-- Owner only, and the project must also be the owner's.
CREATE POLICY "plans_own" ON study_plans FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id AND EXISTS (SELECT 1 FROM projects p WHERE p.id = project_id AND p.user_id = auth.uid()));


-- ============================================================================
-- 0011_courses_updated_at.sql
-- ============================================================================
-- 0011: courses (and course_progress) updated_at
--
-- Symptom: saving a course module fails with
--   42703 record "new" has no field "updated_at"
-- That means the database has an "update updated_at" trigger on `courses` (it is not created by migrations 0001-0010,
-- so it was added by hand or by a dashboard tool) but the table has no such column. Adding the column makes the
-- existing trigger work. Safe to run more than once; changes no existing data.

ALTER TABLE courses ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE course_progress ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- To see which triggers exist on these tables (optional):
--   SELECT event_object_table AS tbl, trigger_name, action_statement
--   FROM information_schema.triggers
--   WHERE event_object_table IN ('courses', 'course_progress');


-- ============================================================================
-- 0012_plans.sql
-- ============================================================================
-- 0012: plans, subscriptions and an admin audit log
--
-- plans          one row per plan ('free', 'pro'). Prices, limits and features are DATA, edited by an admin in the app
--                (/admin/plans), so a price change needs no deploy. Prices are in kobo (1 naira = 100 kobo), like PastQ.
-- subscriptions  who is on which plan, and until when. Written only by the server (admin grant now, payment webhook later).
-- plan_audit     who changed what, and when.
--
-- Safe to run more than once. Run after 0001-0011.

CREATE TABLE IF NOT EXISTS plans (
  id          TEXT PRIMARY KEY CHECK (id IN ('free', 'pro')),
  name        TEXT NOT NULL,
  price_kobo  INTEGER CHECK (price_kobo IS NULL OR price_kobo >= 0),   -- NULL = price not set yet
  currency    TEXT NOT NULL DEFAULT 'NGN',
  "interval"  TEXT NOT NULL DEFAULT 'month' CHECK ("interval" IN ('month')),
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  features    TEXT[] NOT NULL DEFAULT '{}',
  limits      JSONB NOT NULL DEFAULT '{}',
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS subscriptions (
  user_id             UUID PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  plan_id             TEXT NOT NULL REFERENCES plans(id),
  status              TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
  current_period_end  TIMESTAMPTZ,                 -- NULL = no end date
  source              TEXT NOT NULL DEFAULT 'admin' CHECK (source IN ('admin', 'paystack', 'trial')),
  updated_by          UUID,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS plan_audit (
  id          UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  actor_id    UUID,
  action      TEXT NOT NULL,
  target      TEXT NOT NULL,
  detail      JSONB NOT NULL DEFAULT '{}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE plan_audit ENABLE ROW LEVEL SECURITY;

-- Anyone may read the active plans (prices can be shown before sign-in). Nobody but the server may change them.
DROP POLICY IF EXISTS "plans_read" ON plans;
CREATE POLICY "plans_read" ON plans FOR SELECT USING (active = TRUE);
-- A learner may read only their own subscription. No insert/update/delete policy: writes go through the server (service role).
DROP POLICY IF EXISTS "subscriptions_own_read" ON subscriptions;
CREATE POLICY "subscriptions_own_read" ON subscriptions FOR SELECT USING (auth.uid() = user_id);
-- plan_audit has no policies: only the service role can read or write it.

INSERT INTO plans (id, name, price_kobo, features, limits) VALUES
  ('free', 'Free', 0, '{}',
    '{"daily_ai":20,"course_material_chars":30000,"max_projects":5,"daily_image_generations":0,"daily_visual_plans":10}'),
  ('pro', 'Pro', NULL,
    '{hourly_reminders,cloud_tts,image_generation,video_export,search_grounding,long_materials,deep_courses}',
    '{"daily_ai":200,"course_material_chars":150000,"max_projects":null,"daily_image_generations":20,"daily_visual_plans":100}')
ON CONFLICT (id) DO NOTHING;


-- ============================================================================
-- 0013_feedback.sql
-- ============================================================================
-- 0013: learner feedback and ratings
--
-- One table for both: a written message (kind general / bug / idea) or a quick rating (kind rating, 1 = not helpful, 5 = helpful).
-- `context` says where it came from (e.g. 'lesson', 'quiz', 'app'); `ref` is an optional id such as a lesson id (never lesson text).
-- Rows are written only by the server (service role) after validation and rate limiting. Learners can read their own.
-- Admins read everything through /admin/feedback. Safe to run more than once. Run after 0012.

CREATE TABLE IF NOT EXISTS feedback (
  id          UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  user_id     UUID REFERENCES profiles(id) ON DELETE SET NULL,   -- feedback is kept if the account is deleted
  kind        TEXT NOT NULL CHECK (kind IN ('general', 'bug', 'idea', 'rating')),
  rating      SMALLINT CHECK (rating BETWEEN 1 AND 5),
  message     TEXT CHECK (message IS NULL OR char_length(message) <= 2000),
  context     TEXT NOT NULL DEFAULT 'app',
  ref         TEXT,
  page        TEXT,
  plan_id     TEXT,
  status      TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'read', 'done')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS feedback_created_idx ON feedback (created_at DESC);
CREATE INDEX IF NOT EXISTS feedback_user_idx ON feedback (user_id, created_at DESC);

ALTER TABLE feedback ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "feedback_own_read" ON feedback;
CREATE POLICY "feedback_own_read" ON feedback FOR SELECT USING (auth.uid() = user_id);
-- No insert/update/delete policy: only the server writes.


-- ============================================================================
-- 0014_custom_tutor_style_and_region.sql
-- ============================================================================
-- 0014: custom tutor style (Pro) and a global default region
--
-- custom_tutor_style  the learner's own description of how the tutor should teach (max 300 characters).
--                     Used only while their plan includes the 'custom_tutor_style' feature (checked on the server).
-- plans               adds the feature to the Pro plan (an admin can remove it in /admin/plans).
-- region              new accounts default to 'Other' (neutral examples) until the learner chooses a country.
-- Safe to run more than once. Run after 0013.

ALTER TABLE profiles ADD COLUMN IF NOT EXISTS custom_tutor_style TEXT CHECK (custom_tutor_style IS NULL OR char_length(custom_tutor_style) <= 300);

UPDATE plans SET features = array_append(features, 'custom_tutor_style')
WHERE id = 'pro' AND NOT ('custom_tutor_style' = ANY(features));

ALTER TABLE profiles ALTER COLUMN region SET DEFAULT 'Other';


-- ============================================================================
-- 0015_figures.sql
-- ============================================================================
-- 0015: figures saved from a learner's own materials
--
-- A learner picks pictures found inside a PDF, slide deck or Word file they uploaded. Each is saved as a small image in a
-- PRIVATE storage bucket and described by one row here. Nothing is public: the server hands out short-lived links.
-- Rows are written only by the server (service role) after checks on plan limit, file type and size.
-- plans: adds a 'max_figures' limit (Free 10, Pro 200), editable in /admin/plans.
-- Safe to run more than once. Run after 0014.

CREATE TABLE IF NOT EXISTS figures (
  id            UUID PRIMARY KEY,
  user_id       UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  project_id    UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  storage_path  TEXT NOT NULL UNIQUE,
  source_name   TEXT,
  page          INTEGER,
  caption       TEXT CHECK (caption IS NULL OR char_length(caption) <= 300),
  bytes         INTEGER NOT NULL CHECK (bytes > 0 AND bytes <= 500000),
  explanation   JSONB,
  explained_at  TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS figures_project_idx ON figures (project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS figures_user_idx ON figures (user_id);

ALTER TABLE figures ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "figures_own_read" ON figures;
CREATE POLICY "figures_own_read" ON figures FOR SELECT USING (auth.uid() = user_id);
-- No insert/update/delete policy: only the server writes.

-- Private bucket, no policies: nobody can read or write it directly with a normal key.
INSERT INTO storage.buckets (id, name, public) VALUES ('figures', 'figures', FALSE) ON CONFLICT (id) DO NOTHING;

UPDATE plans SET limits = limits || '{"max_figures": 10}'::jsonb  WHERE id = 'free' AND NOT (limits ? 'max_figures');
UPDATE plans SET limits = limits || '{"max_figures": 200}'::jsonb WHERE id = 'pro'  AND NOT (limits ? 'max_figures');


-- ============================================================================
-- 0016_large_uploads.sql
-- ============================================================================
-- Large uploads: files over ~4 MB go from the browser straight to a temporary private bucket (Vercel limits request
-- bodies to 4.5 MB), are read by the server, then deleted. Nothing is kept in this bucket.
-- Also adds a plan limit 'max_file_mb' (Free 10, Pro 25), editable in /admin/plans.

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('uploads-temp', 'uploads-temp', FALSE, 52428800)
ON CONFLICT (id) DO NOTHING;

UPDATE plans SET limits = limits || '{"max_file_mb": 10}'::jsonb WHERE id = 'free' AND NOT (limits ? 'max_file_mb');
UPDATE plans SET limits = limits || '{"max_file_mb": 25}'::jsonb WHERE id = 'pro'  AND NOT (limits ? 'max_file_mb');


-- ============================================================================
-- 0017_whole_material_courses.sql
-- ============================================================================
-- Courses now read every uploaded file by topic (and can be extended from the parts not yet used), so the old
-- "pages read" limit becomes a generous safety bound instead of a cut-off after ~17 pages.
-- Only rows still at the old defaults are changed; limits an admin edited are left alone.
UPDATE plans SET limits = jsonb_set(limits, '{course_material_chars}', '400000') WHERE id = 'free' AND (limits->>'course_material_chars')::int = 30000;
UPDATE plans SET limits = jsonb_set(limits, '{course_material_chars}', '1000000') WHERE id = 'pro'  AND (limits->>'course_material_chars')::int = 150000;


-- ============================================================================
-- 0018_chat_history.sql
-- ============================================================================
-- 0018: Ask AI keeps its conversation per project (and the questions under each lesson), so it is still there after a refresh.
-- Each row is one message. A learner can read, add and delete only their own rows (same rule as notes).
-- Safe to run more than once. Run after 0017.

CREATE TABLE IF NOT EXISTS chat_messages (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  project_id  UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  lesson_id   TEXT,  -- NULL = the project's Ask AI chat; otherwise the lesson the question was asked under
  role        TEXT NOT NULL CHECK (role IN ('user', 'ai')),
  content     TEXT NOT NULL CHECK (char_length(content) BETWEEN 1 AND 30000),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS chat_messages_project_idx ON chat_messages (user_id, project_id, created_at DESC);

-- Already ran an earlier 0018 without lesson questions? Running this file again adds the column.
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS lesson_id TEXT;
CREATE INDEX IF NOT EXISTS chat_messages_lesson_idx ON chat_messages (user_id, project_id, lesson_id, created_at DESC);

ALTER TABLE chat_messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "chat_messages_own" ON chat_messages;
CREATE POLICY "chat_messages_own" ON chat_messages FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);


-- ============================================================================
-- 0019_study_groups.sql
-- ============================================================================
-- 0019: Study groups. A learner starts a group from one of their projects and invites classmates with a code.
-- Joining gives each classmate their OWN COPY of the project (materials and course), so quizzes, flashcards and progress stay private.
-- The group adds a members list and a discussion (general, and under each lesson). Safe to run more than once. Run after 0018.

-- The base schema creates the tables this file references. Fail with a useful message on an empty database.
DO $$ BEGIN
  IF to_regclass('public.profiles') IS NULL OR to_regclass('public.projects') IS NULL THEN
    RAISE EXCEPTION 'profiles/projects are missing. Run 0001_schema.sql and the earlier migrations before 0019_study_groups.sql.';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS study_groups (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id     UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  project_id   UUID NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
  name         TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 60),
  invite_code  TEXT NOT NULL UNIQUE,
  invites_open BOOLEAN NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS group_members (
  group_id     UUID NOT NULL REFERENCES study_groups(id) ON DELETE CASCADE,
  user_id      UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  project_id   UUID REFERENCES projects(id) ON DELETE SET NULL,   -- this member's own copy
  role         TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
  display_name TEXT NOT NULL DEFAULT 'Student',                   -- first name only; nothing else about a member is shown to the group
  joined_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (group_id, user_id)
);

CREATE TABLE IF NOT EXISTS group_messages (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id     UUID NOT NULL REFERENCES study_groups(id) ON DELETE CASCADE,
  lesson_id    TEXT,                                              -- NULL = general discussion
  user_id      UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL DEFAULT 'Student',
  content      TEXT NOT NULL CHECK (char_length(content) BETWEEN 1 AND 2000),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS group_messages_idx ON group_messages (group_id, lesson_id, created_at DESC);
CREATE INDEX IF NOT EXISTS group_members_user_idx ON group_members (user_id);

ALTER TABLE projects ADD COLUMN IF NOT EXISTS group_id UUID REFERENCES study_groups(id) ON DELETE SET NULL;

-- Membership test used by the read rules. SECURITY DEFINER so the rules do not call themselves.
CREATE OR REPLACE FUNCTION is_group_member(gid UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM group_members WHERE group_id = gid AND user_id = auth.uid())
$$;

ALTER TABLE study_groups   ENABLE ROW LEVEL SECURITY;
ALTER TABLE group_members  ENABLE ROW LEVEL SECURITY;
ALTER TABLE group_messages ENABLE ROW LEVEL SECURITY;

-- Members can READ their group. Every write goes through the server (service role), which checks membership, limits and message size.
DROP POLICY IF EXISTS "study_groups_read"   ON study_groups;
DROP POLICY IF EXISTS "group_members_read"  ON group_members;
DROP POLICY IF EXISTS "group_messages_read" ON group_messages;
CREATE POLICY "study_groups_read"   ON study_groups   FOR SELECT USING (is_group_member(id));
CREATE POLICY "group_members_read"  ON group_members  FOR SELECT USING (is_group_member(group_id));
CREATE POLICY "group_messages_read" ON group_messages FOR SELECT USING (is_group_member(group_id));


-- ============================================================================
-- 0020_group_moderation.sql
-- ============================================================================
-- 0020: study groups, part 2. Unread tracking, optional push alerts, reports and blocking, and live (real-time) messages.
-- Safe to run more than once. Run after 0019. As in 0019, the browser may only READ; every write goes through /api/groups/*.

-- This file extends the tables 0019 creates.
DO $$ BEGIN
  IF to_regclass('public.group_messages') IS NULL THEN
    RAISE EXCEPTION 'group_messages is missing. Run 0019_study_groups.sql before 0020_group_moderation.sql.';
  END IF;
END $$;

-- What each member has read, per thread ('' = the general discussion, otherwise the lesson id). Drives the unread badge.
CREATE TABLE IF NOT EXISTS group_reads (
  group_id     UUID NOT NULL REFERENCES study_groups(id) ON DELETE CASCADE,
  user_id      UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  thread       TEXT NOT NULL DEFAULT '',
  last_read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (group_id, user_id, thread)
);

-- Per-member alert settings: muted, and when the last push alert went out (at most one every few minutes per group).
CREATE TABLE IF NOT EXISTS group_notify (
  group_id       UUID NOT NULL REFERENCES study_groups(id) ON DELETE CASCADE,
  user_id        UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  muted          BOOLEAN NOT NULL DEFAULT FALSE,
  last_pushed_at TIMESTAMPTZ,
  PRIMARY KEY (group_id, user_id)
);

-- A member's report about a message. The text is copied so the owner can still judge it after the author deletes it.
CREATE TABLE IF NOT EXISTS group_reports (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id         UUID NOT NULL REFERENCES study_groups(id) ON DELETE CASCADE,
  message_id       UUID REFERENCES group_messages(id) ON DELETE SET NULL,
  reporter_id      UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  reported_user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  reported_name    TEXT NOT NULL DEFAULT 'Student',
  snapshot         TEXT NOT NULL CHECK (char_length(snapshot) BETWEEN 1 AND 2000),
  reason           TEXT NOT NULL DEFAULT 'other' CHECK (reason IN ('spam', 'abuse', 'off_topic', 'other')),
  status           TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (message_id, reporter_id)
);
CREATE INDEX IF NOT EXISTS group_reports_open_idx ON group_reports (group_id, status, created_at DESC);

-- People the owner removed AND blocked: the invite code does not work for them.
CREATE TABLE IF NOT EXISTS group_bans (
  group_id     UUID NOT NULL REFERENCES study_groups(id) ON DELETE CASCADE,
  user_id      UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL DEFAULT 'Student',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (group_id, user_id)
);

CREATE OR REPLACE FUNCTION is_group_owner(gid UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM study_groups WHERE id = gid AND owner_id = auth.uid())
$$;

ALTER TABLE group_reads   ENABLE ROW LEVEL SECURITY;
ALTER TABLE group_notify  ENABLE ROW LEVEL SECURITY;
ALTER TABLE group_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE group_bans    ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "group_reads_own"    ON group_reads;
DROP POLICY IF EXISTS "group_notify_own"   ON group_notify;
DROP POLICY IF EXISTS "group_reports_owner" ON group_reports;
DROP POLICY IF EXISTS "group_bans_owner"   ON group_bans;
CREATE POLICY "group_reads_own"     ON group_reads   FOR SELECT USING (user_id = auth.uid());
CREATE POLICY "group_notify_own"    ON group_notify  FOR SELECT USING (user_id = auth.uid());
CREATE POLICY "group_reports_owner" ON group_reports FOR SELECT USING (is_group_owner(group_id));
CREATE POLICY "group_bans_owner"    ON group_bans    FOR SELECT USING (is_group_owner(group_id));

-- Live messages. Supabase Realtime only sends a row to someone the read rule on group_messages allows (members of that group).
-- Skipped quietly on a database that has no realtime publication.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE group_messages;
    EXCEPTION WHEN duplicate_object THEN NULL; END;
  END IF;
END $$;


-- ============================================================================
-- 0023_group_voice_and_seen.sql
-- ============================================================================
-- 0023: study groups, part 3. Seen receipts (read cursors) and voice notes.
-- Safe to run more than once. Run after 0019 and 0020.
-- As in 0019/0020, the browser may only READ group rows; every write still goes through /api/groups/*.

-- These columns extend the table created by 0019. Fail with a useful message (instead of "relation does not
-- exist") if the group migrations have not been applied to THIS database yet.
DO $$ BEGIN
  IF to_regclass('public.group_messages') IS NULL THEN
    RAISE EXCEPTION 'group_messages is missing. Run 0019_study_groups.sql, then 0020_group_moderation.sql, then this file.';
  END IF;
END $$;

-- ── Voice notes ─────────────────────────────────────────────────────────────
-- A message is either text (the original kind) or a recorded voice note. For a voice note the audio lives in the
-- private group-voice bucket and content holds a short label ("Voice note") so existing reports/snapshots stay valid.
ALTER TABLE public.group_messages ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'text';
ALTER TABLE public.group_messages ADD COLUMN IF NOT EXISTS audio_path TEXT;
ALTER TABLE public.group_messages ADD COLUMN IF NOT EXISTS audio_duration_ms INTEGER;
ALTER TABLE public.group_messages ADD COLUMN IF NOT EXISTS audio_mime TEXT;
ALTER TABLE public.group_messages ADD COLUMN IF NOT EXISTS audio_size INTEGER;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'group_messages_kind_check' AND conrelid = 'public.group_messages'::regclass) THEN
    ALTER TABLE public.group_messages ADD CONSTRAINT group_messages_kind_check CHECK (kind IN ('text', 'voice'));
  END IF;
END $$;

-- The bucket is private: the server uploads with the service role and hands the browser a short-lived signed URL.
-- Skipped quietly on a plain Postgres used by the row-security check (there is no storage schema there).
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'buckets') THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit)
    VALUES ('group-voice', 'group-voice', FALSE, 3145728)
    ON CONFLICT (id) DO UPDATE SET public = FALSE, file_size_limit = EXCLUDED.file_size_limit;
  END IF;
END $$;

-- ── Seen receipts ───────────────────────────────────────────────────────────
-- "Seen by N" without exposing anyone's identity or raw read rows to the browser. The function returns only the
-- read markers of OTHER current members in one thread, and only to a member of that group. group_reads keeps its
-- existing owner-only row rule, so the database still cannot be used to watch an individual.
CREATE OR REPLACE FUNCTION group_seen(gid UUID, thread_id TEXT DEFAULT '')
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(r.last_read_at ORDER BY r.last_read_at), '[]'::jsonb)
  FROM group_reads r
  JOIN group_members gm ON gm.group_id = r.group_id AND gm.user_id = r.user_id
  WHERE r.group_id = gid
    AND r.thread = COALESCE(thread_id, '')
    AND r.user_id <> auth.uid()
    AND is_group_member(gid)
$$;

REVOKE ALL ON FUNCTION group_seen(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION group_seen(UUID, TEXT) TO authenticated;


-- ============================================================================
-- 0024_restore_public_grants.sql
-- ============================================================================
-- 0024: Restore the standard table privileges for the app's public tables.
--
-- Supabase normally grants anon/authenticated SELECT, INSERT, UPDATE and DELETE on tables in `public`, with RLS
-- deciding which rows are visible. A rebuild done after the public schema was dropped can leave the tables with no
-- grants for those roles, so browser and server requests fail with:
--   42501 permission denied for table <name>
--
-- This file is safe to run more than once. It deliberately skips `fee_rules`, which is not part of this app.
-- RLS remains enabled on every app table, so these grants do not bypass the row policies.

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

DO $$
DECLARE
  t RECORD;
BEGIN
  FOR t IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename <> 'fee_rules'
  LOOP
    EXECUTE format(
      'GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO anon, authenticated',
      t.tablename
    );
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t.tablename);
  END LOOP;
END $$;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;

-- Future tables created by this role inherit the same privileges.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO anon, authenticated, service_role;


-- ============================================================================
-- supabase/backfill_profiles.sql
-- ============================================================================
-- Recovery helper, not a migration.
--
-- Run this ONCE after rebuilding the schema on a project whose public schema was wiped but whose auth.users rows
-- survived. It creates the missing profiles rows from the accounts that still exist, using the same defaults as the
-- handle_new_user() trigger in 0001_schema.sql.
--
-- Safe to run more than once: existing profile ids are skipped.

INSERT INTO public.profiles (id, full_name, email, role, created_at)
SELECT
  u.id,
  COALESCE(
    NULLIF(u.raw_user_meta_data->>'full_name', ''),
    NULLIF(split_part(COALESCE(u.email, ''), '@', 1), ''),
    'Student'
  ),
  COALESCE(u.email, ''),
  'student',
  COALESCE(u.created_at, NOW())
FROM auth.users AS u
ON CONFLICT (id) DO NOTHING;

-- Optional checks:
-- SELECT count(*) AS auth_users FROM auth.users;
-- SELECT count(*) AS profiles  FROM public.profiles;
-- SELECT id, full_name, email, role FROM public.profiles ORDER BY created_at;


COMMIT;

-- Verification (one row):
select
  (select count(*) from auth.users) as auth_users,
  (select count(*) from public.profiles) as profiles,
  (select count(*) from public.plans) as plans,
  (select to_regclass('public.group_messages') is not null) as group_messages_ready;
