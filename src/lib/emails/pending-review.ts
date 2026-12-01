import { getAppUrl } from "@/lib/app-url";

/**
 * Correo al docente: "Sesión pendiente de revisión".
 *
 * Una sola plantilla para los tres caminos que avisan (cierre síncrono, cierre
 * en segundo plano y evaluación diferida). Antes cada uno tenía su propio HTML
 * y ninguno traía enlace: la docente tenía que buscar la plataforma por su
 * cuenta (pedido de Fernanda Orrego, UGM, 26-nov-2026).
 *
 * El botón lleva directo a la sesión. Si el docente no tiene sesión iniciada,
 * el middleware lo manda a /login y, al entrar, aterriza en su panel docente.
 */
export function pendingReviewEmail(opts: {
  studentName: string | null | undefined;
  patientName: string;
  conversationId: string;
}): { subject: string; html: string } {
  const student = opts.studentName || "Un estudiante";
  const url = `${getAppUrl()}/docente/sesion/${opts.conversationId}`;

  return {
    subject: `Sesión pendiente de revisión — ${opts.studentName || "Estudiante"}`,
    html: `
      <div style="font-family: sans-serif; max-width: 500px;">
        <h2 style="color: #4A55A2;">Nueva sesión por revisar</h2>
        <p><strong>${student}</strong> completó una sesión con <strong>${opts.patientName}</strong> y está pendiente de tu revisión.</p>
        <p>Revisa la evaluación de la IA y la autorreflexión del estudiante, y envía tu retroalimentación.</p>
        <p style="margin: 24px 0;">
          <a href="${url}"
             style="display: inline-block; background: #4A55A2; color: #ffffff; text-decoration: none; font-size: 14px; font-weight: 600; padding: 12px 28px; border-radius: 8px;">
            Revisar la sesión en GlorIA
          </a>
        </p>
        <p style="color: #666; font-size: 12px;">Si el botón no funciona, copia este enlace en tu navegador:<br><a href="${url}" style="color: #4A55A2;">${url}</a></p>
        <p style="color: #999; font-size: 12px; margin-top: 24px;">GlorIA — Plataforma de entrenamiento clínico</p>
      </div>
    `,
  };
}
