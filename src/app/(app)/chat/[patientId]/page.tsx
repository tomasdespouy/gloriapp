import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { notFound, redirect } from "next/navigation";
import { ChatInterface } from "@/components/ChatInterface";
import { getUserProfile } from "@/lib/supabase/user-profile";
import { getMinSessionMinutes } from "@/lib/session-expectations";
import { getCertificationPolicy, getStudentLastSessionEnd, computeLockState } from "@/lib/certification";

export default async function ChatPage({
  params,
  searchParams,
}: {
  params: Promise<{ patientId: string }>;
  searchParams: Promise<{ conversationId?: string }>;
}) {
  const { patientId } = await params;
  const { conversationId } = await searchParams;

  const supabase = await createClient();

  // Use admin client to bypass RLS (students may not have direct ai_patients read access)
  const { data: patient, error: patientError } = await createAdminClient()
    .from("ai_patients")
    .select("id, name, age, occupation, presenting_problem, difficulty_level, voice_id, is_active")
    .eq("id", patientId)
    .single();

  console.log("[ChatPage] patientId:", patientId, "patient:", patient?.name, "error:", patientError?.message);

  if (!patient) notFound();

  const userProfile = await getUserProfile();

  // Expectativa de duración de la asignatura del alumno. null = sin aviso.
  const minSessionMinutes = userProfile?.id ? await getMinSessionMinutes(userProfile.id) : null;

  // Política del programa de certificación (si la asignatura del alumno es
  // una). Para el resto de las cuentas, getCertificationPolicy degrada a los
  // defaults que reproducen el comportamiento actual (sin cambios).
  const certPolicy = userProfile?.id ? await getCertificationPolicy(userProfile.id) : null;

  // Programa de certificación: no se entra a la sala de un paciente no
  // habilitado o que todavía no está disponible (agenda / mínimo entre
  // sesiones). Antes el bloqueo real estaba solo en /api/chat al enviar el
  // primer mensaje, y cualquier enlace (panel de inicio, URL pegada) abría la
  // sala igual. Retomar una conversación ya existente sigue permitido.
  if (certPolicy?.isCertificationProgram && userProfile?.id && !conversationId) {
    const adminGate = createAdminClient();
    const [{ data: rosterRow }, { data: schedule }, lastSessionEndedAt, { data: openConv }] = await Promise.all([
      adminGate.from("course_patients").select("id").eq("course_id", certPolicy.courseId).eq("ai_patient_id", patientId).maybeSingle(),
      adminGate.from("patient_schedules").select("scheduled_at, status").eq("student_id", userProfile.id).eq("ai_patient_id", patientId).maybeSingle(),
      getStudentLastSessionEnd(userProfile.id),
      // Una conversación abierta con este paciente se puede retomar siempre
      // (el panel de inicio enlaza "Continuar práctica" sin conversationId).
      adminGate.from("conversations").select("id").eq("student_id", userProfile.id).eq("ai_patient_id", patientId).in("status", ["active", "abandoned"]).limit(1).maybeSingle(),
    ]);
    if (!rosterRow) redirect("/pacientes");
    const lock = computeLockState({ schedule: schedule ?? null, lastSessionEndedAt, minHours: certPolicy.minHoursBetweenSessions });
    if (lock.locked && !openConv) redirect("/pacientes");
  }

  // Un paciente inactivo es un BORRADOR: está fuera del catálogo mientras se
  // revisa. Pero esta página usa el cliente admin (salta RLS) y sin esta
  // comprobación cualquiera con el enlace podía abrir una sesión con él.
  //
  // Se deja pasar a docentes, admin y superadmin a propósito: son quienes tienen
  // que probar el borrador para poder aprobarlo. Al estudiante no le existe.
  if (!patient.is_active) {
    const rol = userProfile?.realRole;
    const puedeRevisar = rol === "instructor" || rol === "admin" || rol === "superadmin";
    if (!puedeRevisar) notFound();
  }

  // Bloqueo suave: si en la última sesión con este paciente quedó acordada
  // una próxima cita (capturada en commitments), la mostramos como aviso al
  // re-entrar. Es informativo: siempre se puede comenzar igual.
  let nextAppointment: string | null = null;
  const { data: { user: authUser } } = await supabase.auth.getUser();
  // En un programa de certificación la agenda real (patient_schedules) es la
  // única que manda. El "quedaron en" sale de lo que el alumno pactó con el
  // paciente dentro de la simulación y puede contradecirla: una alumna vio
  // "jueves a las 5:15 p.m." al entrar a las 19:00 agendadas y entendió que
  // el sistema le decía que llegó tarde. Ahí no se muestra.
  if (authUser && !conversationId && !certPolicy?.isCertificationProgram) {
    const { data: lastSummary } = await supabase
      .from("session_summaries")
      .select("commitments")
      .eq("student_id", authUser.id)
      .eq("ai_patient_id", patientId)
      .order("session_number", { ascending: false })
      .limit(1)
      .maybeSingle();
    const APPOINTMENT_RE = /cita|nos vemos|pr[oó]xima sesi[oó]n|\bel\s+\d{1,2}\b|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo|a las\s*\d/i;
    const appt = (lastSummary?.commitments as string[] | null | undefined)?.find((c) => APPOINTMENT_RE.test(c));
    if (appt) nextAppointment = appt;
  }

  let initialMessages: { role: string; content: string; created_at?: string }[] = [];
  let initialActiveSeconds = 0;

  if (conversationId) {
    const { data } = await supabase
      .from("messages")
      .select("role, content, created_at")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: true });
    initialMessages = data || [];

    const { data: conv } = await supabase
      .from("conversations")
      .select("active_seconds")
      .eq("id", conversationId)
      .single();
    initialActiveSeconds = conv?.active_seconds || 0;
  }

  return (
    <div className="h-full overflow-hidden flex flex-col bg-[#FAFAFA]" style={{ height: "calc(100dvh - 48px)" }}>
      <ChatInterface
        minSessionMinutes={minSessionMinutes}
        patient={patient}
        conversationId={conversationId}
        initialMessages={initialMessages}
        initialActiveSeconds={initialActiveSeconds}
        userAvatarUrl={userProfile?.avatarUrl || null}
        userName={userProfile?.fullName || ""}
        nextAppointment={nextAppointment}
        userRole={userProfile?.realRole || null}
        blockPaste={certPolicy?.blockPaste ?? false}
        forceWatchTabSwitch={certPolicy?.watchTabSwitch ?? false}
        distractionAction={certPolicy?.distractionAction ?? "cut"}
        distractionCutThreshold={certPolicy?.distractionCutThreshold ?? 2}
        maxSessionMinutes={certPolicy?.maxSessionMinutes ?? null}
        maxSessionMessages={certPolicy?.maxSessionMessages ?? null}
        isCertificationProgram={certPolicy?.isCertificationProgram ?? false}
        certFeedbackMode={certPolicy?.feedbackMode ?? "docente"}
        certMinHoursBetweenSessions={certPolicy?.minHoursBetweenSessions ?? 72}
        certEmailNotifications={certPolicy?.emailNotifications ?? false}
      />
    </div>
  );
}
