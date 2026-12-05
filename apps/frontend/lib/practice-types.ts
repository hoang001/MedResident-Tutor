export type ClinicalImage = {asset_id: string; alt: string; width: number; height: number; url: string};
export type ClinicalExercise = {title: string; presentation: string; question: string; notice: string; show_grid: boolean; images: ClinicalImage[]};
export type ClinicalSolution = {notice: string; page_basis: string; criteria: {criterion_id: string; description: string; max_score: number; reference_answer_vi: string; acceptable_variants: string[]}[]; annotations: {asset_id: string; label: string; box: {xmin: number; ymin: number; xmax: number; ymax: number}}[]; source: {title: string; original_url: string; license: string; license_url: string; attribution_text: string}};
export type StructuredPart = {id: string; kind: "single_choice" | "cloze_choice" | "ordering" | "grid_location" | "short_explanation"; label: string; max_score: number; options: {id: string; label: string}[]; max_length?: number; asset_id?: string; grid_size?: number};
export type StructuredExercise = {schema_version: string; revision_id: string; max_score: number; scoring_policy: string; answer_required?:boolean; parts: StructuredPart[]};
export type StructuredResult = {revision_id: string; schema_version: string; total_score: number; max_score: number; parts: {id: string; kind: string; label: string; status: "correct" | "incorrect" | "unanswered" | "unscored"; answer: string | string[] | null; answer_label?: string | null; score: number; max_score: number; correct_answer?: string; correct_option_id?: string; feedback?: string; explanation?: string; evidence_ids?: string[]; review_focus?: {label: string; concept_id: string | null}[]}[]};
export type Question = {question_format?:string;course_codes?: string[]; question_id: string; question: string; topic?: string; attempt_status?: string; last_attempt_id?: string; clinical_exercise?: ClinicalExercise; structured_exercise?: StructuredExercise};
export type Medical = {correct_points: string[]; incorrect_points: string[]; missing_points: string[]; sufficient_evidence: boolean; evidence_refs: string[]; total_score: number; max_score: number; rubric_scores: {criterion_id: string; criterion: string; score: number; max_score: number; reason: string}[]};
export type Feedback = {strengths: string[]; corrections: {incorrect_point: string; feedback: string}[]; missing_focus: {missing_point: string; feedback: string}[]; learning_priority: {focus: string; priority: string; reason: string}[]; feedback_text: string; follow_up_question: string | null};
export type Evidence = {source_unit_id: string; source_id: string; title: string; page_start: number; page_end: number; content: string};
export type Provenance = {source_unit_id: string; source_id: string; sha256: string; pdf_page_start: number; pdf_page_end: number; printed_page_start: number | null; printed_page_end: number | null; source_unit_metadata: {expert_review?: {status?: string}; evidence_verification?: {status?: string}; source_review?: {actor?: string}}; document_metadata: {catalog?: {title?: string}; source?: {title?: string}}};
export type ReferenceFeedback = {
  schema_version: 1;
  source: "approved_reference" | "prelinked_reference" | "retrieved_reference";
  total_score: number;
  max_score: number;
  reference_answer: string | null;
  explanation: string | null;
  source_unit_ids: string[];
  criteria: {
    criterion_id: string;
    description: string;
    score: number;
    max_score: number;
    attainment: "met" | "partial" | "not_met";
    source_unit_ids: string[];
  }[];
};

export type Attempt = {faculty_confirmation?:unknown;course_codes?: string[]; feedback_mode?: "reference" | "teaching_model"; can_retry?: boolean; reference_feedback?: ReferenceFeedback; feedback_source?: ReferenceFeedback["source"] | "teaching_model" | "teaching_mock" | "teaching_replay"; created_at?: string; reference_answer?: string; id: string; question_id: string; question: string; student_answer: string; status: string; execution_mode: string; medical_evaluation: Medical | null; teaching_feedback: Feedback | null; stage_error: {stage: string; code: string} | null; evidence: Evidence[]; provenance: Provenance[]; snapshot_hash: string; provider_metadata: Record<string, unknown>; clinical_exercise?: ClinicalExercise; clinical_solution?: ClinicalSolution; structured_result?: StructuredResult; question_version?: number};

export type PracticeCatalog = {formats?:Record<string,number>;items: Question[]; total: number; available_total: number; topics: {name: string; count: number}[]; offset: number; limit: number};
export type PracticeHistory = {items: Attempt[]; total: number; overall_total: number; completed_total: number};

export type Course = {
  scope?: string;
  practice_available: number;
  study_available: number;
  code: string;
  name: string;
  training_year: number | null;
  credits: number | null;
  source: string;
};
export type CourseSummary = Course & {available: number; practiced: number};
export type CourseDetail = Course & {
  history: {id: string; question: string; created_at: string; status: string}[];
};
