import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { redirect } from "next/navigation";
import ReviewClient from "./ReviewClient";
import { isPilotActive } from "@/lib/pilot-helpers";
import { extraerGestos } from "@/lib/nonverbal-cues";
import { teacherScoreScaleForStudent } from "@/lib/teacher-score";

export default async function ReviewPage({
  params,
}: {
  params: Promise<{ conversationId: string }>;
}) {
  const { conversationId } = await params;
  const supabase = await createClient();
  const admin = createAdminClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // Get conversation (user client) + patient info (admin, bypasses RLS).
  // Defense-in-depth: explicit ownership check on top of RLS — a student
  // must only reach their own review page.
  const { data: conversation } = await supabase
    .from("conversations")
    .select("id, session_number, ai_patient_id, active_seconds, started_at, ended_at, student_notes_v2")
    .eq("id", conversationId)
    .eq("student_id", user.id)
    .single();

  if (!conversation) redirect("/dashboard");

  // Fetch patient separately with admin client (RLS blocks student access to ai_patients)
  const { data: patientData } = await admin
    .from("ai_patients")
    .select("name, age, occupation, difficulty_level")
    .eq("id", conversation.ai_patient_id)
    .single();

  // Get message count
  const { count } = await supabase
    .from("messages")
    .select("*", { count: "exact", head: true })
    .eq("conversation_id", conversationId);

  // Full transcript for the reflection panel. The student owns the
  // conversation, so RLS on `messages` already allows reading these.
  const { data: messages } = await supabase
    .from("messages")
    .select("id, role, content, created_at")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true });

  // Los gestos que el paciente mostró, para devolvérselos en la pregunta de
  // conducta no verbal. Se le muestran los primeros: la lista completa de una
  // sesión de 40 mensajes abruma y deja de leerse.
  const gestosDelPaciente = extraerGestos(
    (messages || []).filter((m) => m.role === "assistant").map((m) => m.content as string),
  ).slice(0, 8);

  // Use active_seconds from client tracking (accurate) for duration
  const activeSeconds = conversation.active_seconds || 0;
  const durationMinutes = Math.round(activeSeconds / 60);
  // Too short = less than 5 minutes of tracked active time, AND less than 4 user messages
  const userMsgCount = count || 0;
  const tooShort = activeSeconds < 5 * 60 && userMsgCount < 6;

  // If too short, mark conversation as completed immediately (no evaluation).
  // Ownership filter is defensive — the SELECT above already confirms it.
  if (tooShort) {
    await supabase
      .from("conversations")
      .update({ status: "completed" })
      .eq("id", conversationId)
      .eq("student_id", user.id);
  }

  // Check if already evaluated
  const { data: existingEval } = await supabase
    .from("session_competencies")
    .select("*")
    .eq("conversation_id", conversationId)
    .single();

  const patient = patientData as {
    name: string;
    age: number;
    occupation: string;
    difficulty_level: string;
  };

  const feedbackStatus = (existingEval?.feedback_status as "pending" | "approved" | "evaluated") || null;

  // Defense-in-depth: the AI evaluation must not reach the student's browser
  // until the teacher approves it. While the feedback is still "pending", the
  // RSC payload would otherwise carry the full draft (scores, commentary,
  // evidence) even though the UI hides it behind the "pending" screen. Ship
  // only a presence stub so the client still renders that screen — without
  // leaking the unapproved draft or the teacher comment/score.
  const canSeeResults = feedbackStatus === "approved" || feedbackStatus === "evaluated";
  const evaluationForClient = existingEval
    ? canSeeResults
      ? existingEval
      : { feedback_status: existingEval.feedback_status }
    : null;

  // Get teacher feedback (comment + score)
  const { data: teacherFeedback } = await supabase
    .from("session_feedback")
    .select("teacher_comment, teacher_score, alliance_framing, rupture_moment, nonverbal_cues, intervention_types, clinical_hypothesis, discomfort_moment, would_redo, clinical_note")
    .eq("conversation_id", conversationId)
    .single();

  // Get action items for this conversation
  const { data: actionItems } = await supabase
    .from("action_items")
    .select("id, content, resource_link, status, student_comment, created_at")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true });

  // Check if user is in a pilot that skips self-reflection
  let skipReflection = false;
  let pilotoSinReflexion = false;
  {
    const { data: pp } = await admin
      .from("pilot_participants")
      .select("pilot_id")
      .eq("user_id", user.id)
      .maybeSingle();
    if (pp?.pilot_id) {
      const { data: pilotRow } = await admin
        .from("pilots")
        .select("ui_config, status, scheduled_at, ended_at")
        .eq("id", pp.pilot_id)
        .single();
      // Defensive: only apply skip_self_reflection when the pilot is
      // still live. Users of a closed pilot fall back to the regular
      // reflection flow.
      if (isPilotActive(pilotRow)) {
        pilotoSinReflexion = !!(pilotRow?.ui_config as Record<string, boolean> | null)?.skip_self_reflection;
        // El auto-envío del piloto solo aplica a sesiones sin evaluar.
        if (!existingEval) skipReflection = pilotoSinReflexion;
      }
    }
  }

  // Evaluada por el barrido antes de que el estudiante enviara su
  // reflexión: mientras el docente no la revise, el formulario sigue
  // disponible y se guarda sin volver a evaluar (/reflection).
  const tieneReflexion = !!teacherFeedback && [
    teacherFeedback.alliance_framing, teacherFeedback.rupture_moment,
    teacherFeedback.nonverbal_cues, teacherFeedback.intervention_types,
    teacherFeedback.clinical_hypothesis, teacherFeedback.discomfort_moment,
    teacherFeedback.would_redo, teacherFeedback.clinical_note,
  ].some((v) => typeof v === "string" && v.trim());
  const reflexionPendiente =
    !!existingEval && feedbackStatus === "pending" && !tieneReflexion && !tooShort && !pilotoSinReflexion;

  return (
    <ReviewClient
      gestosDelPaciente={gestosDelPaciente}
      conversationId={conversationId}
      patient={{ ...patient, id: conversation.ai_patient_id }}
      sessionNumber={conversation.session_number}
      messageCount={count || 0}
      messages={messages || []}
      existingEvaluation={evaluationForClient}
      feedbackStatus={feedbackStatus}
      tooShort={tooShort}
      durationMinutes={durationMinutes}
      activeSeconds={activeSeconds}
      teacherComment={canSeeResults ? teacherFeedback?.teacher_comment || null : null}
      teacherScore={canSeeResults ? teacherFeedback?.teacher_score || null : null}
      teacherScoreMax={(await teacherScoreScaleForStudent(admin, user.id)).max}
      startedAt={conversation.started_at || null}
      endedAt={conversation.ended_at || null}
      actionItems={actionItems || []}
      initialSessionNotes={conversation.student_notes_v2 || ""}
      skipReflection={skipReflection}
      reflexionPendiente={reflexionPendiente}
    />
  );
}
