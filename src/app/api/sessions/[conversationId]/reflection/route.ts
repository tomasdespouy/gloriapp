import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Guarda la autorreflexión de una sesión que YA tiene evaluación de la IA.
 *
 * Por qué existe: el barrido de evaluaciones (sweep-evals) evalúa las
 * sesiones completadas que quedaron sin enviar, y desde ese momento
 * /review/[id] dejaba de mostrar el formulario. El correo "sesión sin
 * cerrar" le decía al estudiante que lo completara desde el historial y el
 * formulario ya no estaba (caso Marcela Díaz, UGM, 1-dic-2026).
 *
 * A diferencia de /complete, esta ruta SOLO escribe session_feedback: no
 * vuelve a evaluar, no toca ended_at, no suma XP ni notifica. Así no se
 * duplican puntos ni correos.
 *
 * Reglas:
 *  - la conversación es del estudiante y está completed;
 *  - ya existe evaluación y sigue "pending" (el docente no la ha revisado);
 *  - no hay reflexión guardada antes (no se sobrescribe una ya enviada).
 */
const CAMPOS = [
  "alliance_framing",
  "rupture_moment",
  "nonverbal_cues",
  "intervention_types",
  "clinical_hypothesis",
] as const;

const MAX_CHARS = 8000;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ conversationId: string }> },
) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const { conversationId } = await params;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

  const reflexion: Record<string, string> = {};
  for (const c of CAMPOS) {
    const v = body[c];
    reflexion[c] = typeof v === "string" ? v.slice(0, MAX_CHARS) : "";
  }
  if (!CAMPOS.some((c) => reflexion[c].trim())) {
    return NextResponse.json({ error: "La reflexión está vacía" }, { status: 400 });
  }

  // Propiedad (defensa en profundidad sobre RLS).
  const { data: conversation } = await supabase
    .from("conversations")
    .select("id, status")
    .eq("id", conversationId)
    .eq("student_id", user.id)
    .maybeSingle();
  if (!conversation) return NextResponse.json({ error: "Conversación no encontrada" }, { status: 404 });
  if (conversation.status !== "completed") {
    return NextResponse.json({ error: "La sesión no está cerrada" }, { status: 409 });
  }

  const admin = createAdminClient();

  const { data: evaluacion } = await admin
    .from("session_competencies")
    .select("feedback_status")
    .eq("conversation_id", conversationId)
    .maybeSingle();
  if (!evaluacion) {
    // Sin evaluación el camino correcto es /complete, que además evalúa.
    return NextResponse.json({ error: "La sesión todavía no tiene evaluación" }, { status: 409 });
  }
  if (evaluacion.feedback_status !== "pending") {
    return NextResponse.json({ error: "Tu docente ya revisó esta sesión" }, { status: 409 });
  }

  const { data: previa } = await admin
    .from("session_feedback")
    .select(CAMPOS.join(","))
    .eq("conversation_id", conversationId)
    .maybeSingle();
  const yaTiene = previa && CAMPOS.some((c) => {
    const v = (previa as unknown as Record<string, unknown>)[c];
    return typeof v === "string" && v.trim();
  });
  if (yaTiene) {
    return NextResponse.json({ error: "Esta sesión ya tiene una reflexión guardada" }, { status: 409 });
  }

  // upsert solo con estas columnas: si la fila existe, conserva lo del
  // docente (teacher_comment, teacher_score) y lo demás.
  const { error } = await admin.from("session_feedback").upsert(
    { conversation_id: conversationId, student_id: user.id, ...reflexion },
    { onConflict: "conversation_id" },
  );
  if (error) return NextResponse.json({ error: "No se pudo guardar" }, { status: 500 });

  return NextResponse.json({ success: true });
}
